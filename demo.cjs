function createDemo() {
  const rate = 48000;
  const seconds = 24;
  const frames = seconds * rate;
  const wave = Buffer.alloc(44 + frames * 4);
  wave.write('RIFF');
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(2, 22);
  wave.writeUInt32LE(rate, 24);
  wave.writeUInt32LE(rate * 4, 28);
  wave.writeUInt16LE(4, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(frames * 4, 40);

  const tau = 2 * Math.PI;
  const chordRoots = [130.81, 146.83, 110, 98];
  const melody = [0, 7, 12, 15, 12, 7, 5, 7];
  let seed = 167;
  let lastNoise = 0;
  for (let n = 0; n < frames; n++) {
    const t = n / rate;
    const beat = t / 0.5;
    const beatTime = t % 0.5;
    const tickTime = t % 0.25;
    const root = chordRoots[Math.floor(beat / 4) % chordRoots.length];
    const note = root * Math.pow(2, melody[Math.floor(beat * 2) % melody.length] / 12);
    const chordTime = t % 2;
    const attack = Math.min(1, tickTime * 100);
    const chordEnvelope = Math.min(1, chordTime * 9) * Math.min(1, (2 - chordTime) * 6);
    const kick = Math.sin(tau * (37 * beatTime + 4 * (1 - Math.exp(-23 * beatTime))))
      * Math.exp(-beatTime * 17) * Math.min(1, beatTime * 230) * 0.29;
    const bass = (Math.sin(tau * root / 2 * chordTime) + 0.21 * Math.sin(tau * root * chordTime))
      * chordEnvelope * 0.17;
    const lead = (Math.sin(tau * note * tickTime) + 0.28 * Math.sin(tau * note * 2 * tickTime))
      * attack * Math.exp(-tickTime * 7) * 0.109;
    const pluck = (Math.sin(tau * note * 2 * tickTime) + 0.35 * Math.sin(tau * note * 4 * tickTime))
      * attack * Math.exp(-tickTime * 16) * 0.080;
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    const hat = (noise - lastNoise) * Math.exp(-tickTime * 57) * attack * 0.095;
    lastNoise = noise;
    const leftPad = Math.sin(tau * root * 1.1892 * chordTime) * 0.060 * chordEnvelope;
    const rightPad = Math.sin(tau * root * 1.4983 * chordTime) * 0.060 * chordEnvelope;
    const fade = Math.min(1, t * 4, (seconds - t) * 2);
    const center = (kick + bass + lead) * 0.85;
    wave.writeInt16LE(Math.round((center + leftPad + hat * 0.67 + pluck * 0.90) * fade * 32767), 44 + 4 * n);
    wave.writeInt16LE(Math.round((center + rightPad + hat * 0.27 + pluck * 0.23) * fade * 32767), 46 + 4 * n);
  }
  return wave;
}

module.exports = { createDemo };
