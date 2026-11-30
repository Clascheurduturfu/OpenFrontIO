import { TileRef } from "@openfront/engine-api/game/GameMap";
import { UnitType } from "@openfront/engine-api/game/GameTypes";
import {
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import { PathFinding } from "../pathfinding/PathFinder";
import { PathStatus, SteppingPathFinder } from "../pathfinding/types";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import {
  AirPathFinderSchema,
  airPathFinderState,
  restoreAirPathFinder,
} from "../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * High-altitude Spy Balloon:
 * Cheap, long-endurance passive optical recon that drifts slowly across the map
 * along the launch vector toward & beyond targetTile, revealing a wide swath
 * of Fog of War. Immune to EW hacking; vulnerable to Fighter Jets and SAMs.
 */
export class SpyBalloonExecution implements Execution {
  private active = true;
  private mg: Game;
  private balloon: Unit | null = null;
  private pathFinder: SteppingPathFinder<TileRef>;
  private driftDestination: TileRef = 0;
  private expiresAtTick = 0;

  constructor(
    private owner: Player,
    private targetTile: TileRef,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathFinder = PathFinding.Air(mg);
    this.expiresAtTick = ticks + mg.config().spyBalloonDuration();
  }

  tick(ticks: number): void {
    if (this.balloon === null) {
      const spawnTile = this.owner.canBuild(
        UnitType.SpyBalloon,
        this.targetTile,
      );
      if (spawnTile === false) {
        this.active = false;
        return;
      }
      this.balloon = this.owner.buildUnit(UnitType.SpyBalloon, spawnTile, {
        targetTile: this.targetTile,
      });
      // Project drift path past targetTile all the way toward the far map border
      const sx = this.mg.x(spawnTile);
      const sy = this.mg.y(spawnTile);
      const tx = this.mg.x(this.targetTile);
      const ty = this.mg.y(this.targetTile);
      const dx = tx - sx;
      const dy = ty - sy;
      const w = this.mg.width() - 2;
      const h = this.mg.height() - 2;
      if (dx === 0 && dy === 0) {
        this.driftDestination = this.targetTile;
      } else {
        const scale = Math.max(w, h);
        const norm = Math.max(Math.abs(dx), Math.abs(dy));
        const endX = Math.max(
          1,
          Math.min(w, Math.round(tx + (dx * scale) / norm)),
        );
        const endY = Math.max(
          1,
          Math.min(h, Math.round(ty + (dy * scale) / norm)),
        );
        this.driftDestination = this.mg.ref(endX, endY);
      }
      return;
    }

    if (!this.balloon.isActive()) {
      this.active = false;
      return;
    }

    if (ticks >= this.expiresAtTick) {
      this.balloon.delete(false);
      this.active = false;
      return;
    }

    // Slow high-altitude wind drift: 1 tile every 2 ticks
    if (ticks % 2 !== 0) {
      return;
    }

    const res = this.pathFinder.next(
      this.balloon.tile(),
      this.driftDestination,
    );
    if (res.status === PathStatus.NEXT) {
      this.balloon.move(res.node);
    } else {
      // Reached map edge — loiter until expiration
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return SpyBalloonExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner),
      targetTile: this.targetTile,
      balloon: w.unitOrNull(this.balloon),
      pathFinder:
        this.mg === undefined ? null : airPathFinderState(this.pathFinder),
      driftDestination: this.driftDestination,
      expiresAtTick: this.expiresAtTick,
    });
  }

  restoreSnapshot(s: SpyBalloonState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.balloon = r.unitOrNull(s.balloon);
    if (s.pathFinder !== null) {
      this.pathFinder = restoreAirPathFinder(r.game, s.pathFinder);
    }
    this.driftDestination = s.driftDestination;
    this.expiresAtTick = s.expiresAtTick;
  }
}

const SpyBalloonStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  targetTile: zTile(),
  balloon: zRef().nullable(),
  pathFinder: AirPathFinderSchema.nullable(),
  driftDestination: zTile(),
  expiresAtTick: zInt(),
});
type SpyBalloonState = z.infer<typeof SpyBalloonStateSchema>;

export const SpyBalloonExecutionSnapshot = execSnapshotType({
  name: "SpyBalloon",
  version: 1,
  schema: SpyBalloonStateSchema,
  cls: () => SpyBalloonExecution,
});
