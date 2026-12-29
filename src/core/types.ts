import type { Quat, Vec3 } from './math';

export type Nationality =
  | 'fuso'
  | 'karlsland'
  | 'britannia'
  | 'liberion'
  | 'gallia'
  | 'orussia'
  | 'suomus'
  | 'romagna';
export type AmmoType = 'ball' | 'api' | 'magic';
export type Slot = 'main' | 'secondary';
export type FlightState = 'CRUISE' | 'BOOST' | 'BRAKE' | 'EVADE' | 'STALL' | 'DEFEATED';
export type GameMode = 'BOOT' | 'TITLE' | 'HANGAR' | 'BRIEFING' | 'SORTIE' | 'PAUSED' | 'DEBRIEF';
export type LoadState = 'SAFE' | 'WARNING' | 'OVERLOAD';
export type WeaponKind = 'machine_gun' | 'autocannon' | 'anti_tank_rifle' | 'rocket_launcher' | 'melee_magic';

export interface Cost {
  supplyPoints: number;
  coreSalvage: number;
}

export interface Loadout {
  strikerId: string;
  mainWeaponId: string;
  dualWield: boolean;
  secondaryWeaponId: string | null;
}

/** Loadout as kept in the save file (01 §1.8). */
export interface SavedLoadout extends Loadout {
  mainAmmoType: AmmoType;
  secondaryAmmoType: AmmoType | null;
}

export type Levels = Record<string, number>;

export interface Settings {
  masterVolume: number;
  bgmVolume: number;
  sfxVolume: number;
  mouseSensitivity: number;
  invertY: boolean;
  reduceFlashes: boolean;
  holdToShield: boolean;
  holdToAim: boolean;
  quality: 'low' | 'medium' | 'high';
  difficulty: Difficulty;
  showTips: boolean;
  /** Companions fly along on missions. */
  wingmen: boolean;
}

export type Difficulty = 'relaxed' | 'normal' | 'hard' | 'ace';

export interface ScoreState {
  chain: number;
  chainTimer: number;
  maxChain: number;
  points: number;
  damageTaken: number;
  kills: number;
  killedThreat: number;
  spawnedThreat: number;
  perfectEvades: number;
  lossCooldown: number;
}

export interface MissionRecord {
  clearCount: number;
  bestRank: 'S' | 'A' | 'B' | 'C' | null;
  bestTimeSec: number | null;
}

export interface SaveData {
  saveVersion: number;
  contentVersion: string;
  revision: number;
  updatedAt: string;
  resources: Cost;
  unlocked: { characterIds: string[]; strikerIds: string[]; weaponIds: string[] };
  upgradeLevels: { strikers: Record<string, Levels>; weapons: Record<string, Levels> };
  activeCharacterId: string;
  loadouts: Record<string, SavedLoadout>;
  missions: Record<string, MissionRecord>;
  settings: Settings;
  endlessRecord?: { highScore: number; bestWave: number; bestTimeSec: number };
}

/** What a sortie is built from: the loadout plus what the save adds to it. */
export interface Selection {
  characterId: string;
  loadout: Loadout;
  /** Upgrade levels of the chosen striker and weapons; absent means all zero. */
  /** The ultimate of the secondary weapon is open. */
  ultimate?: boolean;
  levels?: { striker: Levels; main: Levels; secondary: Levels };
  /** Campaign missions cleared: practice eases the magic demand of every unit (02 §2.6). Absent means none. */
  training?: number;
  /** Chosen and unlocked ammunition; absent means ball with every listed type open. */
  ammo?: {
    main: AmmoType;
    secondary: AmmoType | null;
    mainAllowed: readonly AmmoType[];
    secondaryAllowed: readonly AmmoType[];
  };
}

export type TransactionKind = 'unlock' | 'upgrade';
export type RejectReason = 'not_found' | 'prerequisite' | 'already_owned' | 'max_level' | 'insufficient';

export interface CharacterData {
  id: string;
  displayName: string;
  nationality: Nationality;
  familiar: string;
  availability: 'mvp' | 'reserved';
  hpMax: number;
  mpMax: number;
  mpRegenPerSec: number;
  shieldStrength: number;
  shieldRadiusM: number;
  shieldHalfAngleDeg: number;
  gripLimitKg: number;
  strengthOffset: number;
  tags: string[];
  ability: {
    type: string;
    displayName: string;
    mpCost: number;
    durationSec: number;
    cooldownSec: number;
    params: Record<string, unknown>;
    /** Player-facing text; numbers come from the fields above. */
    guide?: { effect: string; timing: string };
  };
  defaultLoadout: Loadout;
  /** The default loadout is issued to this character without a global unlock. */
  issuedDefaultLoadout?: boolean;
  /** Joins once this mission is cleared; absent or null means from the start. */
  requiresMissionId?: string | null;
  /** Multiplies shield upkeep and block cost; absent means 1. */
  shieldMpMul?: number;
  /** A raised shield also blocks for escorted ships this close; absent means none. */
  shieldCoverM?: number;
  unit?: '501' | '502' | '508';
  drawbackSummary?: string;
  visualId: string;
}

export interface JetEngineData {
  heatPerSec: number;
  superAccelHeatPerSec: number;
  coolPerSec: number;
  overheatThreshold: number;
  faultChancePerSec: number;
  faultDurationSec: number;
  faultSpeedMul: number;
  superAccelBonusMul: number;
  /** Seconds from idle to full thrust; absent means instant. */
  spoolSec?: number;
  /** Each flame-out lowers the overheat threshold by this much for the rest of the sortie. */
  wearPerFault?: number;
}

export interface PilotBonus {
  characterIds: string[];
  note: string;
  speedMul: number;
  accelMul: number;
  turnMul: number;
  reqMul: number;
  /** Optional: magic spent boosting, magic regeneration, and engine heat and fault chance. */
  boostCostMul?: number;
  mpRegenMul?: number;
  faultMul?: number;
  /** Optional: lock range, and the search range of a unit that carries a radar. */
  searchMul?: number;
}

