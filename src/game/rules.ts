export type GameState = 'intro' | 'title' | 'playing' | 'paused' | 'gameover';

export type FrequencyBand = '2.4GHz' | '5.8GHz' | '900MHz';

export type DroneTypeId = 'scout' | 'fpv' | 'jammer' | 'stealth';

export type HookStageId = 'operator' | 'tracking' | 'wreckage';

export interface BandSpec {
  id: FrequencyBand;
  keyHint: '1' | '2' | '3';
  shortLabel: string;
  freqGHz: string;
  roleLabel: string;
  color: string;
  hex: number;
}

export const BAND_ORDER: readonly FrequencyBand[] = ['2.4GHz', '5.8GHz', '900MHz'];

export const BAND_SPECS: Record<FrequencyBand, BandSpec> = {
  '2.4GHz': {
    id: '2.4GHz',
    keyHint: '1',
    shortLabel: '2.4 GHz',
    freqGHz: '2.440 GHz',
    roleLabel: 'C2 遙控鏈路',
    color: '#38bdf8',
    hex: 0x38bdf8,
  },
  '5.8GHz': {
    id: '5.8GHz',
    keyHint: '2',
    shortLabel: '5.8 GHz',
    freqGHz: '5.920 GHz',
    roleLabel: 'FPV 圖傳干擾',
    color: '#fbbf24',
    hex: 0xfbbf24,
  },
  '900MHz': {
    id: '900MHz',
    keyHint: '3',
    shortLabel: '900 MHz',
    freqGHz: '0.915 GHz',
    roleLabel: '長程抗干擾鏈',
    color: '#34d399',
    hex: 0x34d399,
  },
};

export interface DroneArchetype {
  id: DroneTypeId;
  label: string;
  hp: number;
  speed: number;
  baseScore: number;
  hitRadius: number;
  defaultBand: FrequencyBand;
  altitudeMin: number;
  altitudeMax: number;
  breachDamage: number;
  staticAuraRadius: number;
  hopIntervalSec: number;
}

export const DRONE_ARCHETYPES: Record<DroneTypeId, DroneArchetype> = {
  scout: {
    id: 'scout',
    label: 'RECON-QUAD',
    hp: 1.0,
    speed: 6.2,
    baseScore: 150,
    hitRadius: 2.3,
    defaultBand: '2.4GHz',
    altitudeMin: 11,
    altitudeMax: 22,
    breachDamage: 12,
    staticAuraRadius: 0,
    hopIntervalSec: 0,
  },
  fpv: {
    id: 'fpv',
    label: 'FPV-STRIKER',
    hp: 0.85,
    speed: 9.0,
    baseScore: 240,
    hitRadius: 2.0,
    defaultBand: '5.8GHz',
    altitudeMin: 9,
    altitudeMax: 20,
    breachDamage: 15,
    staticAuraRadius: 0,
    hopIntervalSec: 0,
  },
  jammer: {
    id: 'jammer',
    label: 'HEAVY-HEX EW',
    hp: 1.65,
    speed: 5.2,
    baseScore: 340,
    hitRadius: 2.8,
    defaultBand: '900MHz',
    altitudeMin: 13,
    altitudeMax: 24,
    breachDamage: 18,
    staticAuraRadius: 16,
    hopIntervalSec: 0,
  },
  stealth: {
    id: 'stealth',
    label: 'STEALTH-WING',
    hp: 1.25,
    speed: 8.2,
    baseScore: 420,
    hitRadius: 2.3,
    defaultBand: '5.8GHz',
    altitudeMin: 15,
    altitudeMax: 27,
    breachDamage: 18,
    staticAuraRadius: 0,
    hopIntervalSec: 4.5,
  },
};

export const HOOK_TOTAL_DURATION = 18.0;

export interface HookBeat {
  stage: HookStageId;
  stageNumber: 1 | 2 | 3;
  progress: number;
  stageProgress: number;
  subPhase: 'midair_breakup' | 'ground_wreckage' | 'acquire' | 'locked' | 'hero_orbit';
  done: boolean;
}

export function getHookBeat(elapsedSec: number): HookBeat {
  const t = Math.max(0, elapsedSec);
  if (t >= HOOK_TOTAL_DURATION) {
    return {
      stage: 'wreckage',
      stageNumber: 3,
      progress: 1,
      stageProgress: 1,
      subPhase: 'ground_wreckage',
      done: true,
    };
  }
  if (t < 5.0) {
    return {
      stage: 'operator',
      stageNumber: 1,
      progress: t / HOOK_TOTAL_DURATION,
      stageProgress: t / 5.0,
      subPhase: 'hero_orbit',
      done: false,
    };
  }
  if (t < 12.0) {
    const sp = (t - 5.0) / 7.0;
    return {
      stage: 'tracking',
      stageNumber: 2,
      progress: t / HOOK_TOTAL_DURATION,
      stageProgress: sp,
      subPhase: t < 7.2 ? 'acquire' : 'locked',
      done: false,
    };
  }
  const sp = (t - 12.0) / 6.0;
  return {
    stage: 'wreckage',
    stageNumber: 3,
    progress: t / HOOK_TOTAL_DURATION,
    stageProgress: sp,
    subPhase: t < 14.6 ? 'midair_breakup' : 'ground_wreckage',
    done: false,
  };
}

