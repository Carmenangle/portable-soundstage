import { eqChoice, frequencies, neutralEQ } from './model.mjs';
import { balanceFrequencies, practiceFrequency, thresholdMaxLevel, thresholdMinLevel, thresholdRampKnee,
  thresholdRampRate, toneDuration } from './balance.mjs';
import { eqHeadroom, roomImpulse, safetyGain, spaceAmounts } from './dsp.mjs';
import { integratedFor } from './meters.mjs';

const dbToGain = (db) => 10 ** (db / 20);
const thresholdHighRampRate = 8;
const thresholdToneAmplitude = 0.05;
const analysisFrame = 2048;
const analysisStep = 1024;
const analysisFrequencies = frequencies.map((hz) => Math.min(hz, 15000));
const analysisIldBands = [[80, 300], [300, 3000], [3000, 12000]];
const alignmentBlockSeconds = 0.05;
const alignmentSearchSeconds = 30;

function channel(buffer, side) {
  return buffer.numberOfChannels > side ? buffer.getChannelData(side) : buffer.getChannelData(0);
}

function rms(data, start, length) {
  let sum = 0;
  const end = Math.min(data.length, start + length);
  for (let index = start; index < end; index++) sum += data[index] ** 2;
  return Math.sqrt(sum / Math.max(1, end - start));
}

function bandAmplitude(data, start, end, rate, low, high, scale = 1) {
  const frequency = Math.sqrt(low * high);
  const omega = 2 * Math.PI * frequency / rate;
  let real = 0;
  let imaginary = 0;
  const length = Math.max(1, end - start - 1);
  for (let index = start; index < end; index++) {
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * (index - start) / length);
    const phase = omega * (index - start);
    const value = data[index] * scale;
    real += value * window * Math.cos(phase);
    imaginary -= value * window * Math.sin(phase);
  }
  return Math.sqrt(real ** 2 + imaginary ** 2) / Math.max(1, end - start);
}

function spectralBands(left, right, start, end, rate, leftScale = 1, rightScale = 1) {
  const size = analysisFrame;
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  const length = Math.min(size, Math.max(0, end - start));
  for (let index = 0; index < length; index++) {
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * index / Math.max(1, length - 1));
    real[index] = (left[start + index] * leftScale + right[start + index] * rightScale) * 0.5 * window;
  }
  for (let index = 1, reversed = 0; index < size; index++) {
    let bit = size >> 1;
    for (; reversed & bit; bit >>= 1) reversed ^= bit;
    reversed ^= bit;
    if (index < reversed) {
      const value = real[index]; real[index] = real[reversed]; real[reversed] = value;
    }
  }
  for (let width = 2; width <= size; width <<= 1) {
    const angle = -2 * Math.PI / width;
    const sine = Math.sin(angle / 2);
    const factor = -2 * sine * sine;
    const cosine = Math.cos(angle);
    for (let offset = 0; offset < size; offset += width) {
      let currentCosine = 1;
      let currentSine = 0;
      const half = width >> 1;
      for (let index = 0; index < half; index++) {
        const even = offset + index;
        const odd = even + half;
        const productReal = currentCosine * real[odd] - currentSine * imaginary[odd];
        const productImaginary = currentCosine * imaginary[odd] + currentSine * real[odd];
        real[odd] = real[even] - productReal;
        imaginary[odd] = imaginary[even] - productImaginary;
        real[even] += productReal;
        imaginary[even] += productImaginary;
        const nextCosine = currentCosine * cosine - currentSine * sine;
        currentSine = currentSine * cosine + currentCosine * sine;
        currentCosine = nextCosine;
      }
    }
  }
  return analysisFrequencies.map((frequency) => {
    const bin = Math.min(size / 2 - 1, Math.max(1, frequency * size / rate));
    const lower = Math.floor(bin);
    const upper = Math.min(size / 2 - 1, lower + 1);
    const mix = bin - lower;
    const power = (index) => real[index] ** 2 + imaginary[index] ** 2;
    const value = power(lower) * (1 - mix) + power(upper) * mix;
    return Math.sqrt(Math.max(0, value)) / Math.max(1, length);
  });
}

function stereoSpatial(buffer, start, end) {
  const left = channel(buffer, 0);
  const right = channel(buffer, 1);
  const rate = buffer.sampleRate;
  const maxLag = Math.round(rate * 0.002);
  const score = (lag) => {
    const first = Math.max(start, start - lag);
    const last = Math.min(end, end - lag);
    let sum = 0;
    let leftEnergy = 0;
    let rightEnergy = 0;
    for (let index = first; index < last; index++) {
      const l = left[index];
      const r = right[index + lag];
      sum += l * r;
      leftEnergy += l * l;
      rightEnergy += r * r;
    }
    return Number.isFinite(sum) ? sum / Math.sqrt(Math.max(1e-12, leftEnergy * rightEnergy)) : 0;
  };
  let bestLag = 0;
  let bestScore = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const value = score(lag);
    if (value > bestScore) { bestScore = value; bestLag = lag; }
  }
  let reflectionLag = 0;
  let reflectionScore = 0;
  for (let lag = Math.round(rate * 0.0015); lag <= Math.min(Math.round(rate * 0.03), maxLag * 15); lag++) {
    const value = Math.abs(score(lag));
    if (value > reflectionScore) { reflectionScore = value; reflectionLag = lag; }
  }
  const confidence = Number.isFinite(bestScore) ? bestScore : 0;
  return {
    itdMs: bestLag / rate * 1000,
    itdConfidence: confidence,
    reflectionDelayMs: reflectionLag / rate * 1000,
    reflectionGain: reflectionScore / Math.max(1e-6, Math.abs(confidence)),
  };
}

