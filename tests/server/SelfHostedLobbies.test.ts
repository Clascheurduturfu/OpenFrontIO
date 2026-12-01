import { GameMapType, GameMode } from "@openfront/engine-api/game/GameTypes";
import { describe, expect, it } from "vitest";
import { authorizeIntent, type IntentActor } from "../../src/server/IntentAuthorization";
import { ListingState } from "../../src/server/ListingState";

const hostActor: IntentActor = {
  clientID: "host1",
  isLobbyCreator: true,
  isAdmin: false,
  isAdminBot: false,
};

describe("Self-hosted open custom lobbies", () => {
  it("disables autoStartAt when ListingState is marked noAutoStart", () => {
    const regular = new ListingState();
    regular.setListed(true, 120_000, false);
    expect(regular.isListed()).toBe(true);
    expect(regular.hasNoAutoStart()).toBe(false);
    expect(regular.autoStartAt()).toBeTypeOf("number");

    const openCustom = new ListingState();
    openCustom.setListed(true, undefined, true);
    expect(openCustom.isListed()).toBe(true);
    expect(openCustom.hasNoAutoStart()).toBe(true);
    expect(openCustom.autoStartAt()).toBeUndefined();

    openCustom.setListed(false);
    expect(openCustom.isListed()).toBe(false);
    expect(openCustom.hasNoAutoStart()).toBe(false);
  });

  it("allows host config updates and kicking in openCustomLobby while keeping prod listed lobbies locked", () => {
    const updateIntent = {
      type: "update_game_config" as const,
      config: {
        gameMap: GameMapType.World,
        gameMode: GameMode.FFA,
        fogOfWar: true,
      },
    };
    const kickIntent = {
      type: "kick_player" as const,
      targetClientID: "guest1",
    };

    const lockedState = {
      isPublic: false,
      isListed: true,
      openCustomLobby: false,
      isQueued: false,
      hasStarted: false,
    };
    expect(authorizeIntent(updateIntent, hostActor, lockedState)?.status).toBe(409);
    expect(authorizeIntent(kickIntent, hostActor, lockedState)?.status).toBe(403);

    const openState = {
      isPublic: false,
      isListed: true,
      openCustomLobby: true,
      isQueued: false,
      hasStarted: false,
    };
    expect(authorizeIntent(updateIntent, hostActor, openState)).toBeNull();
    expect(authorizeIntent(kickIntent, hostActor, openState)).toBeNull();
  });
});
