import { frequencyRange } from './model.mjs';

const displayRate = 48000;
const targets = Array.from({ length: 196 }, (_, index) => frequencyRange[0] * 1000 ** (index / 195));

export function roomImpulse(rate, opposite, mirror, spatial = {}) {
  const pcm = new Float32Array(Math.round(rate * 0.05));
  const reflectionDelay = Math.min(0.03, Math.max(0.0005, (spatial.reflectionDelayMs ?? 6.4) / 1000));
  const reflectionGain = Math.min(0.35, Math.max(0, spatial.reflectionGain ?? 0.087));
  const crossfeedDelay = Math.min(0.0015, Math.max(0.0001, (spatial.crossfeedDelayMs ?? 0.33) / 1000));
  const headShadowHz = Math.min(6000, Math.max(800, spatial.headShadowHz ?? 2200));
  const taps = opposite
    ? [[crossfeedDelay, 1, headShadowHz], [reflectionDelay * 1.7, reflectionGain * 0.55, 3300], [reflectionDelay * 2.8, -reflectionGain * 0.28, 3600], [reflectionDelay * 4.1, reflectionGain * 0.16, 2600]]
    : [[0, 1, 0], [mirror ? reflectionDelay * 1.05 : reflectionDelay, reflectionGain, 4900],
      [reflectionDelay * 2.2, -reflectionGain * 0.5, 4600], [reflectionDelay * 3.6, reflectionGain * 0.28, 3400]];
  for (const [seconds, gain, cutoff] of taps) {
    const offset = Math.round(seconds * rate);
    if (cutoff === 0) {
      pcm[offset] += gain;
    } else {
      const decay = Math.exp(-2 * Math.PI * cutoff / rate);
      for (let i = 0; i < Math.round(55 * rate / displayRate); i++) pcm[offset + i] += gain * (1 - decay) * decay ** i;
    }
  }
  return pcm;
}

export function eqCurve(bands, points) {
  return points.map((hz) => {
    const re = Math.cos(2 * Math.PI * hz / displayRate);
    const im = -Math.sin(2 * Math.PI * hz / displayRate);
    const re2 = re * re - im * im;
    const im2 = 2 * re * im;
    return bands.reduce((total, band) => {
      if (!band.gain) return total;
      const w = 2 * Math.PI * band.hz / displayRate;
      const a = 10 ** (band.gain / 40);
      const alpha = Math.sin(w) / (2 * band.q);
      const b0 = 1 + alpha * a;
      const b1 = -2 * Math.cos(w);
      const b2 = 1 - alpha * a;
      const a0 = 1 + alpha / a;
      const a2 = 1 - alpha / a;
      const num = (b0 + b1 * re + b2 * re2) ** 2 + (b1 * im + b2 * im2) ** 2;
      const den = (a0 + b1 * re + a2 * re2) ** 2 + (b1 * im + a2 * im2) ** 2;
      return total + 10 * Math.log10(num / den);
    }, 0);
  });
}

export function eqHeadroom(bands) {
  return Math.max(0, ...eqCurve(bands, [...targets, ...bands.map((band) => band.hz)]).filter(Number.isFinite));
}

export function spaceAmounts(profile) {
  if (profile.mode === 'custom' && profile.spatial) {
    return {
      width: Math.min(1, Math.max(-1, profile.spatial.width)),
      room: Math.min(1, Math.max(0, profile.spatial.room)),
      itdMs: Math.min(1, Math.max(-1, profile.spatial.itdMs ?? 0)),
      ild: profile.spatial.ild ?? [0, 0, 0],
      reflectionDelayMs: profile.spatial.reflectionDelayMs ?? 6.4,
      reflectionGain: profile.spatial.reflectionGain ?? 0,
      crossfeed: Math.min(1, Math.max(0, profile.spatial.crossfeed ?? 0.12)),
      crossfeedDelayMs: Math.min(1.5, Math.max(0.1, profile.spatial.crossfeedDelayMs ?? 0.33)),
      headShadowHz: Math.min(6000, Math.max(800, profile.spatial.headShadowHz ?? 2200)),
      sideGainDb: Math.min(6, Math.max(-6, profile.spatial.sideGainDb ?? 0)),
      hrtf: profile.spatial.hrtf ?? { enabled: false, mix: 0.85 },
    };
  }
  return {
    width: profile.mode === 'wide' ? profile.amount * 0.72 : 0,
    room: profile.mode === 'front' ? profile.amount : 0,
    itdMs: 0,
    ild: [0, 0, 0],
    reflectionDelayMs: 6.4,
    reflectionGain: 0.087,
    crossfeed: profile.mode === 'wide' ? profile.amount * 0.18 : profile.mode === 'front' ? profile.amount * 0.12 : 0,
    crossfeedDelayMs: 0.33,
    headShadowHz: 2200,
    sideGainDb: 0,
    hrtf: { enabled: false, mix: 0.85 },
  };
}

export function safetyGain(bands, width, room) {
  const headroom = eqHeadroom(bands);
  return headroom ? -Math.min(headroom, 1.5) : 0;
}
