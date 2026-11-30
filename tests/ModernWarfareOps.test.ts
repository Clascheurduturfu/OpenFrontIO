import { TileRef } from "@openfront/engine-api/game/GameMap";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  PlayerInfo,
  PlayerType,
  TerrainType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { GameConfig, GameID } from "@openfront/engine-api/Schemas";
import { EngineConfig } from "@openfront/engine/configuration/EngineConfig";
import { ConstructionExecution } from "@openfront/engine/execution/ConstructionExecution";
import { SpawnExecution } from "@openfront/engine/execution/SpawnExecution";
import { Game, Player } from "@openfront/engine/game/Game";
import { GameImpl } from "@openfront/engine/game/GameImpl";
import {
  restoreGame,
  snapshotGame,
} from "@openfront/engine/snapshot/GameSnapshot";
import { applyGameConfigPatch } from "../src/server/ConfigPatch";
import { setup } from "./util/Setup";

const GAME_ID: GameID = "mod_ops1";

async function createTwoPlayerGame(
  extraConfig: Partial<GameConfig> = {},
): Promise<{
  game: Game;
  p1: Player;
  p2: Player;
  p1Tile: TileRef;
  p2Tile: TileRef;
}> {
  const game = await setup(
    "plains",
    {
      infiniteGold: true,
      instantBuild: true,
      infiniteTroops: false,
      spawnImmunityDuration: 0,
      ...extraConfig,
    },
    [],
    undefined,
    EngineConfig,
  );

  const p1Info = new PlayerInfo("Alpha", PlayerType.Human, null, "p1_id");
  const p2Info = new PlayerInfo("Bravo", PlayerType.Human, null, "p2_id");
  game.addPlayer(p1Info);
  game.addPlayer(p2Info);

  const p1Tile = game.ref(25, 25);
  const p2Tile = game.ref(75, 75);

  game.addExecution(
    new SpawnExecution(GAME_ID, p1Info, p1Tile),
    new SpawnExecution(GAME_ID, p2Info, p2Tile),
  );
  // Let SpawnExecution init (tick 1) and execute (tick 2) before expanding territory
  game.executeNextTick();
  game.executeNextTick();

  const p1 = game.player("p1_id");
  const p2 = game.player("p2_id");

  // Paint a clean 40x40 territory block around each player's base so
  // multiple structures / trench lines can be placed freely.
  for (let dy = -20; dy <= 20; dy++) {
    for (let dx = -20; dx <= 20; dx++) {
      p1.conquer(game.ref(25 + dx, 25 + dy));
      p2.conquer(game.ref(75 + dx, 75 + dy));
    }
  }
  if (!extraConfig.infiniteGold) {
    p1.addGold(5_000_000n);
    p2.addGold(5_000_000n);
  }
  game.executeNextTick();

  return {
    game,
    p1,
    p2,
    p1Tile,
    p2Tile,
  };
}

function advanceTicks(game: Game, n: number): void {
  for (let i = 0; i < n; i++) {
    game.executeNextTick();
  }
}

