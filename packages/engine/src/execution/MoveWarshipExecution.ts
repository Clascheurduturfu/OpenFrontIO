import { TileRef } from "@openfront/engine-api/game/GameMap";
import { UnitType } from "@openfront/engine-api/game/GameTypes";
import { zNum, zPlayerRef } from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

export class MoveWarshipExecution implements Execution {
  constructor(
    private owner: Player,
    private unitIds: number[],
    private position: TileRef,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!mg.isValidRef(this.position)) {
      console.warn(`MoveWarshipExecution: position ${this.position} not valid`);
      return;
    }
    // Get water component of new TargetTile for connectivity check
    const newPatrolTileWaterComponent = mg.getWaterComponent(this.position);
    // Cache warship + fighter jet list and build a lookup map
    const movableMap = new Map([
      ...this.owner.units(UnitType.Warship).map((u) => [u.id(), u] as const),
      ...this.owner.units(UnitType.FighterJet).map((u) => [u.id(), u] as const),
    ]);
    // Deduplicate ids so each unit is only moved once
    for (const unitId of new Set(this.unitIds)) {
      const unit = movableMap.get(unitId);
      if (!unit) {
        console.warn(`MoveWarshipExecution: unit ${unitId} not found`);
        continue;
      }
      if (!unit.isActive()) {
        console.warn(`MoveWarshipExecution: unit ${unitId} is not active`);
        continue;
      }
      // Warships must stay in the same water component; fighter jets fly anywhere
      if (
        unit.type() === UnitType.Warship &&
        !mg.hasWaterComponent(unit.tile(), newPatrolTileWaterComponent!)
      ) {
        continue;
      }
      unit.updateWarshipState({
        patrolTile: this.position,
      });
      unit.setTargetTile(undefined);
    }
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return MoveWarshipExecutionSnapshot.write({
      owner: w.player(this.owner),
      unitIds: [...this.unitIds],
      position: this.position,
    });
  }

  restoreSnapshot(s: MoveWarshipState, r: SnapshotReader): void {
    this.owner = r.player(s.owner);
    this.unitIds = s.unitIds;
    this.position = s.position;
  }
}

// position is untrusted intent data (validated in init), so any number.
const MoveWarshipStateSchema = z.object({
  owner: zPlayerRef(),
  unitIds: z.array(zNum()),
  position: zNum(),
});
type MoveWarshipState = z.infer<typeof MoveWarshipStateSchema>;

export const MoveWarshipExecutionSnapshot = execSnapshotType({
  name: "MoveWarship",
  version: 1,
  schema: MoveWarshipStateSchema,
  cls: () => MoveWarshipExecution,
});