export type StrikerCategory =
  | 'carrier'
  | 'seaplane_fighter'
  | 'land_single'
  | 'land_twin'
  | 'night'
  | 'jet'
  | 'rocket'
  | 'recon_land'
  | 'recon_carrier'
  | 'recon_sea'
  | 'flying_boat'
  | 'liaison';

/** Passive search radar of a reconnaissance or night unit. */
export interface RadarData {
  lockRangeMul: number;
  senseRangeM: number;
  senseCount: number;
}

export interface StrikerData {
  id: string;
  displayName: string;
  nationality: Nationality;
  category: StrikerCategory;
  /** Year of first service. */
  year: number;
  tier: number;
  massKg: number;
  thrustN: number;
  refPayloadKg: number;
  maxSpeedMps: number;
  turnRateDegPerSec: number;
  boostSpeedMul: number;
  boostMpPerSec: number;
  reqMpMax: number;
  reqMpRegenPerSec: number;
  prerequisiteStrikerIds: string[];
  requiresMissionId: string | null;
  unlockCost: Cost;
  visualId: string;
  requiredCharacterTag?: string | null;
  jetEngine?: JetEngineData;
  radar?: RadarData;
  /** Gives any pilot the same-nation bonus. */
  universalAffinity?: boolean;
  /** Folds this unit under a base unit of the same nation; the base itself has no variantOf. */
  variantOf?: string;
  /** Badge. Absent means an ordinary unit. */
  variantClass?: 'refit' | 'unit' | 'ace' | 'paper';
  /** Pilots who get more out of this unit. Ids live in data only. */
  pilotBonus?: PilotBonus[];
  /** Turning suffers below this share of top speed. */
  lowSpeed?: { ratio: number; turnMul: number };
  /** Lent by a mission only: never researched, bought, refitted or saved. */
  loanOnly?: boolean;
}

export interface RangedData {
  /** Area damage around the hit point; absent or 0 means a plain round. */
  blastRadiusM?: number;
  damage: number;
  ap: number;
  coreMul: number;
  fireRateRpm: number;
  fireMode: 'auto' | 'semi';
  magSize: number;
  reserveMags: number;
  reloadSec: number;
  heatPerShot: number;
  coolPerSec: number;
  dispersionDeg: number;
  recoilDeg: number;
  muzzleVelocityMps: number;
  effectiveRangeM: number;
  maxRangeM: number;
  magicMpPerShot: number;
  supplyCostPerMag: number;
  ammoTypes: AmmoType[];
}

export interface MeleeData {
  damage: number;
  ap: number;
  coreMul: number;
  swingSec: number;
  rangeM: number;
  arcDeg: number;
  lungeM: number;
  mpPerSwing: number;
  clearsBolts: boolean;
  clearRadiusM: number;
  beamCutSec: number;
}

/** A limited-use strike of a melee weapon, opened by clearing a mission. */
export interface UltimateData {
  displayName: string;
  requiresMissionId: string;
  usesPerSortie: number;
  chargeSec: number;
  damage: number;
  ap: number;
  coreMul: number;
  rangeM: number;
  arcDeg: number;
}

export interface WeaponData {
  ultimate?: UltimateData;
  id: string;
  /** Row of the research tree; display only. */
  tier?: number;
  displayName: string;
  kind: WeaponKind;
  slots: Slot[];
  dualWieldable: boolean;
  requiredCharacterTag: string | null;
  tags: string[];
  massKg: number;
  ranged: RangedData | null;
  melee: MeleeData | null;
  unlockCost: Cost;
  visualId: string;
  sfxId: string;
}

export interface AmmoData {
  id: AmmoType;
  displayName: string;
  apMul: number;
  armorMul: number;
  coreMul: number;
  heatMul: number;
  costMul: number;
  usesMagicMp: boolean;
}

export interface UpgradeData {
  id: string;
  displayName: string;
  target: 'striker' | 'weapon';
  appliesToKinds: WeaponKind[];
  maxLevel: number;
  effects: { stat: string; op: 'mul' | 'add'; valueByLevel: number[] }[];
  unlockAmmoByLevel: AmmoType[];
  costByLevel: Cost[];
}

export interface AssetData {
  id: string;
  kind: string;
  placeholder: { primitive: string; color: string | null; sizeM: [number, number, number] | null };
  source: AssetSource | null;
}

/** Per-character fitting overrides for VRM models wearing procedural Striker Units. */
export interface VrmFitConfig {
  /** Normalized standing height in meters (default 1.55). */
  heightM?: number;
  /** Multiplier applied on top of the auto-fitted Striker Unit scale (default 1.0). */
  strikerScale?: number;
  /** Radial clearance multiplier over measured calf radius (default 1.12). */
  strikerClearance?: number;
  /** Vertical offset along the lower leg bone axis, in meters. */
  strikerOffsetY?: number;
  /** Fore/aft offset relative to the lower leg bone axis, in meters (+Z dorsal / back, -Z front). */
  strikerOffsetZ?: number;
  /** Extra minimum outward leg spread angle (degrees) to avoid left/right striker overlap. */
  legSpreadDeg?: number;
  /** Hide foot/shoe sub-meshes when bulky boots clip through the striker cowling. */
  hideFeet?: boolean;
}

export interface AssetSource {
  /** Relative to public/assets/. */
  url: string;
  format: 'glb' | 'vrm' | 'png' | 'webp' | 'ktx2' | 'ogg' | 'mp3';
  scale: number;
  rotationDeg: [number, number, number];
  anchors: Record<string, [number, number, number]>;
  vrmFit?: VrmFitConfig;
}