function measureSegment(buffer, start, frames) {
  const left = channel(buffer, 0);
  const right = channel(buffer, 1);
  const end = Math.min(left.length, start + frames);
  const leftRms = rms(left, start, end - start);
  const rightRms = rms(right, start, end - start);
  const totalRms = Math.sqrt((leftRms ** 2 + rightRms ** 2) / 2);
  if (end <= start || !Number.isFinite(totalRms)) {
    return { rms: 0, correlation: 0, sideDb: 0, bands: analysisFrequencies.map(() => 0),
      ild: analysisIldBands.map(() => 0), itdMs: 0, itdConfidence: 0, reflectionDelayMs: 0, reflectionGain: 0 };
  }
  const leftScale = leftRms > 1e-8 ? 1 / leftRms : 1;
  const rightScale = rightRms > 1e-8 ? 1 / rightRms : 1;
  let correlationNumerator = 0;
  let leftEnergy = 0;
  let rightEnergy = 0;
  let midEnergy = 0;
  let sideEnergy = 0;
  for (let index = start; index < end; index++) {
    const l = left[index] * leftScale;
    const r = right[index] * rightScale;
    correlationNumerator += l * r;
    leftEnergy += l * l;
    rightEnergy += r * r;
    midEnergy += (l + r) ** 2;
    sideEnergy += (l - r) ** 2;
  }
  const correlation = Number.isFinite(correlationNumerator)
    ? correlationNumerator / Math.sqrt(Math.max(1e-12, leftEnergy * rightEnergy)) : 0;
  const sideRatio = Math.sqrt(sideEnergy / Math.max(1, end - start))
    / Math.max(1e-8, Math.sqrt(midEnergy / Math.max(1, end - start)));
  const sideDb = Number.isFinite(sideRatio) ? 20 * Math.log10(Math.max(1e-8, sideRatio)) : 0;
  const bands = spectralBands(left, right, start, end, buffer.sampleRate, leftScale, rightScale);
  const ild = analysisIldBands.map(([low, high]) =>
    20 * Math.log10(Math.max(1e-8, bandAmplitude(left, start, end, buffer.sampleRate, low, high, leftScale))
      / Math.max(1e-8, bandAmplitude(right, start, end, buffer.sampleRate, low, high, rightScale))));
  return { rms: totalRms, correlation, sideDb, bands, ild, ...stereoSpatial(buffer, start, end) };
}

function averageMeasures(measures) {
  const count = Math.max(1, measures.length);
  const result = { rms: 0, correlation: 0, sideDb: 0, bands: analysisFrequencies.map(() => 0),
    ild: analysisIldBands.map(() => 0), itdMs: 0, itdConfidence: 0, reflectionDelayMs: 0, reflectionGain: 0 };
  for (const measure of measures) {
    result.rms += measure.rms / count;
    result.correlation += measure.correlation / count;
    result.sideDb += measure.sideDb / count;
    measure.bands.forEach((value, index) => { result.bands[index] += value / count; });
    measure.ild.forEach((value, index) => { result.ild[index] += value / count; });
    result.itdMs += measure.itdMs / count;
    result.itdConfidence += measure.itdConfidence / count;
    result.reflectionDelayMs += measure.reflectionDelayMs / count;
    result.reflectionGain += measure.reflectionGain / count;
  }
  return result;
}

function comparisonEnvelope(buffer, start, seconds) {
  const left = channel(buffer, 0);
  const right = channel(buffer, 1);
  const first = Math.max(0, Math.round(start * buffer.sampleRate));
  const frames = Math.min(left.length - first, Math.floor(seconds * buffer.sampleRate));
  const block = Math.max(1, Math.round(alignmentBlockSeconds * buffer.sampleRate));
  const values = [];
  for (let offset = 0; offset + block <= frames; offset += block) {
    let energy = 0;
    for (let index = 0; index < block; index++) {
      const sample = (left[first + offset + index] + right[first + offset + index]) * 0.5;
      energy += sample * sample;
    }
    const level = Math.log(Math.sqrt(energy / block) + 1e-8);
    values.push(level);
  }
  return values;
}

