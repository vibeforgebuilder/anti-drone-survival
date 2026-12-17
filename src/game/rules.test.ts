import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLockRate,
  getHookBeat,
  getWaveConfig,
  groundHeightAt,
  mulberry32,
  scoreTakedown,
  stepHeatState,
} from './rules.ts';

describe('R7 V2 3D Game Pure Rules', () => {
  it('progresses through all 3 Hook beats cleanly across 0..18s', () => {
    const b1 = getHookBeat(1.5);
    assert.equal(b1.stage, 'operator');
    assert.equal(b1.stageNumber, 1);
    assert.equal(b1.done, false);

    const b2Acquire = getHookBeat(5.8);
    assert.equal(b2Acquire.stage, 'tracking');
    assert.equal(b2Acquire.stageNumber, 2);
    assert.equal(b2Acquire.subPhase, 'acquire');

    const b2Locked = getHookBeat(9.5);
    assert.equal(b2Locked.stage, 'tracking');
    assert.equal(b2Locked.subPhase, 'locked');

    const b3Breakup = getHookBeat(13.0);
    assert.equal(b3Breakup.stage, 'wreckage');
    assert.equal(b3Breakup.stageNumber, 3);
    assert.equal(b3Breakup.subPhase, 'midair_breakup');

    const b3Wreck = getHookBeat(16.0);
    assert.equal(b3Wreck.stage, 'wreckage');
    assert.equal(b3Wreck.subPhase, 'ground_wreckage');

    const end = getHookBeat(18.1);
    assert.equal(end.done, true);
  });

  it('rewards frequency band matching and penalizes off-cone or EW interference', () => {
    const matched = computeLockRate({
      angleRad: 0.01,
      coneMaxRad: 0.14,
      distanceM: 45,
      activeBand: '5.8GHz',
      targetBand: '5.8GHz',
      hasNearbyJammerStatic: false,
    });
    const mismatched = computeLockRate({
      angleRad: 0.01,
      coneMaxRad: 0.14,
      distanceM: 45,
      activeBand: '2.4GHz',
      targetBand: '5.8GHz',
      hasNearbyJammerStatic: false,
    });
    const outOfCone = computeLockRate({
      angleRad: 0.25,
      coneMaxRad: 0.14,
      distanceM: 45,
      activeBand: '5.8GHz',
      targetBand: '5.8GHz',
      hasNearbyJammerStatic: false,
    });

    assert.equal(matched.inCone, true);
    assert.equal(matched.bandMatched, true);
    assert.ok(matched.ratePerSec > mismatched.ratePerSec * 1.8);
    assert.equal(outOfCone.inCone, false);
    assert.equal(outOfCone.ratePerSec, 0);
  });

  it('triggers overheat at 100 and unlocks only once cooled <= 30', () => {
    let state = { heat: 99, overheated: false };
    state = stepHeatState(state, true, false, 0.1);
    assert.equal(state.heat, 100);
    assert.equal(state.overheated, true);

    // Firing while overheated does not re-heat; cools down until <= 30
    state = stepHeatState(state, true, true, 1.0);
    assert.ok(state.heat < 100);
    assert.equal(state.overheated, true);

    state = stepHeatState({ heat: 32, overheated: true }, false, false, 0.1);
    assert.ok(state.heat <= 30);
    assert.equal(state.overheated, false);
  });

  it('calculates combo scoring and wave progression deterministically', () => {
    const res = scoreTakedown(
      { score: 500, combo: 2, maxCombo: 2, kills: 3, wave: 1 },
      'fpv',
      true
    );
    assert.equal(res.nextCombo, 3);
    assert.equal(res.nextKills, 4);
    assert.equal(res.waveAdvanced, true);
    assert.equal(res.nextWave, 2);
    assert.ok(res.pointsAwarded > 300);

    const w3 = getWaveConfig(3);
    assert.ok(w3.unlockPool.includes('stealth'));
  });

  it('keeps deterministic PRNG and bounded central meadow ground elevation', () => {
    const r1 = mulberry32(1337);
    const r2 = mulberry32(1337);
    assert.equal(r1(), r2());
    assert.equal(r1(), r2());

    const centerY = groundHeightAt(0, 0);
    assert.ok(Math.abs(centerY) < 0.3);
  });

  it('provides complete localized copy across en, zh-Hant, and ja', async () => {
    const { LOCALE_ORDER, UI_COPY } = await import('./i18n.ts');
    assert.equal(LOCALE_ORDER[0], 'en');
    assert.equal(UI_COPY['zh-Hant'].gameTitle, '美少女反無人機');
    assert.equal(UI_COPY.en.gameTitle, 'Bishoujo Anti-Drone');
    const baseKeys = Object.keys(UI_COPY.en);
    for (const loc of LOCALE_ORDER) {
      for (const k of baseKeys) {
        const val = UI_COPY[loc][k as keyof typeof UI_COPY.en];
        assert.ok(typeof val === 'string' && val.length > 0);
      }
    }
  });
});