/** data/tuning.json (02 appendix A). Only the groups' key names are fixed by the schema. */
export interface Tuning {
  schemaVersion: number;
  sim: Record<'fixedHz' | 'maxSubsteps', number>;
  flight: Record<
    | 'pilotMassKg' | 'gravityMps2' | 'speedExp' | 'speedFactorMin' | 'speedFactorMax' | 'turnExp'
    | 'turnFactorMin' | 'turnFactorMax' | 'accelCoef' | 'twrMinSortie' | 'twrCaution' | 'twrAgile'
    | 'strafeMul' | 'backMul' | 'climbBase' | 'climbPerTwr' | 'climbMin' | 'climbMax' | 'coastDecelMul'
    | 'brakeDecelMul' | 'cornerSpeedRatio' | 'highSpeedTurnLoss' | 'boostAccelMul' | 'boostTurnMul'
    | 'boostMinMp' | 'evadeSpeedMul' | 'evadeDurationSec' | 'evadeIframeSec' | 'evadeCooldownSec'
    | 'evadeMpCost' | 'evadeExitSpeedRatio' | 'stallGravityMul' | 'stallDragPerSec' | 'stallTurnMul'
    | 'displayKmhPerMps' | 'aimConvergeDeg',
    number
  >;
  affinity: Record<'turnMul' | 'accelMul' | 'reqMul', number>;
  magic: Record<
    | 'senseMaxContacts' | 'loadWarn' | 'loadOver' | 'loadMax' | 'trainPerMission' | 'trainMin' | 'overMpLinear' | 'overMpQuad' | 'overMpMax'
    | 'overShieldSlope' | 'overShieldMin' | 'overRegenSlope' | 'overRegenMin' | 'shieldBlockMpPerDamage'
    | 'regenDelaySec' | 'shieldUpkeepMpPerSec' | 'shieldMinMp' | 'shieldDeploySec' | 'shieldRedeployLockSec'
    | 'exhaustRegenRatioPerSec' | 'exhaustRecoverRatio',
    number
  >;
  combat: Record<
    | 'recoilRefMassKg' | 'recoilTauSec' | 'recoilMaxDeg' | 'dualRecoilMul' | 'dualSpreadMul'
    | 'dualTurnMul' | 'strengthRecoilCut' | 'strengthHandlingCut' | 'gripPenaltySlope' | 'gripPenaltyMax'
    | 'heatMax' | 'heatResumeLevel' | 'heatSpreadGain' | 'falloffMinMul' | 'adsSpreadMul' | 'adsTurnMul'
    | 'adsSpeedMul' | 'recoilPitchShare' | 'penStart' | 'penSlope' | 'penFloor' | 'penMax' | 'overpenStart'
    | 'overpenRange' | 'overpenMax' | 'crackedRatio' | 'meleeLungeSpeedMps' | 'refArmorValue',
    number
  > & {
    /** Spare magazines never run out and ammunition costs nothing. */
    infiniteReserve?: boolean;
  };
  camera: Record<
    | 'distanceM' | 'heightM' | 'fovDeg' | 'boostFovDeg' | 'mouseDegPerPx' | 'stickDegPerSec'
    | 'stickDeadzone' | 'stickAimSlowdown' | 'lockRangeM' | 'lockConeDeg',
    number
  >;
  touch: Record<
    'stickRadiusPx' | 'stickDeadzone' | 'lookDegPerPx' | 'aimSlowdown' | 'aimAssistRadiusMul' | 'maxPixelRatio',
    number
  >;
  ai: Record<
    | 'attackTokenCount' | 'engageRangeMul' | 'disengageRangeMul' | 'breakAwayM' | 'repositionSec' | 'separationM' | 'convoyTargetRatio',
    number
  >;
  economy: Record<
    'startSupplyPoints' | 'startCoreSalvage' | 'rankMulS' | 'rankMulA' | 'rankMulB' | 'rankMulC' | 'failKillRewardMul',
    number
  >;
  reward: Record<'perfectEvadeMp' | 'perfectEvadeCooldownCutSec', number>;
  /** Every `every` links of a chain pay MP; every `bigEvery` also HP and a shorter ability cooldown. */
  chainReward: Record<'every' | 'mp' | 'bigEvery' | 'hp' | 'cooldownCutSec', number>;
  pickup: Record<'hp' | 'mp' | 'lifeSec' | 'magnetM' | 'magnetMps' | 'collectM' | 'smallKillsPerDrop', number>;
  wingman: Record<
    'count' | 'damageMul' | 'rangeM' | 'burstRounds' | 'burstGapSec' | 'spreadDeg' | 'aimConeDeg' | 'catchUpMps' | 'turnRateDegPerSec',
    number
  >;
  score: Record<
    | 'chainWindowSec' | 'hitKeepSec' | 'lossCooldownSec' | 'chainMulStep' | 'chainMulCap' | 'platePoints'
    | 'killPointsPerThreat' | 'evadePoints' | 'timeS' | 'timeA' | 'timeB' | 'timeC' | 'chainMax' | 'survivalMax'
    | 'bonusMax' | 'gradeS' | 'gradeA' | 'gradeB',
    number
  >;
  difficulty: Record<Difficulty, Record<'hpMul' | 'damageMul' | 'telegraphMul' | 'attackTokens' | 'supplyMul', number>>;
  arena: Record<
    'softBoundaryRatio' | 'minAltitudeM' | 'maxAltitudeM' | 'seaImpactDamage' | 'seaRecoverAltitudeM',
    number
  >;
}

/** 02 §2.2 */
export interface DerivedStats {
  payloadKg: number;
  totalMassKg: number;
  handlingMassKg: number;
  thrustN: number;
  twr: number;
  massRatio: number;
  handlingRatio: number;
  maxSpeedMps: number;
  boostSpeedMps: number;
  accelMps2: number;
  turnRateDegPerSec: number;
  climbFactor: number;
  magicLoad: number;
  overload: number;
  mpCostMul: number;
  shieldDecayMul: number;
  mpRegenMul: number;
  mpRegenPerSec: number;
  /** Pilot bonus on this unit; absent means 1. */
  boostCostMul?: number;
  faultMul?: number;
  searchMul?: number;
  blockMpPerDamage: number;
  gripPenalty: number;
  recoilPerShotDeg: number;
  recoilPeakDeg: number;
  spreadDeg: number;
  loadState: LoadState;
}

