const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { loadSofa } = require('./hrtf.cjs');

const run = promisify(execFile);
const includeName = 'soundstage-controls.txt';
const disabled = '# Soundstage disabled\r\n';
const roomRates = [32000, 44100, 48000, 88200, 96000, 176400, 192000, 352800, 384000];
const round = (value) => String(Number(value.toFixed(5)));
const balanceFrequencies = [250, 500, 1000, 2000, 4000, 8000];
const builtinHrtfFiles = {
  'sadie-ii-d1-ku100': 'default-hrtf.sofa',
  'sadie-ii-d2-kemar': 'sadie-ii-d2-kemar.sofa',
  generic: 'generic-hrtf.sofa',
};

function resolveBuiltinHrtf(profile) {
  const preset = profile?.spatial?.hrtf?.preset;
  const filename = builtinHrtfFiles[preset];
  if (!filename) return profile;
  const hrtf = profile.spatial.hrtf;
  const expected = path.join(__dirname, 'assets', filename);
  if (hrtf.path === expected) return profile;
  return { ...profile, spatial: { ...profile.spatial, hrtf: { ...hrtf, path: expected } } };
}

function wav(rate, channels) {
  const size = channels[0].length * channels.length * 4;
  const result = Buffer.alloc(44 + size);
  result.write('RIFF');
  result.writeUInt32LE(size + 36, 4);
  result.write('WAVEfmt ', 8);
  result.writeUInt32LE(16, 16);
  result.writeUInt16LE(3, 20);
  result.writeUInt16LE(channels.length, 22);
  result.writeUInt32LE(rate, 24);
  result.writeUInt32LE(rate * channels.length * 4, 28);
  result.writeUInt16LE(channels.length * 4, 32);
  result.writeUInt16LE(32, 34);
  result.write('data', 36);
  result.writeUInt32LE(size, 40);
  for (let i = 0; i < channels[0].length; i++) {
    for (const [channel, data] of channels.entries()) {
      result.writeFloatLE(data[i], 44 + (i * channels.length + channel) * 4);
    }
  }
  return result;
}

function resampleImpulse(input, sourceRate, targetRate) {
  if (sourceRate === targetRate) return Float32Array.from(input);
  const length = Math.max(1, Math.round(input.length * targetRate / sourceRate));
  const output = new Float32Array(length);
  for (let index = 0; index < length; index++) {
    const position = index * (input.length - 1) / Math.max(1, length - 1);
    const lower = Math.floor(position);
    const upper = Math.min(input.length - 1, lower + 1);
    const mix = position - lower;
    output[index] = input[lower] * (1 - mix) + input[upper] * mix;
  }
  return output;
}

