import { UnitType } from "@openfront/engine-api/game/GameTypes";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import {
  zInt,
  zRandom,
  zRef,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { CargoPlaneExecution } from "./CargoPlaneExecution";

export interface WeightedAirport {
  airport: Unit;
  weight: number;
}

export class AirportExecution implements Execution {
  private active = true;
  private mg: Game;
  private airport: Unit;
  private random: PseudoRandom;
  private checkOffset: number;
  private cargoSpawnRejections = 0;

  constructor(airport: Unit) {
    this.airport = airport;
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.random = new PseudoRandom(mg.ticks() + this.airport.id());
    this.checkOffset = mg.ticks() % 10;
  }

  tick(ticks: number): void {
    if (!this.airport.isActive()) {
      this.active = false;
      return;
    }

    if (this.airport.isUnderConstruction() || this.airport.isDisabled()) {
      return;
    }

    // Check every 10 ticks (1s) for performance
    if ((this.mg.ticks() + this.checkOffset) % 10 !== 0) {
      return;
    }

    if (this.mg.config().isUnitDisabled(UnitType.CargoPlane)) {
      return;
    }

    if (!this.shouldSpawnCargoPlane()) {
      return;
    }

    const dst = this.pickTradingAirport(this.tradingAirports());
    if (dst === null) {
      return;
    }

    this.mg.addExecution(
      new CargoPlaneExecution(this.airport.owner(), this.airport, dst),
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  private shouldSpawnCargoPlane(): boolean {
    const numCargoPlanes = this.mg.unitCount(UnitType.CargoPlane);
    const airportLevels = this.airport.owner().unitCount(UnitType.Airport);
    for (let i = 0; i < this.airport.level(); i++) {
      const rate = this.mg
        .config()
        .cargoPlaneSpawnRate(
          this.cargoSpawnRejections,
          numCargoPlanes,
          airportLevels,
        );
      if (this.random.chance(rate)) {
        this.cargoSpawnRejections = 0;
        return true;
      }
      this.cargoSpawnRejections++;
    }
    return false;
  }

  private tradingAirports(): WeightedAirport[] {
    const owner = this.airport.owner();
    const airports = this.mg
      .players()
      .filter((p) => p !== owner && p.canTrade(owner))
      .flatMap((p) => p.units(UnitType.Airport))
      .filter(
        (a) =>
          a.isActive() &&
          !a.isUnderConstruction() &&
          !a.isMarkedForDeletion() &&
          !a.isDisabled(),
      );

    return airports.map((other) => {
      let mult = 1;
      if (owner.isFriendly(other.owner())) {
        mult = 2;
      }
      return { airport: other, weight: other.level() * mult };
    });
  }

  private pickTradingAirport(airports: WeightedAirport[]): Unit | null {
    let total = 0;
    for (const a of airports) {
      total += a.weight;
    }
    if (total === 0) return null;
    let roll = this.random.nextInt(0, total);
    for (const a of airports) {
      roll -= a.weight;
      if (roll < 0) return a.airport;
    }
    return airports[airports.length - 1]?.airport ?? null;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return AirportExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      airport: w.unit(this.airport),
      random: this.random ? w.random(this.random) : null,
      checkOffset: this.checkOffset ?? 0,
      cargoSpawnRejections: this.cargoSpawnRejections,
    });
  }

  restoreSnapshot(s: AirportState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.airport = r.unit(s.airport);
    if (s.random !== null) this.random = r.random(s.random);
    this.checkOffset = s.checkOffset;
    this.cargoSpawnRejections = s.cargoSpawnRejections;
  }
}

const AirportStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  airport: zRef(),
  random: zRandom().nullable(),
  checkOffset: zInt(),
  cargoSpawnRejections: zInt(),
});
type AirportState = z.infer<typeof AirportStateSchema>;

export const AirportExecutionSnapshot = execSnapshotType({
  name: "Airport",
  version: 1,
  schema: AirportStateSchema,
  cls: () => AirportExecution,
});