/** Upgrade levels keyed by upgrade id. */
export type UpgradeLevels = Readonly<Record<string, number>>;

export interface ActorState {
  actorId: string;
  kind: 'witch' | 'enemy' | 'convoy';
  faction: 'ally' | 'neuroi';
  defId: string;
  position: Vec3;
  orientation: Quat;
  velocity: Vec3;
  hp: number;
  hpMax: number;
}

export interface HandState {
  rounds: number;
  heat: number;
  overheated: boolean;
  fireCooldown: number;
  /** Highest A.costMul fired from the magazine in this gun; 0 while untouched. */
  magCost: number;
}

export interface WeaponState {
  weaponId: string;
  ammoType: AmmoType;
  hands: HandState[];
  reserveMags: number;
  reloadTimer: number;
  swingTimer: number;
  /** Sum of A.costMul over magazines that were fired and have left a gun (04 §4.6). */
  spentMagCost: number;
  /** Physical rounds in the magazine; magic ammunition is infused into ball rounds. */
  loaded: 'ball' | 'api';
}

/** A melee dash in progress: combat writes the destination, flight moves there. */
export interface Lunge {
  targetId: string;
  point: Vec3;
  /** Seconds left before the swing happens where the actor is. */
  timeLeft: number;
}

/** Parameters of an assault dash, from `ability.params.dash`. */
export interface DashData {
  speedMps: number;
  maxDistanceM: number;
  /** Contact distance from the witch to a part of the enemy. */
  hitRadiusM: number;
  damage: number;
  ap: number;
  coreMul: number;
  /** How far past the contact point an opened core is still punched through. */
  pierceDepthM: number;
  /** Crosshair assist when nothing is locked. */
  coneDeg: number;
  guardHalfAngleDeg: number;
  /** Damage taken from inside the guard arc while dashing. */
  guardDamageMul: number;
  /** Enemy bolts this close are cleared while dashing; 0 for none. */
  boltClearRadiusM: number;
  /** Speed away from the target after the impact. */
  recoilMps: number;
}

/** An assault dash in progress: ability starts it, combat steers and hits, flight moves. */
export interface Dash {
  data: DashData;
  targetId: string | null;
  /** Steer toward the target each step; false dashes straight along the crosshair. */
  homing: boolean;
  direction: Vec3;
  traveledM: number;
  /** Distance to move this step. */
  stepM: number;
}

export interface WitchState extends ActorState {
  flightState: FlightState;
  flightTimer: number;
  evadeCooldown: number;
  mp: number;
  regenDelay: number;
  exhausted: boolean;
  shieldState: 'DOWN' | 'DEPLOYING' | 'UP';
  shieldTimer: number;
  shieldLock: number;
  abilityActiveTimer: number;
  abilityCooldown: number;
  /** Seconds earned while the effect runs, taken off the cooldown that starts when it ends. */
  abilityCooldownCutSec: number;
  /**
   * The passive radar, or a detection or foresight magic while it runs (`searching`);
   * the HUD draws these contacts.
   */
  sense?: { rangeM: number; count: number; leadSec: number; searching?: true } | null;
  /** The striker's passive radar; `sense` returns to it when a magic ends. */
  baseSense?: { rangeM: number; count: number; leadSec: number } | null;
  recoilPitchDeg: number;
  recoilYawDeg: number;
  /** Locked enemy, or null. */
  lockTargetId: string | null;
  /** Seconds left of reduced thrust, and its multiplier. */
  chillSec: number;
  chillMul: number;
  lunge: Lunge | null;
  dash?: Dash | null;
  /** A perfect evade was already rewarded during the current EVADE. */
  evadeRewarded: boolean;
  /** Null without an open ultimate; chargeSec > 0 while it is being drawn. */
  ultimate?: { usesLeft: number; chargeSec: number; cooldownSec: number } | null;
  sniperMode: boolean;
  jetHeat: number;
  jetFaultSec: number;
  /** 0-1 thrust build-up; only written for engines with spoolSec. */
  jetSpool?: number;
  /** Overheat threshold lost to flame-outs; only written for engines with wearPerFault. */
  jetWear?: number;
  aimAssistActive: boolean;
  weapons: { main: WeaponState; secondary: WeaponState | null };
  derived: DerivedStats;
}

export interface PlateData {
  /** Outside every path to the core (wings, fins): breaking or keeping it never changes exposure. */
  offPath?: boolean;
  id: string;
  sector: string;
  layer: number;
  shape: 'box' | 'sphere';
  offsetM: [number, number, number];
  sizeM: [number, number, number];
  armorValue: number;
  hp: number;
}

export interface CoreData {
  offsetM: [number, number, number];
  diameterM: number;
  hp: number;
  regenDelaySec: number;
  regenPerSec: number;
  regenCapRatio: number;
  detection: 'exposure' | 'sense';
}

