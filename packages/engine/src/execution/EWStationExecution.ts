import { MessageType, UnitType } from "@openfront/engine-api/game/GameTypes";
import { zInt, zRef } from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, isUnit, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * Electronic Warfare / Cyber Station:
 * 1. Hacks & hijacks enemy Recon Drones entering its cyber radius (flips ownership!).
 * 2. Detects and eliminates enemy Spies operating nearby.
 * 3. Projects a satellite-jamming blind zone in Fog of War (enforced in renderer).
 * Vulnerable to EMP Missiles and Bunker Busters.
 */
export class EWStationExecution implements Execution {
  private active = true;
  private mg: Game;
  /** Map of enemy drone unitId -> tick when lock-on started */
  private hackProgress = new Map<number, number>();

  constructor(private station: Unit) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    if (!this.station.isActive()) {
      this.active = false;
      return;
    }

    if (this.station.isUnderConstruction() || this.station.isDisabled()) {
      this.hackProgress.clear();
      return;
    }

    const owner = this.station.owner();
    const baseRange = this.mg.config().ewStationRange();
    // Upgrading EW Station widens cyber range (+8 tiles per level, capped at +40)
    const range = baseRange + Math.min(40, (this.station.level() - 1) * 8);

    // 1. Scan for enemy Recon Drones to hijack
    if (this.mg.unitCount(UnitType.ReconDrone) > 0) {
      const drones = this.mg.nearbyUnits(
        this.station.tile(),
        range,
        [UnitType.ReconDrone],
        ({ unit }) =>
          isUnit(unit) &&
          unit.isActive() &&
          unit.owner() !== owner &&
          !owner.isFriendly(unit.owner()),
      );

      const seenIds = new Set<number>();
      const hackDuration = this.mg.config().ewHackDuration();
      for (const { unit: drone } of drones) {
        const id = drone.id();
        seenIds.add(id);
        const startTick = this.hackProgress.get(id);
        if (startTick === undefined) {
          this.hackProgress.set(id, ticks);
        } else if (ticks - startTick >= hackDuration) {
          // HIJACK! Flip drone ownership to this EW station's owner
          const prevOwner = drone.owner();
          drone.setOwner(owner);
          this.hackProgress.delete(id);

          this.mg.displayMessage(
            "events_display.drone_hijacked_success",
            MessageType.DRONE_HIJACKED,
            owner.id(),
            undefined,
            { name: prevOwner.displayName() },
            drone.id(),
            prevOwner.id(),
          );
          this.mg.displayMessage(
            "events_display.drone_hijacked_lost",
            MessageType.DRONE_HIJACKED,
            prevOwner.id(),
            undefined,
            { name: owner.displayName() },
            drone.id(),
            owner.id(),
          );
        }
      }

      for (const trackedId of this.hackProgress.keys()) {
        if (!seenIds.has(trackedId)) {
          this.hackProgress.delete(trackedId);
        }
      }
    } else if (this.hackProgress.size > 0) {
      this.hackProgress.clear();
    }

    // 2. Counter-intelligence: detect & eliminate enemy Spies every 5 ticks
    if (ticks % 5 === 0 && this.mg.unitCount(UnitType.Spy) > 0) {
      const detectRange =
        this.mg.config().ewSpyDetectRange() +
        Math.min(30, (this.station.level() - 1) * 6);
      const spies = this.mg.nearbyUnits(
        this.station.tile(),
        detectRange,
        [UnitType.Spy],
        ({ unit }) =>
          isUnit(unit) &&
          unit.isActive() &&
          unit.owner() !== owner &&
          !owner.isFriendly(unit.owner()),
      );
      for (const { unit: spy } of spies) {
        const spyOwner = spy.owner();
        spy.delete(true, owner);
        this.mg.displayMessage(
          "events_display.spy_detected_owner",
          MessageType.SPY_DETECTED,
          owner.id(),
          undefined,
          { name: spyOwner.displayName() },
        );
        this.mg.displayMessage(
          "events_display.spy_detected_caught",
          MessageType.SPY_DETECTED,
          spyOwner.id(),
          undefined,
          { name: owner.displayName() },
        );
      }
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return EWStationExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      station: w.unit(this.station),
      hackProgress: [...this.hackProgress.entries()].map(([id, tick]) => ({
        id,
        tick,
      })),
    });
  }

  restoreSnapshot(s: EWStationState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.station = r.unit(s.station);
    this.hackProgress = new Map(s.hackProgress.map((e) => [e.id, e.tick]));
  }
}

const EWStationStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  station: zRef(),
  hackProgress: z.array(z.object({ id: zInt(), tick: zInt() })),
});
type EWStationState = z.infer<typeof EWStationStateSchema>;

export const EWStationExecutionSnapshot = execSnapshotType({
  name: "EWStation",
  version: 1,
  schema: EWStationStateSchema,
  cls: () => EWStationExecution,
});