function envelopeCorrelation(reference, normal, lag) {
  const referenceStart = Math.max(0, -lag);
  const normalStart = Math.max(0, lag);
  const count = Math.min(reference.length - referenceStart, normal.length - normalStart);
  if (count < Math.max(20, Math.floor(Math.min(reference.length, normal.length) * 0.6))) return -Infinity;
  let sumReference = 0;
  let sumNormal = 0;
  for (let index = 0; index < count; index++) {
    sumReference += reference[referenceStart + index];
    sumNormal += normal[normalStart + index];
  }
  const meanReference = sumReference / count;
  const meanNormal = sumNormal / count;
  let numerator = 0;
  let referenceEnergy = 0;
  let normalEnergy = 0;
  for (let index = 0; index < count; index++) {
    const a = reference[referenceStart + index] - meanReference;
    const b = normal[normalStart + index] - meanNormal;
    numerator += a * b;
    referenceEnergy += a * a;
    normalEnergy += b * b;
  }
  return numerator / Math.sqrt(Math.max(1e-12, referenceEnergy * normalEnergy));
}

function alignComparison(reference, normal, referenceStart, normalStart, automatic) {
  if (!automatic) return {
    referenceStart, normalStart, offset: normalStart - referenceStart, confidence: null,
  };
  const searchDuration = Math.min(180, reference.duration - referenceStart, normal.duration - normalStart);
  const referenceEnvelope = comparisonEnvelope(reference, referenceStart, searchDuration);
  const normalEnvelope = comparisonEnvelope(normal, normalStart, searchDuration);
  const maximumLag = Math.max(0, Math.min(
    Math.floor(alignmentSearchSeconds / alignmentBlockSeconds),
    referenceEnvelope.length - 20,
    normalEnvelope.length - 20,
  ));
  let best = { score: -Infinity, lag: 0 };
  for (let lag = -maximumLag; lag <= maximumLag; lag++) {
    const score = envelopeCorrelation(referenceEnvelope, normalEnvelope, lag);
    if (score > best.score) best = { score, lag };
  }
  if (!Number.isFinite(best.score) || best.score < 0.25) return {
    referenceStart, normalStart, offset: normalStart - referenceStart, confidence: null,
  };
  let alignedReference = referenceStart;
  let alignedNormal = normalStart + best.lag * alignmentBlockSeconds;
  const correction = Math.max(0, -Math.min(alignedReference, alignedNormal));
  alignedReference += correction;
  alignedNormal += correction;
  return {
    referenceStart: alignedReference,
    normalStart: alignedNormal,
    offset: alignedNormal - alignedReference,
    confidence: best.score,
  };
}

function segmentLoudness(buffer, start, seconds) {
  const first = Math.max(0, Math.round(start * buffer.sampleRate));
  const frames = Math.min(channel(buffer, 0).length - first, Math.floor(seconds * buffer.sampleRate));
  const left = channel(buffer, 0).subarray(first, first + frames);
  const right = channel(buffer, 1).subarray(first, first + frames);
  const loudness = integratedFor(left, right, buffer.sampleRate);
  if (Number.isFinite(loudness)) return loudness;
  let energy = 0;
  for (let index = 0; index < frames; index++) energy += left[index] ** 2 + right[index] ** 2;
  return 20 * Math.log10(Math.max(1e-8, Math.sqrt(energy / Math.max(1, frames * 2))));
}

function filter(context, type, frequency, q = 1, gain = 0) {
  return new BiquadFilterNode(context, { type, frequency, Q: q, gain });
}

function createEq(context, bands) {
  const nodes = bands.map((band) => filter(context, 'peaking', band.hz, band.q, band.gain));
  nodes.slice(1).forEach((node, index) => nodes[index].connect(node));
  return nodes;
}

function earFilters(context, gains = balanceFrequencies.map(() => 0)) {
  const nodes = balanceFrequencies.map((frequency, index) => filter(
    context,
    index === 0 ? 'lowshelf' : index === balanceFrequencies.length - 1 ? 'highshelf' : 'peaking',
    frequency,
    frequency === 1000 ? 0.65 : 1,
    gains[index] ?? 0,
  ));
  nodes.slice(1).forEach((node, index) => nodes[index].connect(node));
  return nodes;
}

function earGains(balanceGains, ear) {
  return ear === 0 ? balanceGains : balanceGains.map((gain) => -gain);
}

function thresholdBuffer(context, frequency, practice) {
  const rate = context.sampleRate;
  const seconds = practice ? 0.2 : toneDuration / 1000;
  const pulsePeriod = 0.42;
  const pulseDuration = 0.2;
  const pulseFrames = Math.round(rate * pulsePeriod);
  const pulseDurationFrames = Math.round(rate * pulseDuration);
  const length = Math.round(rate * seconds);
  const buffer = context.createBuffer(1, length, rate);
  const samples = buffer.getChannelData(0);
  const phaseScale = 2 * Math.PI / rate;
  let phase = 0;
  for (let index = 0; index < samples.length; index++) {
    const hz = frequency || practiceFrequency;
    const pulseFrame = index % pulseFrames;
    const pulse = pulseFrame / rate;
    if (practice ? pulse < 0.15 : pulseFrame < pulseDurationFrames) {
      const envelope = practice
        ? Math.min(1, pulse / 0.008, (0.15 - pulse) / 0.012)
        : Math.min(1, pulse / 0.012, (pulseDuration - pulse) / 0.025);
      samples[index] = envelope * Math.sin(phase);
    }
    phase += phaseScale * hz;
  }
  return buffer;
}