export interface EnemyData {
  id: string;
  displayName: string;
  sizeClass: 'small' | 'medium' | 'large' | 'fortress';
  threat: number;
  behavior: 'swarm' | 'strafe_pass' | 'bomber_run' | 'bomb_run' | 'fortress' | 'dive' | 'static' | 'evasive';
  speedMps: number;
  accelMps2: number;
  turnRateDegPerSec: number;
  preferredRangeM: number;
  plates: PlateData[];
  plateRegenDelaySec: number;
  plateRegenSec: number;
  core: CoreData | null;
  /** 04 §4.0 */
  traits: {
    split: { childEnemyId: string; count: number; triggerCoreHpBelow: number } | null;
    trueCore: CoreData | null;
    disguise: { kind: string; revealRangeM: number } | null;
    cloudShield: { hp: number; armorValue: number; regenDelaySec: number } | null;
  };
  attacks: { attackId: string; emitterOffsetM: [number, number, number]; weight: number; enableWhenCoreHpBelow: number }[];
  rewards: { supplyPoints: number; coreSalvage: number };
  visualId: string;
  /** Boss stages, entered in order and never left (09 A6). */
  phases?: PhaseData[];
  /** Special behaviour of the later types (11 §1); absent for the plain ones. */
  tactics?: EnemyTactics;
  /** One line of advice, shown when the type makes its debut. */
  hint?: string;
}

/** Every block is optional and independent; a type normally has one. */
export interface EnemyTactics {
  /** Each of these plates still whole at death releases one child. */
  pods?: { childEnemyId: string; plateIds: string[] };
  /** Lowers the damage its nearest companions take. A marked enemy is not covered. */
  guard?: { rangeM: number; count: number; damageMul: number };
  /** Drops children behind it at a steady beat; they die with it. */
  layer?: { enemyId: string; intervalSec: number; maxAlive: number };
  /** Opens its hatches and launches children; they die with it. Breaking every hatch stops it. */
  launcher?: { enemyId: string; count: number; intervalSec: number; windupSec: number; maxAlive: number; hatchPlateIds: string[] };
  /** Goes off a moment after the player comes close; shot down, it hurts other enemies instead. */
  fuse?: { triggerM: number; armSec: number; fuseSec: number; blastRadiusM: number; damage: number; enemyDamage: number; lifeSec: number };
  /** Fades from sight unless it attacks, is hit, is marked, is searched for or is approached. */
  cloak?: { visibleSec: number; nearM: number };
  /** Crumbles by itself after this long. */
  fade?: { sec: number };
  /** Hangs still after a ram and takes this much more damage meanwhile. */
  recover?: { sec: number; damageMul: number };
  /** Leads the others: shot down, the small ones around it fall with it and the rest hold their fire. */
  command?: { rangeM: number; stunSec: number };
  /** Its core wanders between these sections; a marked core stays where it is. Only its own section covers it. */
  shift?: { plateIds: string[]; intervalSec: number; warnSec: number };
  /** Raises mirrors for a while: it takes little damage and answers the player's fire: one bolt per `heatPerBolt`, at most the count of the attack. */
  mirror?: { intervalSec: number; warnSec: number; holdSec: number; damageMul: number; heatPerBolt: number; attackId: string };
  /** Knits the shell of a damaged companion, never its core, a few times. Enough damage during the warning stops it. */
  mend?: { rangeM: number; intervalSec: number; warnSec: number; shellShare: number; uses: number; stopDamage: number };
}

export interface PhaseData {
  id: string;
  label: string;
  coreStage: 0 | 1;
  coreHpBelow: number;
  staggerSec: number;
  restoreShell: boolean;
  /** Seconds the hull stays sealed while the escorts of the stage hold the player off. */
  sealSec?: number;
  attackCooldownMul: number;
  turnRateMul: number;
  plateRegenDelayMul: number;
  summon: { enemyId: string; count: number; formation: Formation; spacingM: number } | null;
}

export type AttackPattern =
  | 'single_track'
  | 'fan_sweep'
  | 'grid_cross'
  | 'burst'
  | 'radial'
  | 'rocket_salvo'
  | 'freeze_cone'
  | 'ring_spokes'
  | 'ram'
  | 'barrage';
export type AttackPhase = 'TELEGRAPH' | 'CHARGE' | 'ACTIVE';

export interface EnemyAttackData {
  id: string;
  kind: 'beam' | 'bolt';
  pattern: AttackPattern;
  telegraphSec: number;
  chargeSec: number;
  activeSec: number;
  cooldownSec: number;
  count: number;
  intervalSec: number;
  spreadDeg: number;
  trackDegPerSec: number;
  sweepDegPerSec: number;
  damage: number;
  widthM: number;
  speedMps: number;
  rangeM: number;
  visualId: string;
  sfxId: string;
  /** rocket_salvo only. */
  homingDegPerSec?: number;
  /** freeze_cone only: thrust multiplier and how long it lasts. */
  thrustMul?: number;
  slowSec?: number;
  /** barrage only: seconds between the mark and the blast, and the radius of the blast. */
  fuseSec?: number;
  blastRadiusM?: number;
  /** barrage only: how far the later shells scatter around the target. */
  scatterM?: number;
}

/** A marked spot that is about to go off. */
export interface Blast {
  active: boolean;
  order: number;
  ownerId: string;
  position: Vec3;
  radiusM: number;
  /** Seconds left and at the start. */
  timer: number;
  totalSec: number;
  damage: number;
}

export type PickupKind = 'hp' | 'mp';

/** What a downed enemy leaves behind; it drifts and flies to a flyer who comes close. */
export interface Pickup {
  active: boolean;
  order: number;
  kind: PickupKind;
  position: Vec3;
  lifeSec: number;
}

/** A companion who keeps formation and fires; she is never a target [設計假設]. */
export interface Wingman {
  actorId: string;
  characterId: string;
  position: Vec3;
  previous: Vec3;
  orientation: Quat;
  velocity: Vec3;
  targetId: string | null;
  /** Until the next choice of target, the next round, and the next burst. */
  thinkSec: number;
  shotSec: number;
  roundsLeft: number;
}

export type PlateStateName = 'INTACT' | 'CRACKED' | 'BROKEN' | 'REGENERATING';
export type CoreStateName = 'HIDDEN' | 'EXPOSED' | 'DESTROYED';
export type EnemyAiState = 'APPROACH' | 'ENGAGE' | 'REPOSITION';

