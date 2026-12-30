const fs = require('node:fs/promises');

const parsedFiles = new Map();
let hdf5Promise;
const compensationFrequencies = [30, 60, 180, 450, 800, 1000, 1500, 3000, 4000, 6000, 8000, 15000];

function finite(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function wrapDegrees(value) {
  let result = finite(value);
  while (result > 180) result -= 360;
  while (result < -180) result += 360;
  return result;
}

function angularDistance(left, right) {
  return Math.abs(wrapDegrees(left - right));
}

function nearestPosition(positions, azimuth, elevation) {
  let selected = 0;
  let score = Infinity;
  positions.forEach((position, index) => {
    const azimuthDistance = angularDistance(position.azimuth, azimuth);
    const elevationDistance = Math.abs(position.elevation - elevation);
    const candidate = azimuthDistance ** 2 + (elevationDistance * 1.5) ** 2;
    if (candidate < score) {
      score = candidate;
      selected = index;
    }
  });
  return selected;
}

function normalizeImpulse(paths) {
  const normalized = paths.map((path) => path.slice());
  for (const [nearIndex, farIndex] of [[0, 1], [2, 3]]) {
    let energy = 0;
    let peak = 0;
    for (const index of [nearIndex, farIndex]) {
      for (const value of normalized[index]) {
        energy += value * value;
        peak = Math.max(peak, Math.abs(value));
      }
    }
    const targetEnergy = 1.6;
    let gain = energy > 1e-10 ? Math.sqrt(targetEnergy / energy) : 1;
    if (peak * gain > 0.95) gain = 0.95 / peak;
    for (const index of [nearIndex, farIndex]) {
      normalized[index] = normalized[index].map((value) => value * gain);
    }
  }
  return normalized;
}

function trimImpulse(values, maxLength = 1024) {
  const input = Array.from(values, (value) => finite(value));
  let peak = 0;
  for (const value of input) peak = Math.max(peak, Math.abs(value));
  if (!peak) return new Array(Math.min(maxLength, Math.max(64, input.length))).fill(0);
  const threshold = peak * 0.001;
  let lastActive = Math.min(input.length, 128);
  let quiet = 0;
  for (let index = 0; index < Math.min(input.length, maxLength); index++) {
    if (Math.abs(input[index]) >= threshold) {
      lastActive = index + 1;
      quiet = 0;
    } else if (++quiet < 64) {
      lastActive = index + 1;
    }
  }
  const length = Math.min(maxLength, Math.max(64, lastActive));
  return input.slice(0, length);
}

function responseMagnitude(impulse, frequency, sampleRate) {
  let real = 0;
  let imaginary = 0;
  const phase = 2 * Math.PI * frequency / sampleRate;
  for (let index = 0; index < impulse.length; index++) {
    const angle = phase * index;
    real += impulse[index] * Math.cos(angle);
    imaginary -= impulse[index] * Math.sin(angle);
  }
  return Math.sqrt(real ** 2 + imaginary ** 2);
}

function hrtfCompensation(impulses, sampleRate, mix = 0.85) {
  const amount = Math.min(1, Math.max(0, finite(mix, 0.85)));
  const response = compensationFrequencies.map((frequency) => {
    const powers = impulses.map((impulse) => responseMagnitude(impulse, frequency, sampleRate) ** 2);
    const magnitude = Math.sqrt(powers.reduce((sum, value) => sum + value, 0) / Math.max(1, powers.length));
    const mixedMagnitude = (1 - amount) + amount * magnitude;
    return 20 * Math.log10(Math.max(1e-8, mixedMagnitude));
  });
  const anchorValues = response.slice(3, 9).sort((left, right) => left - right);
  const anchor = (anchorValues[2] + anchorValues[3]) / 2;
  return compensationFrequencies.map((hz, index) => ({
    hz,
    gain: Number(Math.min(2.5, Math.max(-2.5, (anchor - response[index]) * 0.5)).toFixed(2)),
    q: 0.7,
  }));
}

function arrayBufferFromBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

async function getHdf5() {
  hdf5Promise ??= import('jsfive');
  return hdf5Promise;
}

async function parseSofa(filename, includeValues = true) {
  const cached = parsedFiles.get(filename);
  if (cached && (!includeValues || cached.values !== null)) return cached;
  const hdf5 = await getHdf5();
  const source = await fs.readFile(filename);
  const file = new hdf5.File(arrayBufferFromBuffer(source), filename);
  const ir = file.get('Data.IR');
  const positions = file.get('SourcePosition');
  const sampling = file.get('Data.SamplingRate');
  if (!ir?.shape || ir.shape.length !== 3 || ir.shape[1] < 2 || !positions?.shape || positions.shape.length !== 2
    || positions.shape[0] !== ir.shape[0] || positions.shape[1] < 2) {
    throw new Error('SOFA 文件缺少双耳 Data.IR 或 SourcePosition 数据。');
  }
  const [measurements, receivers, samples] = ir.shape.map((value) => Math.round(value));
  const sourcePosition = Array.from(positions.value ?? [], (value) => finite(value));
  const sourceStride = positions.shape[1];
  const directions = Array.from({ length: measurements }, (_, index) => ({
    azimuth: wrapDegrees(sourcePosition[index * sourceStride]),
    elevation: finite(sourcePosition[index * sourceStride + 1]),
    distance: finite(sourcePosition[index * sourceStride + 2]),
  }));
  const parsed = {
    sampleRate: finite(sampling?.value?.[0], 48000),
    measurements,
    receivers,
    samples,
    values: includeValues ? ir.value : null,
    directions,
  };
  if (!includeValues) {
    if (parsedFiles.size >= 2) parsedFiles.delete(parsedFiles.keys().next().value);
    parsedFiles.set(filename, parsed);
  }
  return parsed;
}

function getPath(parsed, measurement, receiver) {
  const start = (measurement * parsed.receivers + receiver) * parsed.samples;
  return parsed.values.slice(start, start + parsed.samples);
}

async function inspectSofa(filename) {
  const parsed = await parseSofa(filename, false);
  return {
    name: filename.split(/[\\/]/u).pop(),
    path: filename,
    sampleRate: parsed.sampleRate,
    directions: parsed.directions,
  };
}

async function loadSofa(filename, azimuth = 30, elevation = 0, mix = 0.85) {
  const parsed = await parseSofa(filename, true);
  const angle = Math.min(90, Math.max(0, finite(azimuth, 30)));
  const leftMeasurement = nearestPosition(parsed.directions, -angle, elevation);
  const rightMeasurement = nearestPosition(parsed.directions, angle, elevation);
  const paths = [
    trimImpulse(getPath(parsed, leftMeasurement, 0)),
    trimImpulse(getPath(parsed, leftMeasurement, 1)),
    trimImpulse(getPath(parsed, rightMeasurement, 0)),
    trimImpulse(getPath(parsed, rightMeasurement, 1)),
  ];
  const length = Math.max(...paths.map((path) => path.length));
  const padded = paths.map((path) => [...path, ...new Array(length - path.length).fill(0)]);
  const normalized = normalizeImpulse(padded);
  return {
    sampleRate: parsed.sampleRate,
    azimuth: angle,
    elevation,
    leftDirection: parsed.directions[leftMeasurement],
    rightDirection: parsed.directions[rightMeasurement],
    impulses: normalized,
    compensation: hrtfCompensation(normalized, parsed.sampleRate, mix),
  };
}

module.exports = { inspectSofa, loadSofa };
