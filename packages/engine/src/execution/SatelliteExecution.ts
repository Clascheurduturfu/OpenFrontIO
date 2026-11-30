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

const SAT_ORBIT: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const SAT_ORBIT_RADIUS = 40;

/**
 * Strategic Recon Satellite:
 * Sweeps rapidly from the map edge to orbit over targetTile for 45s,
 * revealing a massive 135-tile swath through Fog of War.
 * Immune to SAMs and Fighter Jets; countered by EW Station jamming zones.
 */
export class SatelliteExecution implements Execution {
  private active = true;
  private mg: Game;
  private sat: Unit | null = null;
  private pathFinder: SteppingPathFinder<TileRef>;
  private orbitIdx = 0;
  private reachedOrbit = false;
  private expiresAtTick = 0;

  constructor(
    private owner: Player,
    private targetTile: TileRef,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathFinder = PathFinding.Air(mg);
    this.expiresAtTick = ticks + mg.config().satelliteDuration();
  }

  tick(ticks: number): void {
    if (this.sat === null) {
      const spawnTile = this.owner.canBuild(
        UnitType.Satellite,
        this.targetTile,
      );
      if (spawnTile === false) {
        this.active = false;
        return;
      }
      // Enter orbit from the top/nearest map edge aligned with target X
      const tx = this.mg.x(this.targetTile);
      const entryTile = this.mg.ref(
        Math.max(1, Math.min(this.mg.width() - 2, tx)),
        1,
      );
      this.sat = this.owner.buildUnit(UnitType.Satellite, entryTile, {
        targetTile: this.targetTile,
      });
      return;
    }

    if (!this.sat.isActive()) {
      this.active = false;
      return;
    }

    if (ticks >= this.expiresAtTick) {
      this.sat.delete(false);
      this.active = false;
      return;
    }

    const speed = this.mg.config().satelliteSpeed();
    if (!this.reachedOrbit) {
      if (this.moveToward(this.targetTile, speed)) {
        this.reachedOrbit = true;
      }
      return;
    }

    const wp = this.orbitWaypoint();
    if (this.moveToward(wp, Math.max(1, Math.floor(speed / 2)))) {
      this.orbitIdx = (this.orbitIdx + 1) % SAT_ORBIT.length;
    }
  }

  private orbitWaypoint(): TileRef {
    const cx = this.mg.x(this.targetTile);
    const cy = this.mg.y(this.targetTile);
    const [ox, oy] = SAT_ORBIT[this.orbitIdx];
    const tx = Math.max(
      1,
      Math.min(this.mg.width() - 2, cx + ox * SAT_ORBIT_RADIUS),
    );
    const ty = Math.max(
      1,
      Math.min(this.mg.height() - 2, cy + oy * SAT_ORBIT_RADIUS),
    );
    return this.mg.ref(tx, ty);
  }

  private moveToward(dst: TileRef, steps: number): boolean {
    for (let i = 0; i < steps; i++) {
      const res = this.pathFinder.next(this.sat!.tile(), dst);
      if (res.status === PathStatus.COMPLETE) {
        return true;
      }
      if (res.status === PathStatus.NEXT) {
        this.sat!.move(res.node);
      } else {
        return true;
      }
    }
    return this.sat!.tile() === dst;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return SatelliteExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner),
      targetTile: this.targetTile,
      sat: w.unitOrNull(this.sat),
      pathFinder:
        this.mg === undefined ? null : airPathFinderState(this.pathFinder),
      orbitIdx: this.orbitIdx,
      reachedOrbit: this.reachedOrbit,
      expiresAtTick: this.expiresAtTick,
    });
  }

  restoreSnapshot(s: SatelliteState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.sat = r.unitOrNull(s.sat);
    if (s.pathFinder !== null) {
      this.pathFinder = restoreAirPathFinder(r.game, s.pathFinder);
    }
    this.orbitIdx = s.orbitIdx;
    this.reachedOrbit = s.reachedOrbit;
    this.expiresAtTick = s.expiresAtTick;
  }
}

const SatelliteStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  targetTile: zTile(),
  sat: zRef().nullable(),
  pathFinder: AirPathFinderSchema.nullable(),
  orbitIdx: zInt(),
  reachedOrbit: z.boolean(),
  expiresAtTick: zInt(),
});
type SatelliteState = z.infer<typeof SatelliteStateSchema>;

export const SatelliteExecutionSnapshot = execSnapshotType({
  name: "Satellite",
  version: 1,
  schema: SatelliteStateSchema,
  cls: () => SatelliteExecution,
});
