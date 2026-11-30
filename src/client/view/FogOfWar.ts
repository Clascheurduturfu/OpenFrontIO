import { UnitType } from "@openfront/engine-api/game/GameTypes";
import type {
  FogJamCircle,
  FogOfWarData,
  FogVisionCircle,
} from "../render/gl/passes/FogOfWarPass";
import type { UnitState } from "../render/types";
import type { GameView } from "./GameView";

export interface FogSnapshot {
  gpuData: FogOfWarData;
  friendlySet: Set<number>;
  friendlyEWStations: { x: number; y: number; rSq: number }[];
  visionCircles: { x: number; y: number; rSq: number; isSatellite: boolean }[];
  jamCircles: { x: number; y: number; rSq: number }[];
}

/**
 * Computes client-side Fog of War visibility for the local player.
 * Active only when `config.fogOfWar()` is enabled, the game has started,
 * and the local player is alive (not a replay or spectator).
 */
export function computeFogSnapshot(gameView: GameView): FogSnapshot | null {
  const cfg = gameView.config();
  if (!cfg.fogOfWar() || cfg.isReplay() || cfg.isIntentionalSpectator()) {
    return null;
  }
  if (gameView.inSpawnPhase()) {
    return null;
  }
  const me = gameView.myPlayer();
  if (!me || !me.isAlive()) {
    return null;
  }

  const friendlySet = new Set<number>([me.smallID()]);
  for (const p of gameView.players()) {
    if (p.smallID() === me.smallID()) continue;
    if (me.isFriendly(p)) {
      friendlySet.add(p.smallID());
    }
  }

  const w = gameView.width();
  const visionCircles: FogSnapshot["visionCircles"] = [];
  const gpuVision: FogVisionCircle[] = [];
  const jamCircles: FogSnapshot["jamCircles"] = [];
  const gpuJam: FogJamCircle[] = [];
  const friendlyEWStations: FogSnapshot["friendlyEWStations"] = [];

  const units = gameView.frameData().units;
  const currentTick = gameView.ticks();
  const ewBaseRange = cfg.ewStationRange();

  // Prioritize dedicated recon assets (Satellite, Balloon, Drone, Spy, Jet, EW) first
  // so they never get truncated by the 64-circle GPU cap!
  const reconPriority = (t: string): number => {
    switch (t) {
      case UnitType.Satellite:
        return 0;
      case UnitType.SpyBalloon:
        return 1;
      case UnitType.ReconDrone:
        return 2;
      case UnitType.Spy:
        return 3;
      case UnitType.FighterJet:
        return 4;
      case UnitType.EWStation:
        return 5;
      case UnitType.Airport:
      case UnitType.SAMLauncher:
        return 6;
      default:
        return 7;
    }
  };

  const friendlySources: {
    x: number;
    y: number;
    radius: number;
    isSatellite: boolean;
    prio: number;
  }[] = [];

  for (const u of units.values()) {
    if (!u.isActive || u.underConstruction) continue;
    const x = u.pos % w;
    const y = (u.pos - x) / w;
    const isFriendly = friendlySet.has(u.ownerID);
    const isDisabled =
      u.empDisabledUntil !== undefined && u.empDisabledUntil > currentTick;

    if (isFriendly) {
      if (u.unitType === UnitType.EWStation && !isDisabled) {
        const ewR = ewBaseRange + Math.min(30, (u.level - 1) * 6);
        friendlyEWStations.push({ x, y, rSq: ewR * ewR });
      }
      if (isDisabled) continue;
      const radius = cfg.visionRadius(u.unitType as UnitType);
      if (radius > 0) {
        friendlySources.push({
          x,
          y,
          radius,
          isSatellite: u.unitType === UnitType.Satellite,
          prio: reconPriority(u.unitType),
        });
      }
    } else if (u.unitType === UnitType.EWStation && !isDisabled) {
      const jamR = ewBaseRange + Math.min(40, (u.level - 1) * 8);
      jamCircles.push({ x, y, rSq: jamR * jamR });
      gpuJam.push({ x, y, radius: jamR });
    }
  }

  friendlySources.sort((a, b) => a.prio - b.prio);
  for (const s of friendlySources) {
    visionCircles.push({
      x: s.x,
      y: s.y,
      rSq: s.radius * s.radius,
      isSatellite: s.isSatellite,
    });
    gpuVision.push({
      x: s.x,
      y: s.y,
      radius: s.radius,
      isSatellite: s.isSatellite,
    });
  }

  return {
    gpuData: {
      enabled: true,
      friendlySmallIDs: [...friendlySet],
      visionCircles: gpuVision,
      jamCircles: gpuJam,
    },
    friendlySet,
    friendlyEWStations,
    visionCircles,
    jamCircles,
  };
}