function renderConfig(profile, balanceGains, previewGain, dsp) {
  const { width, room, itdMs, ild, crossfeed, sideGainDb, hrtf } = dsp.spaceAmounts(profile);
  const filter = (type, hz, gain, q) => `Filter: ON ${type} Fc ${hz} Hz Gain ${round(gain)} dB${q ? ` Q ${round(q)}` : ''}`;
  const lines = ['# Managed by Soundstage', 'Stage: post-mix', 'If: inputChannelCount == 2', 'Channel: L R'];
  lines.push(`Preamp: ${round(dsp.safetyGain(profile.eq, width, room) + previewGain)} dB`);
  for (const band of profile.eq) {
    if (!band.gain) continue;
    lines.push(`If: sampleRate > ${band.hz * 2}`, filter('PK', band.hz, band.gain, band.q), 'EndIf:');
  }
  // The Equalizer APO parser evaluates multi-channel Copy assignments
  // sequentially. The former width matrix could therefore collapse one side.
  // Keep system playback stereo-safe until a dedicated channel-safe matrix is used.
  if (room > 0) {
    lines.push('Copy: SSTDL=L', 'Copy: SSTDR=R', 'Copy: SSTXL=R', 'Copy: SSTXR=L');
    roomRates.forEach((rate, index) => {
      lines.push(`${index ? 'ElseIf' : 'If'}: sampleRate == ${rate}`,
        'Channel: SSTDL SSTDR', `Convolution: soundstage-room-direct-${rate}.wav`,
        'Channel: SSTXL SSTXR', `Convolution: soundstage-room-cross-${rate}.wav`);
    });
    lines.push('Else:', 'Channel: SSTDL SSTDR', 'Preamp: -2.384 dB',
      'Channel: SSTXL SSTXR', 'Delay: 0.33 ms', 'Filter: ON LPQ Fc 2100 Hz Q 0.70711', 'Preamp: -9.119 dB',
      'EndIf:',
      `Copy: L=${round(1 - room)}*L+${round(room)}*SSTDL+${round(room * crossfeed)}*SSTXL R=${round(1 - room)}*R+${round(room)}*SSTDR+${round(room * crossfeed)}*SSTXR`);
  }
  if (hrtf?.enabled && hrtf.path && hrtf.mix > 0) {
    const mix = Math.min(1, Math.max(0, hrtf.mix));
    lines.push('Copy: HRTFLL=L', 'Copy: HRTFLR=L', 'Copy: HRTFRL=R', 'Copy: HRTFRR=R');
    roomRates.forEach((rate, index) => {
      lines.push(`${index ? 'ElseIf' : 'If'}: sampleRate == ${rate}`,
        'Channel: HRTFLL HRTFLR', `Convolution: soundstage-hrtf-left-${rate}.wav`,
        'Channel: HRTFRL HRTFRR', `Convolution: soundstage-hrtf-right-${rate}.wav`);
    });
    lines.push('Else:', 'Channel: HRTFLL HRTFLR',
      'Convolution: soundstage-hrtf-left-48000.wav',
      'Channel: HRTFRL HRTFRR', 'Convolution: soundstage-hrtf-right-48000.wav',
      'EndIf:');
    if (Array.isArray(hrtf.compensation)) {
      for (const band of hrtf.compensation) {
        if (!band?.gain) continue;
        lines.push('Channel: HRTFLL HRTFLR', filter('PK', band.hz, band.gain, band.q ?? 0.7),
          'Channel: HRTFRL HRTFRR', filter('PK', band.hz, band.gain, band.q ?? 0.7));
      }
    }
    lines.push('Channel: L R',
      `Copy: L=${round(1 - mix)}*L+${round(mix)}*HRTFLL+${round(mix)}*HRTFRL R=${round(1 - mix)}*R+${round(mix)}*HRTFLR+${round(mix)}*HRTFRR`);
  }
  if (sideGainDb) {
    const sideGain = 10 ** (sideGainDb / 20);
    const left = round((1 + sideGain) / 2);
    const rightValue = (1 - sideGain) / 2;
    const right = round(rightValue);
    const leftRight = rightValue >= 0 ? `+${right}*R` : `-${round(Math.abs(rightValue))}*R`;
    const rightLeft = rightValue >= 0 ? `${right}*L` : `-${round(Math.abs(rightValue))}*L`;
    lines.push('Channel: L R',
      `Copy: L=${left}*L${leftRight} R=${rightLeft}+${left}*R`);
  }
  if (ild.some(Boolean)) {
    for (const [index, ear] of ['L', 'R'].entries()) {
      const gains = ild.map((value) => (index === 0 ? value : -value));
      lines.push(`Channel: ${ear}`);
      [['LS', 250], ['PK', 1500], ['HS', 6000]].forEach(([type, frequency], band) => {
        if (gains[band]) lines.push(filter(type, frequency, gains[band], type === 'PK' ? 1 : undefined));
      });
    }
  }
  if (itdMs) {
    if (itdMs < 0) lines.push('Channel: L', `Delay: ${round(-itdMs)} ms`);
    if (itdMs > 0) lines.push('Channel: R', `Delay: ${round(itdMs)} ms`);
  }
  for (const [index, ear] of ['L', 'R'].entries()) {
    const gains = index === 0 ? balanceGains : balanceGains.map((gain) => -gain);
    if (!gains.some(Boolean)) continue;
    lines.push(`Channel: ${ear}`);
    balanceFrequencies.forEach((frequency, band) => {
      if (!gains[band]) return;
      const type = band === 0 ? 'LS' : band === balanceFrequencies.length - 1 ? 'HS' : 'PK';
      const q = type === 'PK' ? (frequency === 1000 ? 0.65 : 1) : undefined;
      lines.push(filter(type, frequency, gains[band], q));
    });
  }
  lines.push('Channel: all', 'EndIf:', '');
  return lines.join('\r\n');
}

async function locateInstallation() {
  if (process.env.SOUNDSTAGE_APO_DIR) {
    return { config: path.resolve(process.env.SOUNDSTAGE_APO_DIR) };
  }
  const command = [
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
    "$apo = Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\EqualizerAPO' -ErrorAction SilentlyContinue",
    'if ($apo) { @{config=$apo.ConfigPath; install=$apo.InstallPath} | ConvertTo-Json -Compress }',
  ].join('\n');
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true,
      timeout: 6000,
    });
    const entry = JSON.parse(stdout.trim());
    if (entry.config && path.isAbsolute(entry.config)) return entry;
    if (entry.install && path.isAbsolute(entry.install)) return { ...entry, config: path.join(entry.install, 'config') };
  } catch {
    // A missing registry value is normal before Equalizer APO is installed.
  }
  const install = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'EqualizerAPO');
  return { install, config: path.join(install, 'config') };
}

