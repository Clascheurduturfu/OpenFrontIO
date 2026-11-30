import { zRef } from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

export class TacticalLauncherExecution implements Execution {
  private active = true;
  private mg: Game;
  private launcher: Unit;

  constructor(launcher: Unit) {
    this.launcher = launcher;
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    if (this.launcher.isUnderConstruction()) {
      return;
    }

    if (!this.launcher.isActive()) {
      this.active = false;
      return;
    }

    if (this.launcher.isDisabled()) {
      return;
    }

    const frontTime = this.launcher.missileTimerQueue()[0];
    if (frontTime === undefined) {
      return;
    }

    const cooldown =
      this.mg.config().TacticalLauncherCooldown() -
      (this.mg.ticks() - frontTime);

    if (cooldown <= 0) {
      this.launcher.reloadMissile();
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return TacticalLauncherExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      launcher: w.unit(this.launcher),
    });
  }

  restoreSnapshot(s: TacticalLauncherState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.launcher = r.unit(s.launcher);
  }
}

const TacticalLauncherStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  launcher: zRef(),
});
type TacticalLauncherState = z.infer<typeof TacticalLauncherStateSchema>;

export const TacticalLauncherExecutionSnapshot = execSnapshotType({
  name: "TacticalLauncher",
  version: 1,
  schema: TacticalLauncherStateSchema,
  cls: () => TacticalLauncherExecution,
});
