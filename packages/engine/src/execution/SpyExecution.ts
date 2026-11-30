import { TileRef } from "@openfront/engine-api/game/GameMap";
import {
  MessageType,
  Structures,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { renderNumber } from "@openfront/engine-lib/Format";
import {
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, isUnit, Player, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * Covert Spy agent infiltrated into enemy territory:
 * - Invisible to enemies unless detected by an enemy EW Station!
 * - Grants continuous deep Fog-of-War vision around targetTile for 45s.
 * - Siphons enemy gold every 5 seconds (industrial espionage) and briefly
 *   disrupts adjacent enemy structures (sabotage)!
 */
export class SpyExecution implements Execution {
  private active = true;
  private mg: Game;
  private spy: Unit | null = null;
  private expiresAtTick = 0;
  private lastActionTick = 0;

  constructor(
    private owner: Player,
    private targetTile: TileRef,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.expiresAtTick = ticks + mg.config().spyDuration();
    this.lastActionTick = ticks;
  }

  tick(ticks: number): void {
    if (this.spy === null) {
      const spawnTile = this.owner.canBuild(UnitType.Spy, this.targetTile);
      if (spawnTile === false) {
        this.active = false;
        return;
      }
      this.spy = this.owner.buildUnit(UnitType.Spy, this.targetTile, {
        targetTile: this.targetTile,
        targetPlayer: this.mg.owner(this.targetTile),
      });
      return;
    }

    if (!this.spy.isActive()) {
      this.active = false;
      return;
    }

    if (ticks >= this.expiresAtTick) {
      this.spy.delete(false);
      this.active = false;
      return;
    }

    // Every 50 ticks (5 seconds): siphon gold + sabotage nearby enemy structures
    if (ticks - this.lastActionTick >= 50) {
      this.lastActionTick = ticks;
      const tileOwner = this.mg.owner(this.spy.tile());
      if (
        tileOwner.isPlayer() &&
        tileOwner !== this.owner &&
        !this.owner.isFriendly(tileOwner)
      ) {
        const stealCap = BigInt(this.mg.config().spyGoldStealPerInterval());
        const tenPercent = tileOwner.gold() / 10n;
        const stolen = stealCap < tenPercent ? stealCap : tenPercent;
        if (stolen > 0n) {
          tileOwner.removeGold(stolen);
          this.owner.addGold(stolen, this.spy.tile());
          this.mg.displayMessage(
            "events_display.spy_sabotage_gain",
            MessageType.SPY_SABOTAGE,
            this.owner.id(),
            stolen,
            {
              gold: renderNumber(stolen),
              name: tileOwner.displayName(),
            },
          );
        }

        // Disrupt nearest enemy structure within 25 tiles for 4 seconds
        const nearby = this.mg.nearbyUnits(
          this.spy.tile(),
          25,
          Structures.types,
          ({ unit }) =>
            isUnit(unit) &&
            unit.isActive() &&
            !unit.isUnderConstruction() &&
            unit.owner() === tileOwner,
        );
        if (nearby.length > 0) {
          nearby[0].unit.disableUntil(ticks + 40);
        }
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
    return SpyExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner),
      targetTile: this.targetTile,
      spy: w.unitOrNull(this.spy),
      expiresAtTick: this.expiresAtTick,
      lastActionTick: this.lastActionTick,
    });
  }

  restoreSnapshot(s: SpyState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.spy = r.unitOrNull(s.spy);
    this.expiresAtTick = s.expiresAtTick;
    this.lastActionTick = s.lastActionTick;
  }
}

const SpyStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  targetTile: zTile(),
  spy: zRef().nullable(),
  expiresAtTick: zInt(),
  lastActionTick: zInt(),
});
type SpyState = z.infer<typeof SpyStateSchema>;

export const SpyExecutionSnapshot = execSnapshotType({
  name: "Spy",
  version: 1,
  schema: SpyStateSchema,
  cls: () => SpyExecution,
});
