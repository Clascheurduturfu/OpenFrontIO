import { TileRef } from "@openfront/engine-api/game/GameMap";
import { MessageType, UnitType } from "@openfront/engine-api/game/GameTypes";
import { renderNumber } from "@openfront/engine-lib/Format";
import {
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, isUnit, Player, Unit } from "../game/Game";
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
import { ShellExecution } from "./ShellExecution";

// Deterministic 8-point orbit around patrol center
const ORBIT_OFFSETS: readonly [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

const ORBIT_RADIUS = 18;

export class FighterJetExecution implements Execution {
  private active = true;
  private mg: Game;
  private jet: Unit | null = null;
  private pathFinder: SteppingPathFinder<TileRef>;
  private orbitIdx = 0;
  private lastAttackTick = 0;
  private target: Unit | null = null;

  constructor(
    private owner: Player,
    private patrolTile: TileRef,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathFinder = PathFinding.Air(mg);
  }

  tick(ticks: number): void {
    if (this.jet === null) {
      const spawnTile = this.owner.canBuild(
        UnitType.FighterJet,
        this.patrolTile,
      );
      if (spawnTile === false) {
        this.active = false;
        return;
      }
      this.jet = this.owner.buildUnit(UnitType.FighterJet, spawnTile, {
        patrolTile: this.patrolTile,
      });
      return;
    }

    if (!this.jet.isActive()) {
      this.active = false;
      return;
    }

    // Sync patrol tile if player reassigned it via MoveWarshipExecution
    const ws = this.jet.warshipState();
    if (ws.patrolTile !== undefined && ws.patrolTile !== this.patrolTile) {
      this.patrolTile = ws.patrolTile;
    }

    if (this.jet.owner() !== this.owner) {
      this.owner = this.jet.owner();
    }

    // Passive slow repair near friendly airport
    if (
      ticks % 20 === 0 &&
      this.jet.health() < this.jet.maxHealth() &&
      this.mg.anyUnitNearby(
        this.jet.tile(),
        60,
        [UnitType.Airport],
        (u) => u.owner().smallID() === this.owner.smallID(),
      )
    ) {
      this.jet.modifyHealth(15);
    }

    // Acquire air target: enemy FighterJets, ReconDrones, SpyBalloons, CargoPlanes
    if (
      this.target === null ||
      !this.target.isActive() ||
      this.owner.isFriendly(this.target.owner()) ||
      this.mg.euclideanDistSquared(this.jet.tile(), this.target.tile()) >
        this.mg.config().fighterJetTargetingRange() ** 2
    ) {
      this.target = this.findTarget();
    }

    const speed = this.mg.config().fighterJetSpeed();
    if (this.target !== null) {
      // Intercept target
      this.moveToward(this.target.tile(), speed);

      const attackDist2 = 30 * 30;
      const dist2 = this.mg.euclideanDistSquared(
        this.jet.tile(),
        this.target.tile(),
      );
      if (
        dist2 <= attackDist2 &&
        ticks - this.lastAttackTick >= this.mg.config().fighterJetAttackRate()
      ) {
        this.lastAttackTick = ticks;
        const targetType = this.target.type();
        if (targetType === UnitType.CargoPlane) {
          // Shoot down enemy cargo plane and claim air-piracy bounty!
          const victimOwner = this.target.owner();
          this.target.delete(true, this.owner);
          const bounty = 50_000n;
          this.owner.addGold(bounty, this.jet.tile());
          this.mg.displayMessage(
            "events_display.air_trade_pirated",
            MessageType.AIR_TRADE_PIRATED,
            this.owner.id(),
            bounty,
            {
              gold: renderNumber(bounty),
              name: victimOwner.displayName(),
            },
          );
          this.target = null;
        } else if (
          targetType === UnitType.ReconDrone ||
          targetType === UnitType.SpyBalloon
        ) {
          const victimOwner = this.target.owner();
          this.target.modifyHealth(
            -this.mg.config().fighterJetDamage(),
            this.owner,
          );
          if (!this.target.isActive()) {
            this.mg.displayMessage(
              "events_display.drone_destroyed",
              MessageType.DRONE_DESTROYED,
              victimOwner.id(),
              undefined,
              { name: this.owner.displayName() },
            );
            this.target = null;
          }
        } else {
          // Dogfight with enemy FighterJet via rapid shell burst
          this.mg.addExecution(
            new ShellExecution(
              this.jet.tile(),
              this.owner,
              this.jet,
              this.target,
            ),
          );
        }
      }
      return;
    }

    // Patrol orbit around patrolTile
    const waypoint = this.currentOrbitWaypoint();
    const reached = this.moveToward(waypoint, speed);
    if (reached) {
      this.orbitIdx = (this.orbitIdx + 1) % ORBIT_OFFSETS.length;
    }
  }

  private findTarget(): Unit | null {
    const range = this.mg.config().fighterJetTargetingRange();
    const candidates = this.mg.nearbyUnits(
      this.jet!.tile(),
      range,
      [
        UnitType.FighterJet,
        UnitType.ReconDrone,
        UnitType.SpyBalloon,
        UnitType.CargoPlane,
      ],
      ({ unit }) =>
        isUnit(unit) &&
        unit.isActive() &&
        unit.owner() !== this.owner &&
        !this.owner.isFriendly(unit.owner()),
    );
    if (candidates.length === 0) return null;
    // Prioritize enemy FighterJets, then ReconDrones/SpyBalloons, then CargoPlanes
    const prio = (t: UnitType): number => {
      switch (t) {
        case UnitType.FighterJet:
          return 0;
        case UnitType.ReconDrone:
          return 1;
        case UnitType.SpyBalloon:
          return 2;
        case UnitType.CargoPlane:
          return 3;
        default:
          return 4;
      }
    };
    candidates.sort((a, b) => {
      const pa = prio(a.unit.type());
      const pb = prio(b.unit.type());
      if (pa !== pb) return pa - pb;
      return a.distSquared - b.distSquared;
    });
    return candidates[0].unit;
  }

  private currentOrbitWaypoint(): TileRef {
    const cx = this.mg.x(this.patrolTile);
    const cy = this.mg.y(this.patrolTile);
    const [ox, oy] = ORBIT_OFFSETS[this.orbitIdx];
    const tx = Math.max(
      1,
      Math.min(this.mg.width() - 2, cx + ox * ORBIT_RADIUS),
    );
    const ty = Math.max(
      1,
      Math.min(this.mg.height() - 2, cy + oy * ORBIT_RADIUS),
    );
    return this.mg.ref(tx, ty);
  }

  private moveToward(dst: TileRef, steps: number): boolean {
    for (let i = 0; i < steps; i++) {
      const res = this.pathFinder.next(this.jet!.tile(), dst);
      if (res.status === PathStatus.COMPLETE) {
        return true;
      }
      if (res.status === PathStatus.NEXT) {
        this.jet!.move(res.node);
      } else {
        return true;
      }
    }
    return this.jet!.tile() === dst;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return FighterJetExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner),
      patrolTile: this.patrolTile,
      jet: w.unitOrNull(this.jet),
      pathFinder:
        this.mg === undefined ? null : airPathFinderState(this.pathFinder),
      orbitIdx: this.orbitIdx,
      lastAttackTick: this.lastAttackTick,
      target: w.unitOrNull(this.target),
    });
  }

  restoreSnapshot(s: FighterJetState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner = r.player(s.owner);
    this.patrolTile = s.patrolTile;
    this.jet = r.unitOrNull(s.jet);
    if (s.pathFinder !== null) {
      this.pathFinder = restoreAirPathFinder(r.game, s.pathFinder);
    }
    this.orbitIdx = s.orbitIdx;
    this.lastAttackTick = s.lastAttackTick;
    this.target = r.unitOrNull(s.target);
  }
}

const FighterJetStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  patrolTile: zTile(),
  jet: zRef().nullable(),
  pathFinder: AirPathFinderSchema.nullable(),
  orbitIdx: zInt(),
  lastAttackTick: zInt(),
  target: zRef().nullable(),
});
type FighterJetState = z.infer<typeof FighterJetStateSchema>;

export const FighterJetExecutionSnapshot = execSnapshotType({
  name: "FighterJet",
  version: 1,
  schema: FighterJetStateSchema,
  cls: () => FighterJetExecution,
});
