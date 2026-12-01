import {
  calculateMatchXp,
  computeProfileProgress,
  sanitizeProfileName,
} from "@openfront/shared/LocalProfiles";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { ProfileStore } from "../../src/server/ProfileStore";

describe("ProfileStore & LocalProfiles", () => {
  const tempDirs: string[] = [];

  async function makeStore(): Promise<{ store: ProfileStore; filePath: string }> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openfront-prof-"));
    tempDirs.push(dir);
    const filePath = path.join(dir, "profiles.json");
    return { store: new ProfileStore(filePath), filePath };
  }

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("sanitizes profile names and enforces length bounds", () => {
    expect(sanitizeProfileName("   Barnab\t  Ops  ")).toBe("Barnab Ops");
    expect(sanitizeProfileName("   \x00  ")).toBe("");
    expect(sanitizeProfileName("a".repeat(40)).length).toBe(24);
  });

  it("computes progressive levels from XP", () => {
    expect(computeProfileProgress(0)).toMatchObject({
      level: 1,
      xpInLevel: 0,
      xpForNext: 100,
    });
    expect(computeProfileProgress(100)).toMatchObject({
      level: 2,
      xpInLevel: 0,
      xpForNext: 150,
    });
    expect(calculateMatchXp({ won: false, durationSec: 120 })).toBe(60);
    expect(calculateMatchXp({ won: true, durationSec: 120 })).toBe(160);
  });

  it("creates, rejects case-insensitive duplicates, renames, awards XP, persists, and deletes", async () => {
    const { store, filePath } = await makeStore();

    const created = store.create("Barnab");
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.profile.level).toBe(1);

    const dup = store.create("barnab");
    expect(dup).toEqual({ ok: false, error: "name_taken" });

    const invalid = store.create("   ");
    expect(invalid).toEqual({ ok: false, error: "invalid_name" });

    const renamed = store.rename(created.profile.id, "Chef Barnab");
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.profile.name).toBe("Chef Barnab");

    const xpRes = store.awardXp(created.profile.id, {
      won: true,
      durationSec: 180,
    });
    expect(xpRes.ok).toBe(true);
    if (!xpRes.ok) return;
    expect(xpRes.xpGained).toBe(170);
    expect(xpRes.leveledUp).toBe(true);
    expect(xpRes.profile.level).toBe(2);
    expect(xpRes.profile.wins).toBe(1);
    expect(xpRes.profile.gamesPlayed).toBe(1);

    await store.flush();

    const reloaded = new ProfileStore(filePath);
    const list = reloaded.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: created.profile.id,
      name: "Chef Barnab",
      level: 2,
      xp: 170,
      wins: 1,
      gamesPlayed: 1,
    });

    expect(reloaded.remove(created.profile.id)).toBe(true);
    expect(reloaded.list()).toHaveLength(0);
    await reloaded.flush();
  });
});