export interface PlateState {
  plateId: string;
  state: PlateStateName;
  hp: number;
  timer: number;
  /** Its first break has already counted toward the chain. */
  scored?: boolean;
}

export interface AttackState {
  instanceId: number;
  attackId: string;
  phase: AttackPhase;
  timer: number;
  /** Attack axis; tracks the target during TELEGRAPH. */
  axis: Vec3;
  emitterOffsetM: Vec3;
  /** The player, or a convoy ship (04 §4.3). */
  targetId: string;
  /** Pattern frame fixed at CHARGE, roll/sweep angle and direction. */
  up: Vec3;
  angleDeg: number;
  spinSign: number;
  shotsFired: number;
  /** Seconds the listed beams stay cut at the player's position. */
  cutSec: number;
  cutBeams: number[];
  /** World beam segments of this step, for drawing and hit tests. */
  beams: { origin: Vec3; direction: Vec3; lengthM: number }[];
}

export interface EnemyState extends ActorState {
  aiState: EnemyAiState;
  aiTimer: number;
  /** Seconds since spawn; no attack in the first 2 s. */
  age: number;
  /** Behaviour memory: orbit angle and axis. */
  ringAngle: number;
  ringAxis: Vec3;
  spawnY: number;
  plates: PlateState[];
  core: {
    state: CoreStateName;
    hp: number;
    lowestHp: number;
    sinceHitSec: number;
    /** Simulation time the mark lasts until, its damage multiplier and whether it shows a hidden core. */
    markedUntil: number;
    markMul: number;
    markReveals: boolean;
  } | null;
  attack: AttackState | null;
  attackCooldowns: Record<string, number>;
  /** The enemy this one split off from, for wave bookkeeping. */
  parentId: string | null;
  /** 0, or 1 once the true core has taken over. */
  coreStage: 0 | 1;
  /** Index of the boss stage entered, -1 before the first. */
  phaseIndex: number;
  /** Seconds the hull still shrugs off most damage; only written by stages with `sealSec`. */
  sealSec?: number;
  /** Called in by a boss stage: no reward and no part in wave counting. */
  summoned: boolean;
  /** Already split once. */
  split: boolean;
  /** Still posing as something else (traits.disguise). */
  disguised: boolean;
  /** Cloud shield HP and seconds since it was last hit; null without one. */
  cloud: { hp: number; sinceHitSec: number } | null;
  /** Delay before any attack may start again. */
  attackLock: number;
  /** Seconds spent ready and waiting for an attack token. */
  waitSec: number;
  /** The guard covering this enemy at the moment. */
  guardedBy: string | null;
  /** Falls together with its parent. */
  tethered: boolean;
  /** A side target: never holds up a wave or a victory. */
  optional: boolean;
  /** Left the area instead of being shot down. */
  withdrawn: boolean;
  /** Seconds a cloaking type stays visible; 0 while hidden, null for every other type. */
  cloakSec: number | null;
  /** Beat of the layer and launcher tactics, and what is left of a launch warning. */
  tacticSec: number;
  windupSec: number;
  /** Seconds until a proximity fuse goes off, -1 while it is quiet. */
  fuseSec: number;
  /** Seconds left of hanging still after a ram, a spent mirror or a broken thread. */
  recoverSec: number;
  /** `shift` only: the plate that holds the core, and where it goes next while the warning runs. */
  coreSlot?: number;
  coreNext?: number;
  /** `mirror` only: seconds the mirrors stay up, and the bolts already sent back. */
  mirrorSec?: number;
  mirrorShots?: number;
  /** The mirrors throw the next bolt once `mirrorSec` has run down to this. */
  mirrorNextSec?: number;
  /** `mirror` and `mend`: damage taken since the mirrors rose or the warning began. */
  stress?: number;
  /** `mend` only: who is being mended, and how often it has tried. */
  mendTargetId?: string | null;
  mendUses?: number;
  alive: boolean;
}

export interface EnemyBolt {
  active: boolean;
  order: number;
  ownerId: string;
  position: Vec3;
  velocity: Vec3;
  traveledM: number;
  rangeM: number;
  damage: number;
  radiusM: number;
  /** > 0 while dissipating after its owner died: harmless. */
  fadeSec: number;
  /** deg/s of homing toward targetId; 0 for plain bolts. */
  homingDegPerSec: number;
  targetId: string;
}

export interface InputSnapshot {
  /** Camera-local, same axes as the world (x right, y up, -z forward). */
  move: Vec3;
  /** Degrees this step; x > 0 turns right, y > 0 looks up. */
  lookDelta: { x: number; y: number };
  boost: boolean;
  brake: boolean;
  evadePressed: boolean;
  firePrimary: boolean;
  fireSecondary: boolean;
  aim: boolean;
  shield: boolean;
  abilityPressed: boolean;
  ultimatePressed: boolean;
  reloadPressed: boolean;
  lockPressed: boolean;
  ammoSelect: AmmoType | null;
  /** Previous / next ammunition of the main weapon. */
  ammoCycle: -1 | 0 | 1;
  pausePressed: boolean;
}

export const emptyInput = (): InputSnapshot => ({
  move: { x: 0, y: 0, z: 0 },
  lookDelta: { x: 0, y: 0 },
  boost: false,
  brake: false,
  evadePressed: false,
  firePrimary: false,
  fireSecondary: false,
  aim: false,
  shield: false,
  abilityPressed: false,
  ultimatePressed: false,
  reloadPressed: false,
  lockPressed: false,
  ammoSelect: null,
  ammoCycle: 0,
  pausePressed: false,
});

export type Rank = 'S' | 'A' | 'B' | 'C';
export type ObjectiveType = 'destroy_all' | 'protect_convoy' | 'destroy_core' | 'survive' | 'recon' | 'hunt' | 'endless' | 'race';
export type Environment = 'channel_day' | 'channel_overcast' | 'sea_dusk' | 'storm_front' | 'night_clear';
export type Formation = 'single' | 'line' | 'vee' | 'sphere';

