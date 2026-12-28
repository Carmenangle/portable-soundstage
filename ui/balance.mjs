import { bounded } from './model.mjs';

export const balanceFrequencies = [250, 500, 1000, 2000, 4000, 8000];
const balanceEffectScale = 1 / 6;

export function balanceGain(difference) {
  return difference * balanceEffectScale / 2;
}

export function effectiveBalanceGains({ balance, balanceOverrides }) {
  return balance.map((difference, index) => balanceOverrides[index] ?? balanceGain(difference));
}

export const testFrequencies = [1000, 2000, 4000, 8000, 1000, 500, 250];
export const sweepDuration = 40000;
export const practiceFrequency = 1000;
export const thresholdStartLevel = -10;
export const thresholdMinLevel = -120;
export const thresholdRampKnee = 12;
export const thresholdMaxLevel = 24;
export const thresholdRampRate = 30;
export const toneDuration = 1500;
export const thresholdStepUp = 5;
export const thresholdStepDown = 10;
const maxTrials = 15;

export const sweepRange = [110, 8600];

export function sweepFrequency(elapsed) {
  return bounded(elapsed, 0, sweepDuration, 0);
}

export function startBalance(original, volume, hearingByEar = [Array(6).fill(0), Array(6).fill(0)]) {
  return {
    phase: 'ready', earIndex: 0, frequencyIndex: 0, frequencyHz: testFrequencies[0],
    levels: [[], []], crossings: [[], []],
    original: [...original], originalHearing: structuredClone(hearingByEar),
    values: [...original], hearingByEar: structuredClone(hearingByEar), results: [],
    confirmed: [], level: thresholdStartLevel, holding: false, trialResponse: false,
    volume, elapsed: 0, frequencyState: null,
  };
}

export function beginFrequency(test) {
  test.frequencyHz = testFrequencies[test.frequencyIndex];
  test.level = thresholdStartLevel;
  test.trialResponse = false;
  test.holding = false;
  test.elapsed = 0;
  test.frequencyState = { trials: [], direction: 'up', reversals: 0, ascendingResponses: [] };
  return test.frequencyHz;
}

export function recordSweepSample(test) {
  test.levels[test.earIndex].push({
    hz: test.frequencyHz, level: test.level, elapsed: test.elapsed, holding: test.holding,
  });
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function recordThresholdResponse(test, heard) {
  const state = test.frequencyState ?? (beginFrequency(test), test.frequencyState);
  const level = test.level;
  const direction = state.direction;
  state.trials.push({ level, heard, direction });
  if (direction === 'up' && heard) state.ascendingResponses.push(level);
  const nextDirection = heard ? 'down' : 'up';
  if (nextDirection !== direction) state.reversals += 1;
  const estimate = state.ascendingResponses.length >= 3 && state.reversals >= 4
    ? median(state.ascendingResponses.slice(-3)) : null;
  const limit = !heard && level >= thresholdMaxLevel;
  const floor = heard && level <= thresholdMinLevel;
  const done = estimate !== null || limit || floor || state.trials.length >= maxTrials;
  const result = done
    ? estimate !== null
      ? { status: 'measured', level: estimate, trials: state.trials.length }
      : limit
        ? { status: 'above', trials: state.trials.length }
        : floor
          ? { status: 'below', trials: state.trials.length }
          : { status: 'missing', trials: state.trials.length }
    : null;
  if (!done) {
    state.direction = nextDirection;
    test.level = bounded(level + (heard ? -thresholdStepDown : thresholdStepUp),
      thresholdMinLevel, thresholdMaxLevel, level);
    test.trialResponse = false;
  }
  return result;
}

export function finishBalance(test) {
  const byEar = test.frequencyResults ?? [[], []];
  const frequencies = [250, 500, 1000, 2000, 4000, 8000];
  test.results = frequencies.map((hz) => ({
    hz, ears: byEar.map((items) => items.find((item) => item.hz === hz)?.result ?? { status: 'missing' }),
  }));
  test.confirmed = [];
  for (const [index, hz] of balanceFrequencies.entries()) {
    const item = test.results.find((entry) => entry.hz === hz);
    const [left, right] = item.ears;
    if (left.status !== 'measured' || right.status !== 'measured') continue;
    test.confirmed.push(index);
    test.values[index] = left.level - right.level;
  }
  const reference = test.results.find(({ hz }) => hz === practiceFrequency)?.ears ?? [];
  for (const [index, hz] of balanceFrequencies.entries()) {
    const item = test.results.find((entry) => entry.hz === hz);
    if (!item || reference.length !== 2 || reference.some((ear) => ear.status !== 'measured')) continue;
    item.ears.forEach((ear, side) => {
      if (ear.status === 'measured') test.hearingByEar[side][index] = ear.level - reference[side].level;
    });
  }
  test.phase = 'review';
  test.holding = false;
}