/**
 * Checks whether a world tile coordinate (x, y) is currently visible
 * to the local player under Fog of War.
 */
export function isPointVisibleInFog(
  x: number,
  y: number,
  gameView: GameView,
  fog: FogSnapshot,
): boolean {
  const w = gameView.width();
  const h = gameView.height();
  const ix = Math.max(0, Math.min(w - 1, Math.floor(x)));
  const iy = Math.max(0, Math.min(h - 1, Math.floor(y)));
  const tileRef = iy * w + ix;

  const ownerID = gameView.ownerID(tileRef);
  if (fog.friendlySet.has(ownerID)) {
    return true;
  }

  // Border halo check (cardinal offsets at 10 tiles)
  const halo = 10;
  if (
    (ix + halo < w && fog.friendlySet.has(gameView.ownerID(tileRef + halo))) ||
    (ix - halo >= 0 && fog.friendlySet.has(gameView.ownerID(tileRef - halo))) ||
    (iy + halo < h &&
      fog.friendlySet.has(gameView.ownerID(tileRef + halo * w))) ||
    (iy - halo >= 0 &&
      fog.friendlySet.has(gameView.ownerID(tileRef - halo * w)))
  ) {
    return true;
  }

  let jammed = false;
  for (const jc of fog.jamCircles) {
    const dx = x - jc.x;
    const dy = y - jc.y;
    if (dx * dx + dy * dy <= jc.rSq) {
      jammed = true;
      break;
    }
  }

  for (const vc of fog.visionCircles) {
    if (vc.isSatellite && jammed) continue;
    const dx = x - vc.x;
    const dy = y - vc.y;
    if (dx * dx + dy * dy <= vc.rSq) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether a given unit should be rendered to the local player.
 * Enforces both Fog of War hiding AND enemy Spy stealth!
 */
export function isUnitVisibleInFog(
  unit: UnitState,
  gameView: GameView,
  fog: FogSnapshot | null,
  localPlayerSmallID: number,
): boolean {
  const isFriendly =
    fog !== null
      ? fog.friendlySet.has(unit.ownerID)
      : unit.ownerID === localPlayerSmallID;

  if (isFriendly) return true;

  const w = gameView.width();
  const x = unit.pos % w;
  const y = (unit.pos - x) / w;

  // Enemy Spies are ALWAYS stealth-cloaked unless inside a friendly EW Station's detection range!
  if (unit.unitType === UnitType.Spy) {
    if (fog === null) {
      // Even without Fog of War, Spies stay covert unless an EW Station detects them!
      const me = gameView.myPlayer();
      if (!me) return true; // spectator/replay
      const ewRangeSq = gameView.config().ewStationRange() ** 2;
      for (const u of gameView.frameData().units.values()) {
        if (
          u.isActive &&
          !u.underConstruction &&
          u.unitType === UnitType.EWStation &&
          u.ownerID === me.smallID()
        ) {
          const ex = u.pos % w;
          const ey = (u.pos - ex) / w;
          if ((x - ex) * (x - ex) + (y - ey) * (y - ey) <= ewRangeSq) {
            return true;
          }
        }
      }
      return false;
    }
    for (const ew of fog.friendlyEWStations) {
      const dx = x - ew.x;
      const dy = y - ew.y;
      if (dx * dx + dy * dy <= ew.rSq) return true;
    }
    return false;
  }

  if (fog === null) return true;
  return isPointVisibleInFog(x, y, gameView, fog);
}
