const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SystemAudio } = require('../system-audio.cjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readWavHeader(filename) {
  const data = fs.readFileSync(filename);
  return {
    channels: data.readUInt16LE(22),
    rate: data.readUInt32LE(24),
    bits: data.readUInt16LE(34),
  };
}

(async () => {
  const dsp = await import('../ui/dsp.mjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-soundstage-regression-'));
  fs.writeFileSync(path.join(temp, 'config.txt'), 'Preamp: 0 dB\n', 'utf8');
  const system = new SystemAudio(dsp);
  system.installation = { config: temp, install: temp };
  system.installed = true;
  system.connected = true;

  const profile = {
    id: 'regression',
    mode: 'custom',
    eq: [
      { hz: 30, gain: -1.2, q: 2 },
      { hz: 60, gain: 0, q: 2 },
      { hz: 180, gain: 1.3, q: 2 },
      { hz: 450, gain: 1.9, q: 2 },
      { hz: 800, gain: 0, q: 2 },
      { hz: 1000, gain: 0, q: 2 },
      { hz: 1500, gain: 0, q: 2 },
      { hz: 3000, gain: 0, q: 2 },
      { hz: 4000, gain: 0, q: 2 },
      { hz: 6000, gain: 0, q: 2 },
      { hz: 8000, gain: 0, q: 2 },
      { hz: 15000, gain: 0, q: 2 },
    ],
    spatial: {
      width: 0,
      room: 0.25,
      itdMs: 0,
      ild: [0, 0, 0],
      reflectionDelayMs: 17,
      reflectionGain: 0,
      crossfeed: 0.3,
      crossfeedDelayMs: 0.33,
      headShadowHz: 2200,
      sideGainDb: 0,
      hrtf: {
        enabled: true,
        path: '',
        preset: 'sadie-ii-d1-ku100',
        azimuthDeg: 30,
        elevationDeg: 0,
        mix: 0.85,
      },
    },
  };

  await system.apply(profile, [0, 0, 0, 0, 0, 0], 0);
  const config = fs.readFileSync(path.join(temp, 'soundstage-controls.txt'), 'utf8');
  assert(config.includes('Copy: HRTFLL=L'), 'HRTF input copy missing');
  assert(config.includes('soundstage-hrtf-left-48000.wav'), 'left HRTF convolution missing');
  assert(config.includes('soundstage-hrtf-right-48000.wav'), 'right HRTF convolution missing');
  assert(config.includes('Filter: ON PK Fc 800 Hz'), 'HRTF compensation missing');
  assert(!config.includes('SSTMID='), 'obsolete side matrix remains');
  assert(config.includes('Copy: L=0.75*L+0.25*SSTDL+0.075*SSTXL'), 'room matrix missing');

  for (const rate of [32000, 44100, 48000, 96000, 192000]) {
    for (const prefix of ['soundstage-room-direct', 'soundstage-room-cross', 'soundstage-hrtf-left', 'soundstage-hrtf-right']) {
      const header = readWavHeader(path.join(temp, `${prefix}-${rate}.wav`));
      assert(header.channels === 2, `${prefix}-${rate} is not stereo`);
      assert(header.rate === rate, `${prefix}-${rate} has wrong sample rate`);
      assert(header.bits === 32, `${prefix}-${rate} is not float32 WAV`);
    }
  }

  const mobileBridge = fs.readFileSync(path.resolve('ui/mobile-bridge.js'), 'utf8');
  assert(/balance:\s*\[0,\s*0,\s*0,\s*0,\s*0,\s*0\]/.test(mobileBridge), 'mobile default balance must be zero');
  assert(/hearingByEar:\s*\[\s*\[0,\s*0,\s*0,\s*0,\s*0,\s*0\],\s*\[0,\s*0,\s*0,\s*0,\s*0,\s*0\]\]/.test(mobileBridge), 'mobile default hearing must be zero');
  const { normalizeSettings } = await import('../ui/model.mjs');
  const defaults = normalizeSettings();
  const bundledPresets = ['大奥2', '大奥1', '森海HD800', '劲浪Focal Bathys', '森海旗舰HD800S', '原声'];
  assert(bundledPresets.every((name) => defaults.profiles.some((item) => item.name === name)), 'bundled desktop presets are incomplete');
  assert(defaults.balance.every((value) => value === 0) && defaults.hearing.every((value) => value === 0)
    && defaults.hearingByEar.flat().every((value) => value === 0), 'desktop default ear settings must be zero');
  for (const name of bundledPresets) assert(mobileBridge.includes(`"name": "${name}"`), `mobile bundled preset is missing: ${name}`);
  const migrated = normalizeSettings({
    profiles: [{ id: 'mobile-dao2', name: '大奥2', eq: [], mode: 'custom', spatial: {} }],
    presetPackVersion: 1,
  });
  assert(bundledPresets.every((name) => migrated.profiles.some((item) => item.name === name)), 'legacy settings migration must restore bundled presets');
  assert(migrated.balance.every((value) => value === 0) && migrated.hearingByEar.flat().every((value) => value === 0), 'migrated ear settings must be zero');
  const removed = normalizeSettings({ ...migrated, profiles: migrated.profiles.filter((item) => item.name !== '大奥1') });
  assert(!removed.profiles.some((item) => item.name === '大奥1'), 'removed preset must stay removed after migration');

  const hrtfData = await import('../hrtf.cjs').then(({ loadSofa }) => loadSofa(path.resolve('assets/default-hrtf.sofa'), 30, 0));
  assert(hrtfData.compensation?.length === 12, 'HRTF compensation bands missing');
  assert(hrtfData.compensation.every((band) => Math.abs(band.gain) <= 2.5 && band.q === 0.7), 'HRTF compensation is outside safe bounds');
  for (const [left, right] of [[0, 1], [2, 3]]) {
    const energy = hrtfData.impulses[left].reduce((sum, value) => sum + value * value, 0)
      + hrtfData.impulses[right].reduce((sum, value) => sum + value * value, 0);
    assert(Math.abs(energy - 1.6) < 0.02, `HRTF pair energy is not calibrated: ${energy}`);
  }

  console.log('portable soundstage regression checks passed');
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