function roomBuffer(context, opposite, mirror, spatial) {
  const impulse = roomImpulse(context.sampleRate, opposite, mirror, spatial);
  const response = context.createBuffer(1, impulse.length, context.sampleRate);
  response.copyToChannel(impulse, 0);
  return response;
}

function link(a, b, output = 0, input = 0) {
  a.connect(b, output, input);
}

export class AudioEngine {
  constructor(player, onReading) {
    this.player = player;
    this.onReading = onReading;
  }

  async ready() {
    if (!this.context) this.initialize();
    await this.context.resume();
  }

  initialize() {
    const ctx = this.context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    const source = ctx.createMediaElementSource(this.player);
    const stereo = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
    this.eq = createEq(ctx, neutralEQ());
    source.connect(stereo).connect(this.eq[0]);
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    this.eq.at(-1).connect(split);

    const sum = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.dry = [new GainNode(ctx), new GainNode(ctx)];
    this.room = [new GainNode(ctx, { gain: 0 }), new GainNode(ctx, { gain: 0 })];
    this.crossfeed = [new GainNode(ctx, { gain: 0 }), new GainNode(ctx, { gain: 0 })];
    this.hrtfOutput = [new GainNode(ctx, { gain: 0 }), new GainNode(ctx, { gain: 0 })];
    this.hrtfCompensation = [0, 1].map((side) => {
      const nodes = createEq(ctx, neutralEQ());
      link(nodes.at(-1), sum, 0, side);
      return nodes;
    });
    this.hrtfConvolvers = [];
    for (let side = 0; side < 2; side++) {
      link(split, this.dry[side], side);
      link(this.dry[side], sum, 0, side);
      link(this.room[side], sum, 0, side);
      link(this.crossfeed[side], sum, 0, side);
      link(this.hrtfOutput[side], this.hrtfCompensation[side][0]);
      for (let input = 0; input < 2; input++) {
        const convolver = new ConvolverNode(ctx, {
          buffer: roomBuffer(ctx, input !== side, side === 1),
          disableNormalization: true,
        });
        this.roomConvolvers ??= [];
        const opposite = input !== side;
        this.roomConvolvers.push({ convolver, opposite, mirror: side === 1 });
        link(split, convolver, input);
        link(convolver, opposite ? this.crossfeed[side] : this.room[side]);
        const hrtfConvolver = new ConvolverNode(ctx, { disableNormalization: true });
        this.hrtfConvolvers.push({ hrtfConvolver, input, side });
        link(split, hrtfConvolver, input);
        link(hrtfConvolver, this.hrtfOutput[side]);
      }
    }

    this.sideMatrix = this.createSideMatrix(ctx, sum);
    const sideHighPass = filter(ctx, 'highpass', 140, Math.SQRT1_2);
    for (let side = 0; side < 2; side++) {
      const gain = new GainNode(ctx, { gain: side === 0 ? 0.5 : -0.5 });
      link(split, gain, side);
      link(gain, sideHighPass);
    }
    this.width = [new GainNode(ctx, { gain: 0 }), new GainNode(ctx, { gain: 0 })];
    this.width.forEach((node, side) => {
      link(sideHighPass, node);
      link(node, sum, 0, side);
    });

    this.spatialDelay = [new DelayNode(ctx, { maxDelayTime: 0.01 }), new DelayNode(ctx, { maxDelayTime: 0.01 })];
    const sumSplit = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    this.sideMatrix.output.connect(sumSplit);
    const delayed = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.spatialDelay.forEach((node, side) => { link(sumSplit, node, side); link(node, delayed, 0, side); });
    const balanced = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    const channels = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    this.spatialIld = [0, 1].map(() => [
      filter(ctx, 'lowshelf', 250, 1), filter(ctx, 'peaking', 1500, 1), filter(ctx, 'highshelf', 6000, 1),
    ]);
    delayed.connect(channels);
    this.balance = [0, 1].map((side) => {
      const nodes = earFilters(ctx);
      const ild = this.spatialIld[side];
      link(channels, ild[0], side);
      ild[0].connect(ild[1]).connect(ild[2]);
      link(ild[2], nodes[0]);
      link(nodes.at(-1), balanced, 0, side);
      return nodes;
    });

    this.headroom = new GainNode(ctx);
    this.limiter = new DynamicsCompressorNode(ctx, {
      threshold: -1,
      knee: 0,
      ratio: 20,
      attack: 0.003,
      release: 0.12,
    });
    this.preview = new GainNode(ctx);
    this.volume = new GainNode(ctx, { gain: 0.55 });
    this.transport = new GainNode(ctx);
    this.spectrum = new AnalyserNode(ctx, { fftSize: 8192, smoothingTimeConstant: 0.78 });
    this.channelSpectrum = [new AnalyserNode(ctx, { fftSize: 8192, smoothingTimeConstant: 0.78 }), new AnalyserNode(ctx, { fftSize: 8192, smoothingTimeConstant: 0.78 })];
    this.scope = [new AnalyserNode(ctx, { fftSize: 1024 }), new AnalyserNode(ctx, { fftSize: 1024 })];
    const scopeSplit = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    balanced.connect(this.preview).connect(this.headroom).connect(this.limiter).connect(this.volume).connect(this.transport);
    this.transport.connect(ctx.destination);
    this.transport.connect(this.spectrum);
    this.transport.connect(scopeSplit);
    this.scope.forEach((analyser, side) => link(scopeSplit, analyser, side));
    this.channelSpectrum.forEach((analyser, side) => link(scopeSplit, analyser, side));
    this.meterReady = ctx.audioWorklet.addModule('/meters.mjs').then(() => {
      this.meter = new AudioWorkletNode(ctx, 'soundstage-meter', {
        numberOfOutputs: 1,
        channelCount: 2,
        outputChannelCount: [2],
      });
      const silent = new GainNode(ctx, { gain: 0 });
      this.transport.connect(this.meter).connect(silent).connect(ctx.destination);
      this.meter.port.onmessage = (event) => this.onReading(event.data);
    }).catch((error) => console.error('Meter initialization failed', error));
    if (this.hrtfData) this.installHrtf(this.hrtfData);
  }

