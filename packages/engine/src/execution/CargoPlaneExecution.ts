import { UnitType } from "@openfront/engine-api/game/GameTypes";
import {
  zInt,
  zPlayerRef,
  zRef,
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

export class CargoPlaneExecution implements Execution {
  private active = true;
  private mg: Game;
  private plane: Unit | undefined;
  private pathFinder: SteppingPathFinder<number>;
  private tilesTraveled = 0;

  constructor(
    private origOwner: Player,
    private srcAirport: Unit,
    private dstAirport: Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathFinder = PathFinding.Air(mg);
  }

  tick(ticks: number): void {
    if (this.plane === undefined) {
      if (!this.srcAirport.isActive() || !this.dstAirport.isActive()) {
        this.active = false;
        return;
      }
      this.plane = this.origOwner.buildUnit(
        UnitType.CargoPlane,
        this.srcAirport.tile(),
        { targetUnit: this.dstAirport },
      );
      return;
    }

    if (!this.plane.isActive()) {
      this.active = false;
      return;
    }

    const dstOwner = this.dstAirport.owner();
    if (
      !this.dstAirport.isActive() ||
      dstOwner === this.plane.owner() ||
      !this.plane.owner().canTrade(dstOwner)
    ) {
      this.plane.delete(false);
      this.active = false;
      return;
    }

    const speed = this.mg.config().cargoPlaneSpeed();
    const dstTile = this.dstAirport.tile();
    for (let i = 0; i < speed; i++) {
      const result = this.pathFinder.next(this.plane.tile(), dstTile);
      if (result.status === PathStatus.COMPLETE) {
        this.complete();
        return;
      }
      if (result.status === PathStatus.NEXT) {
        this.plane.move(result.node);
        this.tilesTraveled++;
      } else {
        this.plane.delete(false);
        this.active = false;
        return;
      }
    }
  }

  private complete(): void {
    this.active = false;
    const owner = this.plane!.owner();
    const dstOwner = this.dstAirport.owner();
    this.plane!.delete(false);

    const gold = this.mg.config().cargoPlaneGold(this.tilesTraveled, owner);
    owner.addGold(gold, this.dstAirport.tile());
    if (dstOwner !== owner && dstOwner.isAlive()) {
      const dstGold = this.mg
        .config()
        .cargoPlaneGold(this.tilesTraveled, dstOwner);
      dstOwner.addGold(dstGold, this.dstAirport.tile());
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return CargoPlaneExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      origOwner: w.player(this.origOwner),
      srcAirport: w.unit(this.srcAirport),
      dstAirport: w.unit(this.dstAirport),
      plane: this.plane ? w.unit(this.plane) : null,
      pathFinder:
        this.mg === undefined ? null : airPathFinderState(this.pathFinder),
      tilesTraveled: this.tilesTraveled,
    });
  }

  restoreSnapshot(s: CargoPlaneState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.origOwner = r.player(s.origOwner);
    this.srcAirport = r.unit(s.srcAirport);
    this.dstAirport = r.unit(s.dstAirport);
    this.plane = s.plane !== null ? r.unit(s.plane) : undefined;
    if (s.pathFinder !== null) {
      this.pathFinder = restoreAirPathFinder(r.game, s.pathFinder);
    }
    this.tilesTraveled = s.tilesTraveled;
  }
}

const CargoPlaneStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  origOwner: zPlayerRef(),
  srcAirport: zRef(),
  dstAirport: zRef(),
  plane: zRef().nullable(),
  pathFinder: AirPathFinderSchema.nullable(),
  tilesTraveled: zInt(),
});
type CargoPlaneState = z.infer<typeof CargoPlaneStateSchema>;

export const CargoPlaneExecutionSnapshot = execSnapshotType({
  name: "CargoPlane",
  version: 1,
  schema: CargoPlaneStateSchema,
  cls: () => CargoPlaneExecution,
});