export interface RaceCheckpoint {
  centerM: [number, number, number];
  radiusM: number;
}

export interface RaceRivalData {
  characterId: string;
  strikerId: string;
  spawnOffsetM?: [number, number, number];
  cruiseSpeedMps: number;
  boostSpeedMps: number;
  burstSec: number;
  faultSec: number;
  faultSpeedMps: number;
  gateRadiusM: number;
}

export interface RivalState {
  characterId: string;
  strikerId: string;
  position: Vec3;
  previous: Vec3;
  orientation: Quat;
  velocity: Vec3;
  checkpointIndex: number;
  phase: 'burst' | 'fault';
  phaseTimer: number;
  finished: boolean;
}

/** data/missions.json (04 §4.5). */
export interface MissionData {
  id: string;
  displayName: string;
  /** Heading the mission list groups by. */
  chapter: string;
  briefing: string;
  order: number;
  prerequisiteMissionId: string | null;
  environment: Environment;
  arenaRadiusM: number;
  playerSpawnM: [number, number, number];
  /** Absent: the sortie never fails on time. */
  timeLimitSec?: number;
  enemyHpMul: number;
  enemyDamageMul: number;
  enemySpeedMul?: number;
  enemyFireRateMul?: number;
  enemyBoltSpeedMul?: number;
  objective: {
    type: ObjectiveType;
    targetEnemyId: string | null;
    /** survive only. */
    surviveSec?: number;
    /** recon only: flown to in order, each held for reconDwellSec. */
    reconPoints?: { centerM: [number, number, number]; radiusM: number }[];
    reconDwellSec?: number;
    /** hunt only: how many targetEnemyId to shoot down. */
    targetCount?: number;
    /** race only: ordered aerial gates and the rival racer. */
    checkpoints?: RaceCheckpoint[];
    rival?: RaceRivalData;
  };
  convoy: {
    count: number;
    hpEach: number;
    minSurvivors: number;
    centerM: [number, number, number];
    spacingM: number;
    speedMps: number;
    visualId: string;
  } | null;
  resupplyZone: { centerM: [number, number, number]; radiusM: number; dwellSec: number; uses: number };
  miasmaZones: { centerM: [number, number, number]; radiusM: number; damagePerSec: number }[];
  waves: {
    id: string;
    trigger: 'mission_start' | 'previous_wave_cleared' | 'elapsed';
    remainingAtMost?: number;
    callout?: string;
    delaySec: number;
    spawns: {
      enemyId: string;
      count: number;
      formation: Formation;
      centerM: [number, number, number];
      spacingM: number;
    }[];
  }[];
  clearReward: Cost;
  rankTimeSec: { s: number; a: number; b: number };
  bgmId: string;
  chainPar?: number;
  /** An optional target that shows up once and leaves again. */
  bounty?: { enemyId: string; afterWave: number; centerM: [number, number, number]; windowSec: number; reward: Cost };
  /** Turns in the middle of the sortie, each after one wave (11 §2). */
  events?: MissionEvent[];
  bonusObjectives?: BonusObjective[];
  tutorial?: TutorialStep[];
  /** A character side story: outside the campaign chain, its chapters and the joins; listed apart. */
  sideStory?: boolean;
  restrictions?: SortieRestrictions;
}

/** Who and what may fly a mission; an absent field does not restrict. */
export interface SortieRestrictions {
  /** Who may lead. */
  leaderIds?: string[];
  /** Absent: the usual companions. */
  wingmen?: {
    /** 0 is a solo sortie. */
    max: number;
    /** Always fly (the leader excepted), joined or not, whatever the companion setting. */
    fixedIds?: string[];
    /** Joined characters that may fill the rest; absent means the usual choice, [] only the fixed ones. */
    poolIds?: string[];
  };
  /** Only these owned units. */
  strikerIds?: string[];
  /** Always flown, needs no unlock and is never written to the save. */
  loanStrikerId?: string;
}

export type MissionEvent = {
  id: string;
  /** Index of the wave it follows, and the wait after that wave appears. */
  afterWave: number;
  delaySec: number;
  callout: string;
} & (
  | /** Friendly guns shell the largest enemy in the air. */
    { kind: 'support_strike'; shots: number; intervalSec: number; radiusM: number; damage: number; ap: number }
  | /** A few pickups ahead of the flyer. */
    { kind: 'supply_drop'; count: number }
  | /** An optional target: shot down in time, every enemy stops firing and its shell loses this share. */
    { kind: 'relay'; enemyId: string; centerM: [number, number, number]; windowSec: number; jamSec: number; shellCut: number }
);

export interface MissionEventState {
  state: 'waiting' | 'active' | 'done' | 'won' | 'missed';
  timer: number;
  shotsLeft: number;
  actorId: string | null;
}

export interface BonusObjective {
  type: 'time_under' | 'hp_above' | 'chain_at_least' | 'convoy_intact' | 'perfect_evades';
  value: number;
}

export interface TutorialStep {
  id: string;
  text: string;
  touchText: string;
  padText: string;
  trigger: 'start' | 'previous_done' | 'core_enemy' | 'core_exposed' | 'low_ammo';
  completeOn: 'moved' | 'fired_hit' | 'locked' | 'evaded' | 'shield_blocked' | 'plate_broken' | 'core_hit' | 'resupplied';
  timeoutSec: number;
}

export interface Performance {
  time: number;
  chain: number;
  survival: number;
  bonus: number;
  total: number;
  points: number;
  maxChain: number;
  bonusResults: boolean[];
}

export interface ConvoyShip extends ActorState {
  alive: boolean;
}

export type MissionEndReason = 'cleared' | 'defeated' | 'time_limit' | 'convoy_lost' | 'rival_won';