  apply(profile, balanceGains, volume, { previewGain = 0, passthrough = false } = {}) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const change = (parameter, value) => parameter.setTargetAtTime(value, now, 0.018);
    this.eq.forEach((node, index) => {
      change(node.frequency, profile.eq[index].hz);
      change(node.gain, passthrough ? 0 : profile.eq[index].gain);
      change(node.Q, profile.eq[index].q);
    });
    const { width, room, itdMs, ild, reflectionDelayMs, reflectionGain, crossfeed,
      crossfeedDelayMs, headShadowHz, sideGainDb, hrtf } = spaceAmounts(passthrough ? { mode: 'off' } : profile);
    const requestedHrtfMix = Math.min(1, Math.max(0, hrtf?.mix ?? 0.85));
    const hrtfMix = !passthrough && hrtf?.enabled && hrtf.path && this.hrtfReady
      ? requestedHrtfMix : 0;
    const hrtfCompensation = hrtfMix ? hrtf?.compensation ?? neutralEQ() : neutralEQ();
    this.hrtfCompensation.forEach((nodes) => nodes.forEach((node, index) => {
      const band = hrtfCompensation[index] ?? { hz: 30, gain: 0, q: 0.7 };
      change(node.frequency, band.hz);
      change(node.gain, band.gain);
      change(node.Q, band.q);
    }));
    this.spatialDelay.forEach((node, side) => change(node.delayTime, Math.max(0, (side ? itdMs : -itdMs) / 1000)));
    this.spatialIld.forEach((nodes, side) => {
      const gains = ild.map((value) => (side === 0 ? value : -value));
      nodes.forEach((node, index) => change(node.gain, passthrough ? 0 : gains[index]));
    });
    this.roomConvolvers?.forEach(({ convolver, opposite, mirror }) => {
      convolver.buffer = roomBuffer(this.context, opposite, mirror,
        { reflectionDelayMs, reflectionGain, crossfeedDelayMs, headShadowHz });
    });
    const baseMix = 1 - hrtfMix;
    this.dry.forEach((node) => change(node.gain, (1 - room) * baseMix));
    this.room.forEach((node) => change(node.gain, room * baseMix));
    this.crossfeed.forEach((node) => change(node.gain, room * crossfeed * baseMix));
    this.hrtfOutput.forEach((node) => change(node.gain, hrtfMix));
    this.updateSideMatrix(sideGainDb, now);
    this.width.forEach((node, side) => change(node.gain, side ? -width : width));
    this.balance.forEach((side, index) => {
      const gains = earGains(balanceGains, index);
      side.forEach((node, band) => change(node.gain, passthrough ? 0 : gains[band]));
    });
    change(this.preview.gain, dbToGain(previewGain));
    change(this.headroom.gain, passthrough ? 1 : dbToGain(safetyGain(profile.eq, width, room)));
    change(this.limiter.threshold, passthrough ? 0 : -1);
    change(this.limiter.knee, 0);
    change(this.limiter.ratio, passthrough ? 1 : 20);
    change(this.limiter.attack, 0.003);
    change(this.limiter.release, 0.12);
    change(this.volume.gain, volume);
  }

  createSideMatrix(context, input) {
    const splitter = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
    const mid = new GainNode(context, { gain: 0.5 });
    const side = new GainNode(context, { gain: 1 });
    const leftSide = new GainNode(context, { gain: 0.5 });
    const rightSide = new GainNode(context, { gain: -0.5 });
    const leftOutput = new GainNode(context, { gain: 1 });
    const rightOutput = new GainNode(context, { gain: -1 });
    const output = new ChannelMergerNode(context, { numberOfInputs: 2 });
    input.connect(splitter);
    splitter.connect(mid, 0);
    splitter.connect(mid, 1);
    splitter.connect(leftSide, 0);
    splitter.connect(rightSide, 1);
    leftSide.connect(side);
    rightSide.connect(side);
    mid.connect(output, 0, 0);
    mid.connect(output, 0, 1);
    side.connect(leftOutput);
    side.connect(rightOutput);
    leftOutput.connect(output, 0, 0);
    rightOutput.connect(output, 0, 1);
    return { output, side, leftOutput, rightOutput };
  }

  updateSideMatrix(sideGainDb, now) {
    const gain = 10 ** (sideGainDb / 20);
    this.sideMatrix.leftOutput.gain.setTargetAtTime(gain, now, 0.018);
    this.sideMatrix.rightOutput.gain.setTargetAtTime(-gain, now, 0.018);
  }

  setHrtf(data) {
    if (!data?.impulses?.length) return;
    this.hrtfData = data;
    if (!this.context) return;
    this.installHrtf(data);
  }

  installHrtf(data) {
    const sampleRate = this.context.sampleRate;
    const resample = (input, sourceRate) => {
      if (sourceRate === sampleRate) return input;
      const length = Math.max(1, Math.round(input.length * sampleRate / sourceRate));
      const output = new Float32Array(length);
      for (let index = 0; index < length; index++) {
        const position = index * (input.length - 1) / Math.max(1, length - 1);
        const lower = Math.floor(position);
        const upper = Math.min(input.length - 1, lower + 1);
        const mix = position - lower;
        output[index] = input[lower] * (1 - mix) + input[upper] * mix;
      }
      return output;
    };
    const buffers = data.impulses.map((impulse) => {
      const buffer = this.context.createBuffer(1, Math.max(1, Math.round(impulse.length * sampleRate / data.sampleRate)), sampleRate);
      buffer.copyToChannel(resample(Float32Array.from(impulse), data.sampleRate), 0);
      return buffer;
    });
    const mapping = [[0, 0], [0, 1], [1, 0], [1, 1]];
    this.hrtfConvolvers.forEach(({ hrtfConvolver, input, side }) => {
      const index = mapping.findIndex(([mappedInput, mappedSide]) => mappedInput === input && mappedSide === side);
      hrtfConvolver.buffer = buffers[index];
    });
    this.hrtfReady = true;
  }

  fadeTransport(level, seconds = 0) {
    if (!this.transport) return;
    const { gain } = this.transport;
    const now = this.context.currentTime;
    gain.cancelAndHoldAtTime(now);
    if (seconds) gain.linearRampToValueAtTime(level, now + seconds);
    else gain.setValueAtTime(level, now);
  }

  async analyzeReference(referenceUrl, normalUrl, referenceStart, normalStart, seconds, automatic = true, segments = 3) {
    const load = async (url) => {
      const cached = this.analysisTracks?.get(url);
      if (cached) return cached;
      const response = await fetch(url);
      if (!response.ok) throw new Error('Cannot load comparison track');
      const decoded = await this.context.decodeAudioData(await response.arrayBuffer());
      this.analysisTracks ??= new Map();
      this.analysisTracks.set(url, decoded);
      return decoded;
    };
    await this.ready();
    const [reference, normal] = await Promise.all([load(referenceUrl), load(normalUrl)]);
    const alignment = alignComparison(reference, normal, referenceStart, normalStart, automatic);
    referenceStart = alignment.referenceStart;
    normalStart = alignment.normalStart;
    const available = Math.min(reference.duration - referenceStart, normal.duration - normalStart);
    const duration = seconds > 0 ? Math.min(seconds, available) : available;
    if (duration < 1.5) throw new Error('Comparison passage is too short');
    const requestedSegmentCount = Math.max(1, Math.min(8, Math.round(segments)));
    const segmentSpan = Math.max(0, available - duration);
    const segmentCount = seconds <= 0 || segmentSpan < 0.1 ? 1 : requestedSegmentCount;
    const segmentStarts = Array.from({ length: segmentCount }, (_, index) =>
      referenceStart + (segmentCount === 1 ? 0 : segmentSpan * index / (segmentCount - 1)));
    const analysisRate = Math.min(reference.sampleRate, normal.sampleRate);
    const referenceMeasures = [];
    const normalMeasures = [];
    const loudnessPairs = [];
    for (const segmentReferenceStart of segmentStarts) {
      const segmentNormalStart = normalStart + segmentReferenceStart - referenceStart;
      const frames = Math.floor(duration * analysisRate);
      const frameCount = Math.max(1, Math.min(40, Math.floor((frames - 1) / analysisStep)));
      for (let index = 0; index < frameCount; index++) {
        const offset = Math.floor(index * frames / frameCount);
        const referenceOffset = Math.round(segmentReferenceStart * reference.sampleRate + offset * reference.sampleRate / analysisRate);
        const normalOffset = Math.round(segmentNormalStart * normal.sampleRate + offset * normal.sampleRate / analysisRate);
        const frame = Math.min(analysisFrame, frames - offset);
        referenceMeasures.push(measureSegment(reference, referenceOffset, frame * reference.sampleRate / analysisRate));
        normalMeasures.push(measureSegment(normal, normalOffset, frame * normal.sampleRate / analysisRate));
      }
      loudnessPairs.push([
        segmentLoudness(reference, segmentReferenceStart, duration),
        segmentLoudness(normal, segmentNormalStart, duration),
      ]);
    }
    const target = averageMeasures(referenceMeasures);
    const source = averageMeasures(normalMeasures);
    const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
    const levelDifference = finite(loudnessPairs.reduce((sum, [referenceLevel, normalLevel]) =>
      sum + finite(referenceLevel) - finite(normalLevel), 0) / Math.max(1, loudnessPairs.length));
    const normalScale = dbToGain(levelDifference);
    const gains = target.bands.map((value, index) => {
      const targetBand = finite(value);
      const sourceBand = finite(source.bands[index]);
      const targetConfidence = targetBand / Math.max(1e-8, finite(target.rms));
      const sourceConfidence = sourceBand / Math.max(1e-8, finite(source.rms));
      if (targetConfidence < 0.02 || sourceConfidence < 0.02) return 0;
      const ratio = targetBand / Math.max(1e-8, sourceBand * normalScale);
      return Math.max(-6, Math.min(6, 20 * Math.log10(Math.max(1e-8, ratio))));
    });
    const widthDelta = finite(target.sideDb) - finite(source.sideDb);
    const correlationDelta = finite(target.correlation) - finite(source.correlation);
    const itdDelta = target.itdConfidence > 0.2 && source.itdConfidence > 0.2
      ? finite(target.itdMs) - finite(source.itdMs) : 0;
    const ildDelta = target.ild.map((value, index) => finite(value) - finite(source.ild[index]));
    const reflectionDelayMs = finite(target.reflectionDelayMs) > 1 ? finite(target.reflectionDelayMs) : 6.4;
    const reflectionGain = Math.max(0, Math.min(0.35, finite(target.reflectionGain) - finite(source.reflectionGain)));
    const spatial = {
      width: Math.max(0, Math.min(1, widthDelta / 8)),
      room: Math.max(0, Math.min(1, correlationDelta / 0.3)),
      itdMs: Math.max(-1, Math.min(1, itdDelta)),
      ild: ildDelta.map((value) => Math.max(-6, Math.min(6, value))),
      reflectionDelayMs,
      reflectionGain,
      used: [
        ...(Math.abs(widthDelta) > 0.4 ? ['width'] : []),
        ...(Math.abs(correlationDelta) > 0.02 ? ['correlation'] : []),
        ...(Math.abs(itdDelta) > 0.03 ? ['itd'] : []),
        ...(ildDelta.some((value) => Math.abs(value) > 0.4) ? ['ild'] : []),
        ...(target.reflectionGain > 0.08 ? ['early-reflection'] : []),
      ],
    };
    return {
      seconds: duration,
      segments: segmentCount,
      levelDifference,
      referenceStart,
      normalStart,
      alignmentOffset: alignment.offset,
      alignmentConfidence: alignment.confidence,
      target: { correlation: target.correlation, sideDb: target.sideDb },
      source: { correlation: source.correlation, sideDb: source.sideDb },
      eq: frequencies.map((hz, index) => ({ hz, gain: Number(gains[index].toFixed(1)), q: hz === 30 && gains[index] > 0 ? 1 : 2 })),
      mode: 'custom',
      amount: Number(Math.max(spatial.width, spatial.room).toFixed(2)),
      spatial,
    };
  }

  async matchChoices(url, start, seconds, bands, band, balanceGains) {
    if (this.auditionTrack?.url !== url) {
      const decoded = fetch(url).then((response) => {
        if (!response.ok) throw new Error('Cannot load audition track');
        return response.arrayBuffer();
      }).then((data) => this.context.decodeAudioData(data));
      this.auditionTrack = { url, decoded };
    }
    const sample = await this.auditionTrack.decoded;
    const duration = Math.min(seconds, sample.duration - start);
    if (duration < 0.4) return null;
    const gains = await Promise.all([0, 5, -10].map(async (choice) => {
      const context = new OfflineAudioContext(2, Math.ceil(duration * sample.sampleRate), sample.sampleRate);
      const source = new AudioBufferSourceNode(context, { buffer: sample });
      const stereo = new GainNode(context, { channelCount: 2, channelCountMode: 'explicit' });
      const candidate = bands.map((value, index) => index === band ? eqChoice(value, choice) : value);
      const nodes = createEq(context, candidate);
      const split = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
      const merge = new ChannelMergerNode(context, { numberOfInputs: 2 });
      source.connect(stereo).connect(nodes[0]);
      nodes.at(-1).connect(split);
      for (let ear = 0; ear < 2; ear++) {
        const nodes = earFilters(context, earGains(balanceGains, ear));
        link(split, nodes[0], ear);
        link(nodes.at(-1), merge, 0, ear);
      }
      merge.connect(context.destination);
      source.start(0, start, duration);
      const output = await context.startRendering();
      const loudness = integratedFor(output.getChannelData(0), output.getChannelData(1), output.sampleRate);
      const peak = eqHeadroom(candidate);
      return loudness - peak;
    }));
    const common = Math.min(...gains);
    if (!Number.isFinite(common)) return null;
    return Object.fromEntries([0, 5, -10].map((choice, index) => [choice, common - gains[index]]));
  }

  resetMeter() {
    this.meterReady?.then(() => this.meter?.port.postMessage('reset'));
  }

  async startBalanceThreshold({ ear, practice, frequency, volume, level, signal, onEnded }) {
    await this.ready();
    if (signal.aborted) return false;
    this.stopBalanceThreshold();
    const ctx = this.context;
    const key = practice ? 'practice' : String(frequency);
    this.thresholdBuffers ??= new Map();
    let buffer = this.thresholdBuffers.get(key);
    if (!buffer) {
      buffer = thresholdBuffer(ctx, frequency, practice);
      this.thresholdBuffers.set(key, buffer);
    }
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: practice });
    const gain = new GainNode(ctx, { gain: 0 });
    const release = new GainNode(ctx);
    const output = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    source.connect(gain).connect(release);
    if (practice || ear === 'left') link(release, output, 0, 0);
    if (practice || ear === 'right') link(release, output, 0, 1);
    output.connect(ctx.destination);

    const tone = {
      source, gain, release, output, volume, maxLevel: practice ? thresholdRampKnee : thresholdMaxLevel,
      start: ctx.currentTime + 0.012,
      signal, stop: () => this.stopBalanceThreshold(),
    };
    this.thresholdTone = tone;
    source.onended = () => {
      signal.removeEventListener('abort', tone.stop);
      source.disconnect();
      gain.disconnect();
      release.disconnect();
      output.disconnect();
      if (this.thresholdTone !== tone) return;
      const reading = this.balanceThresholdReading();
      this.thresholdTone = null;
      onEnded?.(reading);
    };
    signal.addEventListener('abort', tone.stop, { once: true });
    tone.rampStart = { level, time: tone.start };
    tone.rampEnds = [];
    gain.gain.setValueAtTime(thresholdToneAmplitude * volume * dbToGain(level), tone.start);
    source.start(tone.start);
    return true;
  }

  balanceThresholdReading() {
    const tone = this.thresholdTone;
    if (!tone) return null;
    const now = this.context.currentTime;
    let { level, time } = tone.rampStart;
    for (const end of tone.rampEnds) {
      if (now < end.time) {
        const fraction = Math.max(0, now - time) / (end.time - time);
        level += fraction * (end.level - level);
        break;
      }
      ({ level, time } = end);
    }
    return {
      elapsed: Math.max(0, (now - tone.start) * 1000),
      level,
    };
  }

  rampBalanceThreshold(level, holding) {
    const tone = this.thresholdTone;
    if (!tone) return;
    const now = Math.max(this.context.currentTime, tone.start);
    const { gain } = tone.gain;
    const amplitude = (db) => thresholdToneAmplitude * tone.volume * dbToGain(db);
    tone.rampStart = { level, time: now };
    tone.rampEnds = [];
    gain.cancelAndHoldAtTime(now);
    gain.setValueAtTime(amplitude(level), now);
    const schedule = (target, rate) => {
      const from = tone.rampEnds.at(-1) ?? tone.rampStart;
      if (from.level === target) return;
      const time = from.time + Math.abs(target - from.level) / rate;
      tone.rampEnds.push({ level: target, time });
      gain.exponentialRampToValueAtTime(amplitude(target), time);
    };
    if (holding) {
      schedule(thresholdMinLevel, thresholdRampRate);
    } else {
      if (level < thresholdRampKnee) schedule(thresholdRampKnee, thresholdRampRate);
      schedule(tone.maxLevel, thresholdHighRampRate);
    }
  }

  stopBalanceThreshold() {
    const tone = this.thresholdTone;
    if (!tone) return;
    this.thresholdTone = null;
    tone.signal.removeEventListener('abort', tone.stop);
    const now = this.context.currentTime;
    tone.release.gain.setValueAtTime(1, now);
    tone.release.gain.linearRampToValueAtTime(0, now + 0.012);
    tone.source.stop(now + 0.015);
  }
}