class SystemAudio {
  constructor(dsp) {
    this.dsp = dsp;
    this.connected = false;
  }

  async detect() {
    this.installation = await locateInstallation();
    try {
      await fs.access(this.rootConfig);
      this.installed = true;
    } catch {
      this.installed = false;
    }
    return this.status();
  }

  status() {
    return { installed: Boolean(this.installed), connected: this.connected };
  }

  get rootConfig() {
    return path.join(this.installation.config, 'config.txt');
  }

  get managedFile() {
    return path.join(this.installation.config, includeName);
  }

  async selector() {
    if (!this.installation?.install) return null;
    for (const name of ['DeviceSelector.exe', 'Configurator.exe']) {
      const file = path.join(this.installation.install, name);
      try {
        await fs.access(file);
        return file;
      } catch {
        // Older installs use Configurator.exe.
      }
    }
    return null;
  }

  async connect() {
    if (!this.installed) await this.detect();
    if (!this.installed) throw new Error('请先安装 Equalizer APO。');

    await this.write(disabled);
    const root = await fs.readFile(this.rootConfig, 'utf8');
    if (!/^\s*Include:\s*soundstage-controls\.txt\s*$/im.test(root)) {
      await fs.appendFile(this.rootConfig, `\r\n# Soundstage\r\nDevice: all\r\nInclude: ${includeName}\r\n`, 'utf8');
    }
    this.connected = true;
    return this.status();
  }

  async apply(profile, balanceGains, previewGain) {
    if (!this.connected) return;
    const resolvedProfile = resolveBuiltinHrtf(profile);
    const { room, hrtf } = this.dsp.spaceAmounts(resolvedProfile);
    const impulseKey = JSON.stringify(resolvedProfile.spatial ?? { mode: resolvedProfile.mode, amount: resolvedProfile.amount });
    if (room > 0 && (!this.impulsesReady || this.impulsesKey !== impulseKey)) {
      for (const rate of roomRates) {
        const impulses = [
          ['direct', [this.dsp.roomImpulse(rate, false, false, resolvedProfile.spatial), this.dsp.roomImpulse(rate, false, true, resolvedProfile.spatial)]],
          ['cross', [this.dsp.roomImpulse(rate, true, false, resolvedProfile.spatial), this.dsp.roomImpulse(rate, true, true, resolvedProfile.spatial)]],
        ];
        for (const [name, channels] of impulses) {
          const file = path.join(this.installation.config, `soundstage-room-${name}-${rate}.wav`);
          await fs.writeFile(file, wav(rate, channels));
        }
      }
      this.impulsesReady = true;
      this.impulsesKey = impulseKey;
    }
    if (hrtf?.enabled && hrtf.path && hrtf.mix > 0) {
      const hrtfKey = JSON.stringify({ path: hrtf.path, azimuthDeg: hrtf.azimuthDeg, elevationDeg: hrtf.elevationDeg, mix: hrtf.mix });
      if (!this.hrtfReady || this.hrtfKey !== hrtfKey) {
        const data = await loadSofa(hrtf.path, hrtf.azimuthDeg, hrtf.elevationDeg, hrtf.mix);
        for (const rate of roomRates) {
          const impulses = data.impulses.map((impulse) => resampleImpulse(impulse, data.sampleRate, rate));
          await fs.writeFile(path.join(this.installation.config, `soundstage-hrtf-left-${rate}.wav`),
            wav(rate, [impulses[0], impulses[1]]));
          await fs.writeFile(path.join(this.installation.config, `soundstage-hrtf-right-${rate}.wav`),
            wav(rate, [impulses[2], impulses[3]]));
        }
        this.hrtfReady = true;
        this.hrtfKey = hrtfKey;
        this.hrtfCompensation = data.compensation;
      }
      resolvedProfile.spatial.hrtf.compensation = this.hrtfCompensation;
    }
    await this.write(renderConfig(resolvedProfile, balanceGains, previewGain, this.dsp));
  }

  async disconnect() {
    if (this.connected) await this.write(disabled);
    this.connected = false;
    return this.status();
  }

  async write(text) {
    const file = this.managedFile;
    if (text === this.written && await fs.access(file).then(() => true, () => false)) return;
    const temporary = `${file}.${process.pid}.tmp`;
    await fs.writeFile(temporary, text, 'utf8');
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(temporary, file);
        break;
      } catch (error) {
        if (attempt === 3 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
      }
    }
    this.written = text;
  }
}

module.exports = { SystemAudio, renderConfig };