describe("Modern Warfare & Intel Ops Expansion", () => {
  it("Tactical Launcher fires Cruise Missile without leaving radioactive fallout", async () => {
    const { game, p1, p1Tile, p2Tile } = await createTwoPlayerGame();

    game.addExecution(
      new ConstructionExecution(p1, UnitType.TacticalLauncher, p1Tile),
    );
    advanceTicks(game, 3);
    expect(p1.units(UnitType.TacticalLauncher).length).toBe(1);

    game.addExecution(
      new ConstructionExecution(p1, UnitType.CruiseMissile, p2Tile),
    );
    advanceTicks(game, 40);

    // Cruise missile detonates cleanly without creating fallout
    expect(game.numTilesWithFallout()).toBe(0);
    expect(p1.units(UnitType.CruiseMissile).length).toBe(0);
  });

  it("EMP Missile disables enemy structures and crashes enemy Recon Drones", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame();

    // P1 builds Tactical Launcher; P2 builds Missile Silo + Airport + Recon Drone
    game.addExecution(
      new ConstructionExecution(p1, UnitType.TacticalLauncher, p1Tile),
      new ConstructionExecution(p2, UnitType.MissileSilo, p2Tile),
      new ConstructionExecution(p2, UnitType.Airport, game.ref(58, 75)),
    );
    advanceTicks(game, 4);

    // P2 launches a Recon Drone hovering over P2's own base
    game.addExecution(
      new ConstructionExecution(p2, UnitType.ReconDrone, p2Tile),
    );
    advanceTicks(game, 10);
    expect(p2.units(UnitType.ReconDrone).length).toBe(1);

    const silo = p2.units(UnitType.MissileSilo)[0];
    expect(silo.isDisabled()).toBe(false);

    // P1 fires EMP Missile at P2's base
    game.addExecution(
      new ConstructionExecution(p1, UnitType.EMPMissile, p2Tile),
    );
    advanceTicks(game, 40);

    // Silo should be EMP-disabled and drone crashed!
    expect(silo.isDisabled()).toBe(true);
    expect(p2.units(UnitType.ReconDrone).length).toBe(0);
    expect(game.numTilesWithFallout()).toBe(0);
  });

  it("Bunker Buster shatters enemy Trenches and Defense Posts", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame();

    game.addExecution(
      new ConstructionExecution(p1, UnitType.TacticalLauncher, p1Tile),
      new ConstructionExecution(p2, UnitType.Trench, p2Tile),
      new ConstructionExecution(p2, UnitType.DefensePost, game.ref(75, 58)),
    );
    advanceTicks(game, 4);
    expect(p2.units(UnitType.Trench).length).toBe(1);
    expect(p2.units(UnitType.DefensePost).length).toBe(1);

    game.addExecution(
      new ConstructionExecution(p1, UnitType.BunkerBuster, p2Tile),
    );
    advanceTicks(game, 40);

    expect(p2.units(UnitType.Trench).length).toBe(0);
    expect(p2.units(UnitType.DefensePost).length).toBe(0);
    expect(game.numTilesWithFallout()).toBe(0);
  });

  it("Trenches allow tighter frontline spacing and boost defense significantly in attackLogic", async () => {
    const { game, p1, p1Tile } = await createTwoPlayerGame();
    const t2 = game.ref(25 + 8, 25);

    game.addExecution(new ConstructionExecution(p1, UnitType.Trench, p1Tile));
    advanceTicks(game, 2);
    game.addExecution(new ConstructionExecution(p1, UnitType.Trench, t2));
    advanceTicks(game, 2);

    // Tighter spacing (8 < structureMinDist 15) succeeds for trenches
    expect(p1.units(UnitType.Trench).length).toBe(2);

    const baseInput = {
      terrain: TerrainType.Plains,
      attackTroops: 10_000,
      attacker: { type: PlayerType.Human, numTiles: 500 },
      defender: {
        type: PlayerType.Human,
        numTiles: 500,
        troops: 10_000,
        isTraitor: false,
        isDisconnectedTeammate: false,
      },
      defenderHasDefensePost: false,
      defenderHasTrench: false,
      falloutRatio: null,
      borderSize: 20,
    };

    const openResult = game.config().attackLogic(baseInput);
    const trenchResult = game.config().attackLogic({
      ...baseInput,
      defenderHasTrench: true,
    });

    expect(trenchResult.attackerTroopLoss).toBeGreaterThan(
      openResult.attackerTroopLoss * 5,
    );
    expect(trenchResult.tickFraction).toBeGreaterThan(
      openResult.tickFraction * 3,
    );
  });

  it("Airports spawn Cargo Planes that fly across land and earn air-trade gold", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame({
      infiniteGold: false,
      startingGold: 5_000_000,
    });

    game.addExecution(
      new ConstructionExecution(p1, UnitType.Airport, p1Tile),
      new ConstructionExecution(p2, UnitType.Airport, p2Tile),
    );
    advanceTicks(game, 4);

    const goldBefore = p1.gold();
    let sawCargoPlane = false;
    for (let i = 0; i < 400; i++) {
      game.executeNextTick();
      if (game.unitCount(UnitType.CargoPlane) > 0) {
        sawCargoPlane = true;
      }
    }

    expect(sawCargoPlane).toBe(true);
    expect(p1.gold()).toBeGreaterThan(goldBefore);
  });

  it("EW Station hijacks enemy Recon Drones and redirects them, while ignoring Spy Balloons", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame();

    game.addExecution(
      new ConstructionExecution(p1, UnitType.Airport, p1Tile),
      new ConstructionExecution(p2, UnitType.EWStation, p2Tile),
    );
    advanceTicks(game, 4);

    // P1 sends Recon Drone and Spy Balloon directly toward P2's EW Station
    game.addExecution(
      new ConstructionExecution(p1, UnitType.ReconDrone, p2Tile),
      new ConstructionExecution(p1, UnitType.SpyBalloon, p2Tile),
    );
    advanceTicks(game, 60);

    // Drone gets hijacked by P2's EW Station!
    expect(p2.units(UnitType.ReconDrone).length).toBe(1);
    expect(p1.units(UnitType.ReconDrone).length).toBe(0);

    // Spy Balloon is passive optics — immune to cyber hacking, stays owned by P1!
    expect(p1.units(UnitType.SpyBalloon).length).toBe(1);
    expect(p2.units(UnitType.SpyBalloon).length).toBe(0);
  });

  it("Fighter Jet intercepts and shoots down enemy Spy Balloons", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame();

    game.addExecution(
      new ConstructionExecution(p1, UnitType.Airport, p1Tile),
      new ConstructionExecution(p2, UnitType.Airport, p2Tile),
    );
    advanceTicks(game, 4);

    game.addExecution(
      new ConstructionExecution(p2, UnitType.FighterJet, p2Tile),
      new ConstructionExecution(p1, UnitType.SpyBalloon, p2Tile),
    );
    advanceTicks(game, 180);

    expect(p2.units(UnitType.FighterJet).length).toBe(1);
    expect(p1.units(UnitType.SpyBalloon).length).toBe(0);
  });

  it("Spy steals enemy gold when undetected and is neutralized by an enemy EW Station", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame({
      infiniteGold: false,
      startingGold: 5_000_000,
    });

    game.addExecution(
      new ConstructionExecution(p1, UnitType.EWStation, p1Tile),
    );
    advanceTicks(game, 3);

    game.addExecution(new ConstructionExecution(p1, UnitType.Spy, p2Tile));
    advanceTicks(game, 3);
    expect(p1.units(UnitType.Spy).length).toBe(1);

    const p2GoldBefore = p2.gold();
    advanceTicks(game, 60);
    // Spy siphoned gold from P2!
    expect(p2.gold()).toBeLessThan(p2GoldBefore);

    // Now P2 builds an EW Station right next to the Spy -> counter-intel catches it!
    game.addExecution(
      new ConstructionExecution(p2, UnitType.EWStation, p2Tile),
    );
    advanceTicks(game, 15);
    expect(p1.units(UnitType.Spy).length).toBe(0);
  });

  it("Satellite launches into orbital sweep and fogOfWar patches cleanly in Private Rooms", async () => {
    const { game, p1, p1Tile, p2Tile } = await createTwoPlayerGame({
      fogOfWar: true,
    });
    expect(game.config().fogOfWar()).toBe(true);
    expect(game.config().visionRadius(UnitType.Satellite)).toBeGreaterThan(100);

    game.addExecution(
      new ConstructionExecution(p1, UnitType.EWStation, p1Tile),
    );
    advanceTicks(game, 3);

    game.addExecution(
      new ConstructionExecution(p1, UnitType.Satellite, p2Tile),
    );
    advanceTicks(game, 10);
    expect(p1.units(UnitType.Satellite).length).toBe(1);

    // Verify server ConfigPatch allows toggling fogOfWar in Private Rooms
    const cfg: GameConfig = {
      gameMap: GameMapType.World,
      difficulty: Difficulty.Easy,
      donateGold: true,
      donateTroops: true,
      gameType: GameType.Private,
      gameMode: GameMode.FFA,
      gameMapSize: GameMapSize.Normal,
      nations: "default",
      bots: 0,
      infiniteGold: false,
      infiniteTroops: false,
      instantBuild: false,
      randomSpawn: false,
    };
    applyGameConfigPatch(cfg, { fogOfWar: true });
    expect(cfg.fogOfWar).toBe(true);
    applyGameConfigPatch(cfg, { fogOfWar: false });
    expect(cfg.fogOfWar).toBe(false);
  });

  it("Snapshots and restores all new Modern Warfare & Intel Ops executions cleanly", async () => {
    const { game, p1, p2, p1Tile, p2Tile } = await createTwoPlayerGame({
      fogOfWar: true,
    });

    game.addExecution(
      new ConstructionExecution(p1, UnitType.TacticalLauncher, p1Tile),
      new ConstructionExecution(p1, UnitType.Airport, game.ref(25, 42)),
      new ConstructionExecution(p1, UnitType.Trench, game.ref(38, 25)),
      new ConstructionExecution(p1, UnitType.EWStation, game.ref(10, 10)),
      new ConstructionExecution(p2, UnitType.Airport, p2Tile),
    );
    advanceTicks(game, 4);

    game.addExecution(
      new ConstructionExecution(p1, UnitType.FighterJet, p2Tile),
      new ConstructionExecution(p1, UnitType.ReconDrone, p2Tile),
      new ConstructionExecution(p1, UnitType.SpyBalloon, p2Tile),
      new ConstructionExecution(p1, UnitType.Satellite, p2Tile),
      new ConstructionExecution(p1, UnitType.Spy, p2Tile),
    );
    advanceTicks(game, 5);

    const bytes = snapshotGame(game as GameImpl);
    expect(bytes.byteLength).toBeGreaterThan(0);

    // Restore on fresh terrain maps and continue ticking cleanly
    const fresh = await setup("plains", {}, [], undefined, EngineConfig);
    const restored = restoreGame(bytes, {
      gameMap: fresh.map(),
      miniGameMap: fresh.miniMap(),
      config: (gc) => new EngineConfig(gc, false),
    });
    for (let i = 0; i < 10; i++) {
      restored.executeNextTick();
    }
    expect(restored.player("p1_id").units(UnitType.TacticalLauncher).length).toBe(1);
    expect(restored.player("p1_id").units(UnitType.Airport).length).toBe(1);
    expect(restored.player("p1_id").units(UnitType.Trench).length).toBe(1);
    expect(restored.player("p1_id").units(UnitType.EWStation).length).toBe(1);
    expect(restored.player("p1_id").units(UnitType.FighterJet).length).toBe(1);
    expect(restored.player("p1_id").units(UnitType.Satellite).length).toBe(1);
  });
});
