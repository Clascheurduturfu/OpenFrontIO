import { zRef } from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * Fortified frontline trench: cheap, fast-digging border defense that
 * heavily slows enemy advances and multiplies attacker losses within its
 * tactical radius. Vulnerable to Bunker Buster missiles.
 */
export class TrenchExecution implements Execution {
  private active = true;
  private mg: Game;

  constructor(private trench: Unit) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(_ticks: number): void {
    if (!this.trench.isActive()) {
      this.active = false;
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return TrenchExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      trench: w.unit(this.trench),
    });
  }

  restoreSnapshot(s: TrenchState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.trench = r.unit(s.trench);
  }
}

const TrenchStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  trench: zRef(),
});
type TrenchState = z.infer<typeof TrenchStateSchema>;

export const TrenchExecutionSnapshot = execSnapshotType({
  name: "Trench",
  version: 1,
  schema: TrenchStateSchema,
  cls: () => TrenchExecution,
});