export interface MissionResult {
  missionId: string;
  success: boolean;
  reason: MissionEndReason;
  timeSec: number;
  rank: Rank | null;
  /** Sum of the rewards of destroyed enemies, before any multiplier. */
  killRewards: Cost;
  /** supply_gain and salvage_gain of 04 §4.6. */
  gain: Cost;
  ammoCost: number;
  convoySurvivors: number | null;
  performance?: Performance;
  difficulty?: Difficulty;
  endlessWave?: number;
  endlessScore?: number;
}

export interface MissionState {
  missionId: string;
  timeSec: number;
  /** Index of the next wave to spawn. */
  nextWave: number;
  /** Seconds since the previous wave was cleared, or -1. */
  clearedSec: number;
  /** Actors of the latest spawned wave. */
  waveActorIds: string[];
  killRewards: Cost;
  /** Player dwell in the resupply zone and uses left. */
  dwellSec: number;
  usesLeft: number;
  /** recon: points already scanned, and the stay at the current one. */
  reconIndex: number;
  reconSec: number;
  /** hunt: targets shot down. */
  huntKills: number;
  /** race: player checkpoints passed, and rival state. */
  raceIndex?: number;
  rival?: RivalState | null;
  /** Only in missions with an optional target. */
  bounty?: { state: 'waiting' | 'active' | 'won' | 'missed'; actorId: string | null; timeLeft: number };
  /** In the order of the mission's events; only in missions that have some. */
  events?: MissionEventState[];
  result: MissionResult | null;
}

/** data/visuals.json: looks only. The simulation never reads it. */
export interface EnvironmentLook {
  zenith: string;
  horizon: string;
  seaDeep: string;
  seaShallow: string;
  sun: string;
  sunPower: number;
  fill: number;
  fogNear: number;
  fogFar: number;
  cloudLit: string;
  cloudShade: string;
  stars: number;
  rim: number;
}

export interface CharacterLook {
  assetId: string;
  heightScale: number;
  shoulderM: number;
  hairStyle: string;
  hairColor: string;
  eyeColor: string;
  headDetail: string;
  earType: string;
  tailType: string;
  familiarColor: string;
  uniformStyle: string;
  main: string;
  sub: string;
  accent: string;
  idle: string;
  leanDeg: number;
}

/** Outline of a family that category, nation and layout cannot tell; each field overrides the default. */
export interface StrikerForm {
  wing?: 'plain' | 'gull' | 'biplane' | 'parasol' | 'disc' | 'swept' | 'flying';
  tail?: 'single' | 'twin' | 'booms' | 'none';
  scoop?: 'none' | 'belly' | 'chin';
  canard?: boolean;
  jets?: 'nose' | 'wing' | 'back';
  pushPull?: boolean;
}

export interface StrikerLook {
  assetId: string;
  tier: number;
  hull: string;
  trim: string;
  nose: string;
  girth: number;
  lengthScale: number;
  finScale: number;
  extra: string;
  pushVanes: boolean;
  /** Fittings: hook, floats, second engines, radar, camera. Mirrors the unit's own category. */
  role: StrikerCategory;
  /** Wing plan. */
  nation: Nationality;
  /** Identification paint of unit, ace and drawing-board machines. */
  mark?: 'unit' | 'ace' | 'paper';
  isJet?: boolean;
  form?: StrikerForm;
}

export interface WeaponLook {
  assetId: string;
  shape: string;
  lengthM: number;
  body: string;
  metal: string;
  grip: string;
  accent: string;
}

export type OrnamentKind = 'spikes' | 'hexring' | 'racks' | 'lance' | 'halo' | 'veil' | 'tubes' | 'barrel' | 'studs' | 'banner'
  | 'ribs' | 'prism' | 'loom'
  | 'pylons' | 'flukes' | 'blades' | 'mast' | 'bays' | 'pods' | 'seraph' | 'orbit' | 'corona';

export interface EnemyLook {
  /** Red hexagonal panels on the hull, for the giant types. */
  redPanels?: boolean;
  /** Glow mask of the hull; the facet seams by default. */
  pattern?: 'facet' | 'hex';
  /** Thin parts outside the collision boxes that give a type its outline. */
  ornament?: OrnamentKind;
  /** More such parts that turn slowly about the long axis of the body. */
  rotors?: { ornament: OrnamentKind; degPerSec: number }[];
  assetId: string;
  noseX: number;
  tailX: number;
  noseY: number;
  tailY: number;
  chamfer: number;
  /** Where the widest section sits, -0.5 (nose) to 0.5 (tail). */
  waist: number;
  detail: string;
  hull: string;
  bevel: string;
  seam: string;
  glow: string;
}

export interface ShipLook {
  assetId: string;
  deck: string;
  hull: string;
  waterline: string;
}

export interface QualityLook {
  maxPixelRatio: number;
  clouds: number;
  shards: number;
  speedLines: number;
  degradeMs: number;
  seaDetail: boolean;
}

export type Landmark = 'none' | 'peaks' | 'ruins' | 'volcano' | 'islands';

/** What lies under and around a group of missions. Looks only: the ground stays at Y = 0. */
export interface TheaterLook {
  id: string;
  missions: string[];
  /** 0 is open sea, 1 is land everywhere. */
  landCover: number;
  lowland: string;
  upland: string;
  /** Strength of the field pattern. */
  patchwork: number;
  landmark: Landmark;
  landmarkColor: string;
  /** Missions of the group with a nest cloud on the horizon. */
  nest: string[];
}

export interface VisualData {
  schemaVersion: number;
  theaters: TheaterLook[];
  environments: Record<Environment, EnvironmentLook>;
  characters: CharacterLook[];
  strikers: StrikerLook[];
  weapons: WeaponLook[];
  enemies: EnemyLook[];
  ships: ShipLook[];
  quality: Record<Settings['quality'] | 'touch', QualityLook>;
}
