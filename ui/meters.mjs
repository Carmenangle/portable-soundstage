const loudness = (energy) => energy > 0 ? -0.691 + 10 * Math.log10(energy) : -Infinity;
const amplitude = (value) => value > 0 ? 20 * Math.log10(value) : -Infinity;
const gate = 10 ** ((-70 + 0.691) / 10);

// ITU-R BS.1770-5 Annex 2, 4x interpolation at the engine's 48 kHz.
const peakPhase0 = [14, 90, -161, 272, -487, 1125, 7964, -838, 390, -218, 122, -68];
const peakPhase1 = [-239, 240, -424, 730, -1364, 3810, 6388, -1641, 832, -477, 271, -155];

function peakInterpolator() {
  const buffer = new Float32Array(24);
  let input = 0;
  return (value) => {
    buffer[input] = buffer[input + 12] = value;
    const start = input + 1;
    input = start % 12;
    let a = 0, b = 0, c = 0, d = 0;
    for (let i = 0; i < 12; i++) {
      const sample = buffer[start + i];
      a += sample * peakPhase0[i];
      b += sample * peakPhase1[i];
      c += sample * peakPhase0[11 - i];
      d += sample * peakPhase1[11 - i];
    }
    return Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d)) / 8192;
  };
}

function filtered() {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
  return (x) => {
    const y = 1.53512485958697 * x - 2.69169618940638 * x1 + 1.19839281085285 * x2
      + 1.69065929318241 * y1 - 0.73248077421585 * y2;
    const z = y - 2 * y1 + y2 + 1.99004745483398 * z1 - 0.99007225036621 * z2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
    return z;
  };
}

export function integratedFor(left, right, rate) {
  const window = Math.round(rate * 0.1);
  const lFilter = filtered();
  const rFilter = filtered();
  const blocks = [];
  const energy = [];
  let sum = 0;
  for (let i = 0; i < left.length; i++) {
    sum += lFilter(left[i]) ** 2 + rFilter(right[i]) ** 2;
    if ((i + 1) % window) continue;
    blocks.push(sum / window);
    sum = 0;
    if (blocks.length < 4) continue;
    if (blocks.length > 4) blocks.shift();
    const average = (blocks[0] + blocks[1] + blocks[2] + blocks[3]) / 4;
    if (average >= gate) energy.push(average);
  }
  if (!energy.length) return -Infinity;
  const relative = energy.reduce((a, b) => a + b, 0) / energy.length / 10;
  const gated = energy.filter((value) => value >= relative);
  return loudness(gated.reduce((a, b) => a + b, 0) / gated.length);
}

if (typeof registerProcessor === 'function') {
  class SoundstageMeter extends AudioWorkletProcessor {
    constructor() {
      super();
      this.port.onmessage = () => this.reset();
      this.reset();
    }

    reset() {
      this.filters = [filtered(), filtered()];
      this.interpolate = [peakInterpolator(), peakInterpolator()];
      this.maximumTruePeak = 0;
      this.maximumMomentary = -Infinity;
      this.recent = [];
      this.buckets = Array.from({ length: 1000 }, () => ({ sum: 0, count: 0 }));
      this.clearBlock();
    }

    clearBlock() {
      this.samples = 0;
      this.energy = 0;
      this.sum = [0, 0];
      this.peak = [0, 0];
      this.cross = 0;
    }

    reading() {
      this.recent.push(this.energy / this.samples);
      if (this.recent.length > 30) this.recent.shift();
      const moment = this.recent.length >= 4
        ? this.recent.slice(-4).reduce((a, b) => a + b, 0) / 4 : 0;
      this.maximumMomentary = Math.max(this.maximumMomentary, loudness(moment));
      if (moment >= gate) {
        const bin = Math.max(0, Math.min(999, Math.floor((loudness(moment) + 70) * 10)));
        this.buckets[bin].count++;
        this.buckets[bin].sum += moment;
      }
      let sum = 0;
      let count = 0;
      for (const bucket of this.buckets) {
        sum += bucket.sum;
        count += bucket.count;
      }
      const limit = count ? Math.max(0, Math.floor((loudness(sum / count / 10) + 70) * 10)) : 0;
      let gatedSum = 0;
      let gatedCount = 0;
      for (let i = limit; i < this.buckets.length; i++) {
        gatedSum += this.buckets[i].sum;
        gatedCount += this.buckets[i].count;
      }
      const denominator = Math.sqrt(this.sum[0] * this.sum[1]);
      const loudnessValues = [];
      for (let index = 0; index < this.buckets.length; index++) {
        const bucket = this.buckets[index];
        for (let count = 0; count < Math.min(bucket.count, 20); count++) {
          loudnessValues.push((index / 10) - 70);
        }
      }
      loudnessValues.sort((a, b) => a - b);
      const percentile = (ratio) => loudnessValues.length
        ? loudnessValues[Math.min(loudnessValues.length - 1, Math.floor(loudnessValues.length * ratio))] : -Infinity;
      this.port.postMessage({
        m: loudness(moment),
        maxMomentary: this.maximumMomentary,
        s: this.recent.length === 30 ? loudness(this.recent.reduce((a, b) => a + b, 0) / 30) : -Infinity,
        i: loudness(gatedCount ? gatedSum / gatedCount : 0),
        lra: percentile(0.95) - percentile(0.1),
        truePeak: amplitude(this.maximumTruePeak),
        peak: this.peak.map(amplitude),
        rms: this.sum.map((energy) => amplitude(Math.sqrt(energy / this.samples))),
        corr: denominator ? Math.max(-1, Math.min(1, this.cross / denominator)) : null,
      });
      this.clearBlock();
    }

    process(inputs) {
      const [left, right] = inputs[0];
      if (!left) return true;
      for (let i = 0; i < left.length; i++) {
        const l = left[i], r = right ? right[i] : l;
        this.energy += this.filters[0](l) ** 2 + this.filters[1](r) ** 2;
        this.sum[0] += l * l; this.sum[1] += r * r; this.cross += l * r;
        this.peak[0] = Math.max(this.peak[0], Math.abs(l));
        this.peak[1] = Math.max(this.peak[1], Math.abs(r));
        this.maximumTruePeak = Math.max(this.maximumTruePeak, Math.abs(l), Math.abs(r),
          this.interpolate[0](l), this.interpolate[1](r));
        if (++this.samples === sampleRate / 10) this.reading();
      }
      return true;
    }
  }
  registerProcessor('soundstage-meter', SoundstageMeter);
}
