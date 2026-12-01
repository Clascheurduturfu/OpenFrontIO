import { z } from "zod";

export const MAX_LOCAL_PROFILE_NAME_LENGTH = 24;
export const MAX_LOCAL_PROFILE_LEVEL = 100;

export const LocalProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(MAX_LOCAL_PROFILE_NAME_LENGTH),
  xp: z.number().int().min(0),
  level: z.number().int().min(1).max(MAX_LOCAL_PROFILE_LEVEL),
  gamesPlayed: z.number().int().min(0),
  wins: z.number().int().min(0),
  createdAt: z.number().int().min(0),
  updatedAt: z.number().int().min(0),
});

export type LocalProfile = z.infer<typeof LocalProfileSchema>;

export const LocalProfilesFileSchema = z.object({
  profiles: z.array(LocalProfileSchema),
});

export interface LocalProfileProgress {
  level: number;
  xpInLevel: number;
  xpForNext: number;
  lifetimeXp: number;
  prestige: number;
  legend: boolean;
}

export function sanitizeProfileName(raw: string): string {
  const withoutControls = [...raw]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("");
  const cleaned = withoutControls.replace(/\s+/g, " ").trim();
  return cleaned.slice(0, MAX_LOCAL_PROFILE_NAME_LENGTH).trim();
}

export function xpRequiredForLevel(level: number): number {
  if (level >= MAX_LOCAL_PROFILE_LEVEL) return 0;
  const clamped = Math.max(1, Math.floor(level));
  return 100 + (clamped - 1) * 50;
}

export function computeProfileProgress(rawXp: number): LocalProfileProgress {
  const lifetimeXp = Math.max(0, Math.floor(rawXp));
  let remaining = lifetimeXp;
  let level = 1;
  while (level < MAX_LOCAL_PROFILE_LEVEL) {
    const req = xpRequiredForLevel(level);
    if (remaining < req) {
      return {
        level,
        xpInLevel: remaining,
        xpForNext: req,
        lifetimeXp,
        prestige: 0,
        legend: false,
      };
    }
    remaining -= req;
    level++;
  }
  return {
    level: MAX_LOCAL_PROFILE_LEVEL,
    xpInLevel: 0,
    xpForNext: 0,
    lifetimeXp,
    prestige: 0,
    legend: true,
  };
}

export function calculateMatchXp(opts: {
  won: boolean;
  durationSec?: number;
}): number {
  const durationBonus = Math.min(
    80,
    Math.floor(Math.max(0, opts.durationSec ?? 0) / 60) * 10,
  );
  return 40 + durationBonus + (opts.won ? 100 : 0);
}