/** Deterministic PRNG matching 3DCodeVerse scene construction contract. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shared world terrain elevation in metres (flat clearing near operator at origin, rolling perimeter hills). */
export function groundHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const clearingBlend = Math.min(1, Math.max(0, (r - 11.5) / 26.0));
  const smoothBlend = clearingBlend * clearingBlend * (3 - 2 * clearingBlend);

  const gentleMicro =
    Math.sin(x * 0.14) * Math.cos(z * 0.11) * 0.16 +
    Math.sin((x + z) * 0.08) * 0.1;

  const macroHills =
    Math.sin(x * 0.028 + 0.7) * Math.cos(z * 0.024 - 0.4) * 5.2 +
    Math.sin(x * 0.062 - z * 0.048) * 2.1 +
    Math.max(0, (r - 78) * 0.095);

  return gentleMicro * (0.3 + 0.7 * smoothBlend) + macroHills * smoothBlend;
}

export interface WaveConfig {
  wave: number;
  spawnInterval: number;
  maxActive: number;
  speedMultiplier: number;
  unlockPool: DroneTypeId[];
  targetKillsForNextWave: number;
}

export function getWaveConfig(wave: number): WaveConfig {
  const w = Math.max(1, Math.floor(wave));
  const unlockPool: DroneTypeId[] = ['scout', 'fpv'];
  if (w >= 2) unlockPool.push('jammer');
  if (w >= 3) unlockPool.push('stealth');

  return {
    wave: w,
    spawnInterval: Math.max(1.75, 3.4 - (w - 1) * 0.25),
    maxActive: Math.min(7, 3 + Math.floor(w / 2)),
    speedMultiplier: 1 + (w - 1) * 0.08,
    unlockPool,
    targetKillsForNextWave: w * 4,
  };
}

export interface LockInput {
  angleRad: number;
  coneMaxRad: number;
  distanceM: number;
  activeBand: FrequencyBand;
  targetBand: FrequencyBand;
  hasNearbyJammerStatic: boolean;
}

export function computeLockRate(input: LockInput): {
  inCone: boolean;
  bandMatched: boolean;
  ratePerSec: number;
} {
  const bandMatched = input.activeBand === input.targetBand;
  if (input.angleRad > input.coneMaxRad) {
    return { inCone: false, bandMatched, ratePerSec: 0 };
  }

  const alignFactor = Math.max(0.45, 1 - (input.angleRad / input.coneMaxRad) * 0.55);
  const distFactor = Math.max(0.68, Math.min(1.28, 66 / Math.max(22, input.distanceM)));
  const bandMultiplier = bandMatched ? 1.75 : 0.88;
  const staticPenalty = input.hasNearbyJammerStatic ? 0.72 : 1.0;

  // Base full takedown ~0.85s unmatched, ~0.45s band-matched!
  const baseRate = 1.28;
  return {
    inCone: true,
    bandMatched,
    ratePerSec: baseRate * alignFactor * distFactor * bandMultiplier * staticPenalty,
  };
}

export interface HeatState {
  heat: number;
  overheated: boolean;
}

export function stepHeatState(
  prev: HeatState,
  isFiring: boolean,
  bandMatchedAnyTarget: boolean,
  dt: number
): HeatState {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  let heat = prev.heat;
  let overheated = prev.overheated;

  if (overheated) {
    heat = Math.max(0, heat - 34 * safeDt);
    if (heat <= 30) {
      overheated = false;
    }
    return { heat, overheated };
  }

  if (isFiring) {
    const heatPerSec = bandMatchedAnyTarget ? 12 : 17;
    heat = Math.min(100, heat + heatPerSec * safeDt);
    if (heat >= 100) {
      heat = 100;
      overheated = true;
    }
  } else {
    heat = Math.max(0, heat - 34 * safeDt);
  }

  return { heat, overheated };
}

export interface ScoreResult {
  pointsAwarded: number;
  nextScore: number;
  nextCombo: number;
  nextMaxCombo: number;
  nextKills: number;
  nextWave: number;
  waveAdvanced: boolean;
}

export function scoreTakedown(
  current: {
    score: number;
    combo: number;
    maxCombo: number;
    kills: number;
    wave: number;
  },
  droneType: DroneTypeId,
  bandMatched: boolean
): ScoreResult {
  const arch = DRONE_ARCHETYPES[droneType];
  const nextCombo = current.combo + 1;
  const comboMult = Math.min(4.0, 1 + (nextCombo - 1) * 0.25);
  const bandBonus = bandMatched ? 1.25 : 1.0;
  const pointsAwarded = Math.round(arch.baseScore * comboMult * bandBonus);
  const nextScore = current.score + pointsAwarded;
  const nextKills = current.kills + 1;
  const nextMaxCombo = Math.max(current.maxCombo, nextCombo);

  const cfg = getWaveConfig(current.wave);
  const waveAdvanced = nextKills >= cfg.targetKillsForNextWave;
  const nextWave = waveAdvanced ? current.wave + 1 : current.wave;

  return {
    pointsAwarded,
    nextScore,
    nextCombo,
    nextMaxCombo,
    nextKills,
    nextWave,
    waveAdvanced,
  };
}
