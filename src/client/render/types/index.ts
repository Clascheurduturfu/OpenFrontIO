// Renderer types (units, players, tiles, names, config)
export {
  DEFAULT_NUKE_EXPLOSION_COLOR,
  MAX_NUKE_EXPLOSION_COLORS,
  PlayerTypeEnum,
  TrainType,
} from "./Renderer";
export type {
  AllianceData,
  AttackData,
  AttackRingInput,
  ConquestFx,
  DeadUnitFx,
  EmojiData,
  GhostPreviewData,
  NameEntry,
  NukeExplosionRenderParams,
  NukeTelegraphData,
  NukeTrajectoryData,
  PlayerState,
  PlayerStatic,
  PlayerStatusData,
  RangeWarning,
  RendererConfig,
  TerrainRect,
  UnitState,
} from "./Renderer";

// Frame data — boundary contract between game integration and features
export type { FrameData } from "./FrameData";

// Frame events — per-frame ephemeral events (rendering FX)
export type { BonusEvent, FrameEvents } from "./FrameEvents";

// Unit type string constants and derived sets
export {
  ALL_UNIT_TYPES,
  NUKE_MAGNITUDES,
  NUKE_TYPES,
  SMOOTHED_NUKE_TYPES,
  STRUCTURE_TYPES,
  TRAIL_TYPES,
  UT_AIRPORT,
  UT_ATOM_BOMB,
  UT_BUNKER_BUSTER,
  UT_CARGO_PLANE,
  UT_CITY,
  UT_CRUISE_MISSILE,
  UT_DEFENSE_POST,
  UT_EMP_MISSILE,
  UT_EW_STATION,
  UT_FACTORY,
  UT_FIGHTER_JET,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  UT_MISSILE_SILO,
  UT_PORT,
  UT_RECON_DRONE,
  UT_SAM_LAUNCHER,
  UT_SAM_MISSILE,
  UT_SATELLITE,
  UT_SHELL,
  UT_SPY,
  UT_SPY_BALLOON,
  UT_TACTICAL_LAUNCHER,
  UT_TRADE_SHIP,
  UT_TRAIN,
  UT_TRANSPORT,
  UT_TRENCH,
  UT_WARSHIP,
} from "./UnitType";
