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

const DRONE_ORBIT: readonly [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
const DRONE_ORBIT_RADIUS = 16;

export class ReconDroneExecution implements Execution {
  private active = true;
  private mg: Game;
  private drone: Unit | null = null;
  private pathFinder: SteppingPathFinder<TileRef>;
  private orbitIdx = 0;
  private expiresAtTick = 0;
  private reachedOrbit = false;

  constructor(
    private owner: Player,
    private targetTile: TileRef,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathFinder = PathFinding.Air(mg);
    this.expiresAtTick = ticks + mg.config().reconDroneDuration();
  }

  tick(ticks: number): void {
    if (this.drone === null) {
      const spawnTile = this.owner.canBuild(
        UnitType.ReconDrone,
        this.targetTile,
      );
      if (spawnTile === false) {
        this.active = false;
        return;
      }
      this.drone = this.owner.buildUnit(UnitType.ReconDrone, spawnTile, {
        targetTile: this.targetTile,
      });
      return;
    }

    if (!this.drone.isActive()) {
      this.active = false;
      return;
    }

    // Detect if an enemy EW Station hijacked this drone!
    if (this.drone.owner() !== this.owner) {
      const formerOwner = this.owner;
      this.owner = this.drone.owner();
      // Redirect hijacked drone to scout the former owner's homeland!
      const revengeTarget =
        formerOwner.units(UnitType.MissileSilo)[0]?.tile() ??
        formerOwner.units(UnitType.Airport)[0]?.tile() ??
        formerOwner.units(UnitType.City)[0]?.tile() ??
        formerOwner.spawnTile();
      if (revengeTarget !== undefined) {
        this.targetTile = revengeTarget;
        this.drone.setTargetTile(revengeTarget);
        this.reachedOrbit = false;
      }
      // Give the hijacker fresh battery to scout back
      this.expiresAtTick = Math.max(
        this.expiresAtTick,
        ticks + Math.floor(this.mg.config().reconDroneDuration() * 0.7),
      );
    }

    if (ticks >= this.expiresAtTick) {
      this.drone.delete(false);
      this.active = false;
      return;
    }

    const speed = this.mg.config().reconDroneSpeed();
    if (!this.reachedOrbit) {
      const arrived = this.moveToward(this.targetTile, speed);
      if (arrived) {
        this.reachedOrbit = true;
      }
      return;
    }

    const wp = this.orbitWaypoint();
    if (this.moveToward(wp, speed)) {
      this.orbitIdx = (this.orbitIdx + 1) % DRONE_ORBIT.length;
    }
  }

  private orbitWaypoint(): TileRef {
    const cx = this.mg.x(this.targetTile);
    const cy = this.mg.y(this.targetTile);
    const [ox, oy] = DRONE_ORBIT[this.orbitIdx];
    const tx = Math.max(
      1,
      Math.min(this.mg.width() - 2, cx + ox * DRONE_ORBIT_RADIUS),
    );
    const ty = Math.max(
      1,
      Math.min(this.mg.height() - 2, cy + oy * DRONE_ORBIT_RADIUS),
    );
    return this.mg.ref(tx, ty);
  }

  private moveToward(dst: TileRef, steps: number): boolean {
    for (let i = 0; i < steps; i++) {
      const res = this.pathFinder.next(this.drone!.tile(), dst);
      if (res.status === PathStatus.COMPLETE) {
        return true;
      }
      if (res.status === PathStatus.NEXT) {
        this.drone!.move(res.node);
      } else {
        return true;
      }
    }
    return this.drone!.tile() === dst;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return ReconDroneExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner),
      targetTile: this.targetTile,
      drone: w.unitOrNull(this.drone),
      pathFinder:
        this.mg === undefined ? null : airPathFinderState(this.pathFinder),
      orbitIdx: this.orbitIdx,
      expiresAtTick: this.expiresAtTick,
      reachedOrbit: this.reachedOrbit,
    });
  }

  restoreSnapshot(s: ReconDroneState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.drone = r.unitOrNull(s.drone);
    if (s.pathFinder !== null) {
      this.pathFinder = restoreAirPathFinder(r.game, s.pathFinder);
    }
    this.orbitIdx = s.orbitIdx;
    this.expiresAtTick = s.expiresAtTick;
    this.reachedOrbit = s.reachedOrbit;
  }
}

const ReconDroneStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  targetTile: zTile(),
  drone: zRef().nullable(),
  pathFinder: AirPathFinderSchema.nullable(),
  orbitIdx: zInt(),
  expiresAtTick: zInt(),
  reachedOrbit: z.boolean(),
});
type ReconDroneState = z.infer<typeof ReconDroneStateSchema>;

export const ReconDroneExecutionSnapshot = execSnapshotType({
  name: "ReconDrone",
  version: 1,
  schema: ReconDroneStateSchema,
  cls: () => ReconDroneExecution,
});
