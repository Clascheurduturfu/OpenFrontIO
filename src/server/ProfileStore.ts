import {
  calculateMatchXp,
  computeProfileProgress,
  LocalProfile,
  LocalProfilesFileSchema,
  sanitizeProfileName,
} from "@openfront/shared/LocalProfiles";
import crypto from "crypto";
import fs from "fs";
import fsp from "fs/promises";
import os from "os";
import path from "path";

export type ProfileCreateResult =
  | { ok: true; profile: LocalProfile }
  | { ok: false; error: "invalid_name" | "name_taken" };

export type ProfileRenameResult =
  | { ok: true; profile: LocalProfile }
  | { ok: false; error: "not_found" | "invalid_name" | "name_taken" };

export type ProfileAwardXpResult =
  | {
      ok: true;
      profile: LocalProfile;
      xpGained: number;
      leveledUp: boolean;
    }
  | { ok: false; error: "not_found" };

export function defaultProfilesFilePath(): string {
  const envPath = process.env.PROFILES_FILE;
  if (envPath && envPath.length > 0) return envPath;
  return path.join(os.homedir(), ".openfront-profiles.json");
}

/**
 * File-backed profile registry for self-hosted deployments. Keeps profiles
 * outside the git checkout so auto-deploys never wipe player progress, and
 * serializes atomic writes so simultaneous match-end XP awards never race.
 */
export class ProfileStore {
  private readonly filePath: string;
  private profiles = new Map<string, LocalProfile>();
  private loaded = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string = defaultProfilesFilePath()) {
    this.filePath = filePath;
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = LocalProfilesFileSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        console.warn("ProfileStore: ignoring malformed profiles file");
        return;
      }
      for (const p of parsed.data.profiles) {
        const prog = computeProfileProgress(p.xp);
        this.profiles.set(p.id, { ...p, level: prog.level });
      }
    } catch (err) {
      console.warn("ProfileStore: failed to read profiles file", err);
    }
  }

  private schedulePersist(): Promise<void> {
    const snapshot = JSON.stringify(
      { profiles: this.list() },
      null,
      2,
    );
    const dir = path.dirname(this.filePath);
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    this.writeChain = this.writeChain
      .then(async () => {
        await fsp.mkdir(dir, { recursive: true });
        await fsp.writeFile(tmp, snapshot, "utf-8");
        await fsp.rename(tmp, this.filePath);
      })
      .catch((err) => {
        console.warn("ProfileStore: failed to persist profiles file", err);
      });
    return this.writeChain;
  }

  flush(): Promise<void> {
    return this.writeChain;
  }

  list(): LocalProfile[] {
    this.ensureLoaded();
    return [...this.profiles.values()].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
  }

  get(id: string): LocalProfile | null {
    this.ensureLoaded();
    return this.profiles.get(id) ?? null;
  }

  private hasNameConflict(name: string, excludeId?: string): boolean {
    const lower = name.toLowerCase();
    for (const p of this.profiles.values()) {
      if (excludeId && p.id === excludeId) continue;
      if (p.name.toLowerCase() === lower) return true;
    }
    return false;
  }

  create(rawName: string): ProfileCreateResult {
    this.ensureLoaded();
    const name = sanitizeProfileName(rawName);
    if (name.length === 0) {
      return { ok: false, error: "invalid_name" };
    }
    if (this.hasNameConflict(name)) {
      return { ok: false, error: "name_taken" };
    }
    const now = Date.now();
    const profile: LocalProfile = {
      id: crypto.randomUUID(),
      name,
      xp: 0,
      level: 1,
      gamesPlayed: 0,
      wins: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.profiles.set(profile.id, profile);
    void this.schedulePersist();
    return { ok: true, profile };
  }

  rename(id: string, rawName: string): ProfileRenameResult {
    this.ensureLoaded();
    const existing = this.profiles.get(id);
    if (!existing) {
      return { ok: false, error: "not_found" };
    }
    const name = sanitizeProfileName(rawName);
    if (name.length === 0) {
      return { ok: false, error: "invalid_name" };
    }
    if (this.hasNameConflict(name, id)) {
      return { ok: false, error: "name_taken" };
    }
    const updated: LocalProfile = {
      ...existing,
      name,
      updatedAt: Date.now(),
    };
    this.profiles.set(id, updated);
    void this.schedulePersist();
    return { ok: true, profile: updated };
  }

  awardXp(
    id: string,
    opts: { won: boolean; durationSec?: number },
  ): ProfileAwardXpResult {
    this.ensureLoaded();
    const existing = this.profiles.get(id);
    if (!existing) {
      return { ok: false, error: "not_found" };
    }
    const xpGained = calculateMatchXp(opts);
    const nextXp = existing.xp + xpGained;
    const progress = computeProfileProgress(nextXp);
    const updated: LocalProfile = {
      ...existing,
      xp: nextXp,
      level: progress.level,
      gamesPlayed: existing.gamesPlayed + 1,
      wins: existing.wins + (opts.won ? 1 : 0),
      updatedAt: Date.now(),
    };
    this.profiles.set(id, updated);
    void this.schedulePersist();
    return {
      ok: true,
      profile: updated,
      xpGained,
      leveledUp: progress.level > existing.level,
    };
  }

  remove(id: string): boolean {
    this.ensureLoaded();
    const deleted = this.profiles.delete(id);
    if (deleted) {
      void this.schedulePersist();
    }
    return deleted;
  }
}
