import { AudioEngine } from './audio.mjs';
import { balanceFrequencies, balanceGain, beginFrequency, effectiveBalanceGains, finishBalance, recordSweepSample,
  recordThresholdResponse, startBalance, sweepRange, testFrequencies, thresholdMaxLevel, thresholdMinLevel, toneDuration } from './balance.mjs';
import { eqCurve } from './dsp.mjs';
import { bounded, eqChoice, frequencies, frequencyRange, maxBalanceGain, modes, neutralEQ, normalizeSettings } from './model.mjs';

const element = (id) => document.getElementById(id);
const audio = element('audio');
const engine = new AudioEngine(audio, showReading);
const wizard = element('wizard');
const names = element('name-dialog');
const compareDialog = element('compare-dialog');
const demoTrack = { title: '内置试听', url: window.mobileSoundstage ? 'assets/demo.wav' : '/tracks/demo' };
const excerptLength = 6;
const eqGains = [0, 5, -10];
const guideEqIndexes = Object.freeze([0, 2, 3, 4, 6, 7, 9, 11]);
const eqAuditionTitles = Object.freeze([
  'Tuxedo - Do It',
  'Jacob Tillberg - Heartless',
  'Adele - Hello',
  'Ed Sheeran - What Do I Know',
  'Hiroyuki Sawano - A Letter',
  'IU - Blueming',
  'SawanoHiroyuki[nZk],瑞葵(mizuki) - Avid',
  '宇多田ヒカル - One Last Kiss',
]);
const spaceModes = Object.keys(modes);
const seekFade = 0.028;
let testTrack = demoTrack;
let testStart = 0;
let choosingTestSong = false;
let settings;
let guide;
let balancePlayback;
let playbackRequest;
let seekTimer;
let seekPreview = null;
let seekShouldResume;
let auditionFrame;
let comparison = { reference: null, normal: null, result: null, working: false };
let thresholdRampTimer;
let thresholdAbort;
let thresholdSegmentTimer;
let thresholdCountdownTimer;
let bypass = false;
let noticeTimer;
let saveTimer;
let naming;
let systemStatus = { installed: false, connected: false };
let systemBusy = false;
let systemError = '';
let comparisonNeutral = false;
let comparisonRunId = 0;
let pendingAudio;
let sendingAudio;
let systemRenderRevision = 0;
let hearingSamples = [];
let hrtfLoadToken = 0;
const lastSpatialMode = new Map();
const currentGuideEqIndex = () => guide?.eqBandIndexes?.[guide.band] ?? guide?.band ?? 0;
function defaultGuideSample() { return hearingSamples.find((item) => item.title === 'Tuxedo - Do It') ?? hearingSamples[0] ?? null; }
function eqGuideSample() {
  const title = eqAuditionTitles[guide?.band] ?? eqAuditionTitles[0];
  return hearingSamples.find((item) => item.title === title) ?? defaultGuideSample();
}
function applyGuideSample(sample) {
  if (!sample) return false;
  guide.sample = sample; guide.coverUrl = sample.coverUrl || ''; guide.clipEnd = sample.end; testTrack = sample; testStart = sample.start;
  audio.pause(); audio.src = sample.url; engine.resetMeter(); return true;
}

try {
  const loaded = await window.desktop.loadSettings();
  settings = normalizeSettings(loaded);
  if (loaded?.balanceVersion !== 4 || loaded?.hearingVersion !== 4 || loaded?.presetPackVersion !== 2) void window.desktop.saveSettings(settings);
} catch {
  settings = normalizeSettings();
  showNotice('读取设置失败，已加载默认方案');
}
try {
  hearingSamples = await window.desktop.listSampleTracks();
} catch {
  hearingSamples = [];
}

const profile = () => settings.profiles.find((item) => item.id === settings.active);
const bandLabel = (hz) => hz >= 1000 ? `${hz / 1000}k` : String(hz);
const signed = (number) => number > 0 ? `+${number}` : String(number);

function showNotice(message) {
  const notice = element(wizard.open ? 'wizard-notice' : 'notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 2800);
}

function compareTrackTitle(track) {
  return track?.title || '未选择';
}

function renderComparison() {
  const groups = element('compare-groups');
  groups.replaceChildren(...comparison.groups.map((group, index) => {
    const card = document.createElement('section');
    card.className = 'compare-group';
    const heading = document.createElement('div');
    heading.className = 'compare-group-heading';
    const title = document.createElement('strong');
    title.textContent = `第 ${index + 1} 组`;
    heading.append(title);
    if (comparison.groups.length > 1) {
      const remove = button('移除本组', 'button quiet', () => {
        comparison.groups.splice(index, 1);
        comparison.result = null;
        renderComparison();
      });
      heading.append(remove);
    }
    card.append(heading);
    const files = document.createElement('div');
    files.className = 'compare-files';
    for (const [role, label] of [['reference', '云视听参考音源'], ['normal', '普通音源']]) {
      const file = document.createElement('div');
      file.className = 'compare-file compare-dropzone';
      const name = document.createElement('span');
      name.textContent = `${label} · ${compareTrackTitle(group[role])}`;
      const hint = document.createElement('small');
      hint.className = 'compare-drop-hint';
      hint.textContent = '也可以把音频、视频或 ZIP、RAR、7Z 拖到这里';
      const select = button('选择文件', 'button secondary', () => void chooseComparisonFiles(index, role));
      file.addEventListener('dragover', (event) => {
        event.preventDefault();
        file.dataset.dragging = 'true';
      });
      file.addEventListener('dragleave', () => { delete file.dataset.dragging; });
      file.addEventListener('drop', (event) => {
        event.preventDefault();
        delete file.dataset.dragging;
        const dropped = event.dataTransfer?.files?.[0];
        const filePath = dropped ? window.desktop.getDroppedFilePath(dropped) : '';
        if (!filePath) return;
        if (/\.(zip|rar|7z)$/iu.test(filePath)) void importComparisonZip(role, filePath);
        else void registerDroppedComparisonFile(index, role, filePath);
      });
      file.append(Object.assign(document.createElement('strong'), { textContent: label }), name, hint, select);
      files.append(file);
    }
    card.append(files);
    const timing = document.createElement('div');
    timing.className = 'compare-group-timing';
    for (const [key, label] of [['referenceStart', '参考起点（秒）'], ['normalStart', '普通起点（秒）']]) {
      const field = document.createElement('label');
      field.textContent = label;
      const input = document.createElement('input');
      input.type = 'number'; input.min = 0; input.step = 0.01; input.value = group[key];
      input.onchange = () => { group[key] = Math.max(0, Number(input.value) || 0); comparison.result = null; };
      field.append(input); timing.append(field);
    }
    card.append(timing);
    return card;
  }));
  const completeGroups = comparison.groups.filter((group) => group.reference && group.normal);
  element('compare-analyze').disabled = completeGroups.length === 0
    || completeGroups.length !== comparison.groups.length || comparison.working;
  const zipSummary = comparison.zipReference.length || comparison.zipNormal.length
    ? `压缩包：参考 ${comparison.zipReference.length} 个，普通 ${comparison.zipNormal.length} 个。`
      + (comparison.matchInfo
        ? `已匹配 ${comparison.matchInfo.filter((item) => item.normal).length} 个（完全匹配 ${comparison.matchInfo.filter((item) => item.type === 'exact').length} 个，名称包含匹配 ${comparison.matchInfo.filter((item) => item.type === 'partial').length} 个）`
        : '等待另一组 ZIP。')
    : '';
  element('compare-status').textContent = comparison.working
    ? '正在匹配响度、对齐音乐轴并分析频响…'
    : comparison.result ? '已完成响度匹配和音乐轴对齐。'
      : zipSummary || (completeGroups.length ? `已准备 ${completeGroups.length} 组，组间独立分析。`
        : '请为每一组各选择一份参考音源和一份普通音源。');
  const preview = element('compare-match-preview');
  if (preview) {
    if (comparison.matchInfo) {
      const lines = comparison.matchInfo.map((item) => item.normal
        ? `✓ ${item.reference.title}  →  ${item.normal.title}（${item.type === 'exact' ? '完全匹配' : '名称包含匹配'}）`
        : `? ${item.reference.title}  →  未找到对应普通音源`);
      for (const item of comparison.unmatchedNormals ?? []) lines.push(`? ${item.title}  →  未找到对应参考音源`);
      preview.textContent = lines.join('\n');
    } else if (comparison.zipReference.length || comparison.zipNormal.length) {
      preview.textContent = '匹配规则：先比较规范化名称，名称相同为完全匹配；否则允许较长名称包含较短名称。不会按音频内容自动猜测歌曲。';
    } else {
      preview.textContent = '';
    }
  }
  if (!comparison.result) {
    element('compare-result').hidden = true;
    element('compare-apply').hidden = true;
    element('compare-save').hidden = true;
    element('compare-include-eq').hidden = true;
    element('compare-include-hrtf').hidden = true;
    return;
  }
  const result = comparison.result;
  const resultBox = element('compare-result');
  resultBox.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = '分析出的候选方案';
  const summary = document.createElement('p');
  const mode = modes[result.mode];
  summary.textContent = `建议：${mode.label}，已独立分析 ${result.groupResults.length} 组，其中 ${result.reliableGroups ?? result.groupResults.length} 组用于稳健汇总参考声场参数。左右耳平衡与听力补偿未参与本次声场分析。`;
  resultBox.append(heading, summary);
  const spatial = document.createElement('div');
  spatial.className = 'compare-spatial-controls';
  for (const [key, label] of [['width', '声场宽度'], ['room', '早期反射']]) {
    const field = document.createElement('label');
    const percent = Math.round(result.spatial[key] * 100);
    field.textContent = `${label} ${percent > 0 ? '+' : ''}${percent}%`;
    const input = document.createElement('input');
    input.type = 'range'; input.min = key === 'width' ? -100 : 0; input.max = 100; input.step = 1; input.value = Math.round(result.spatial[key] * 100);
    input.oninput = () => { result.spatial[key] = Number(input.value) / 100; field.firstChild.textContent = `${label} ${input.value > 0 ? '+' : ''}${input.value}%`; };
    field.append(input); spatial.append(field);
  }
  const detail = document.createElement('p');
  detail.textContent = `自动判定参数：${result.spatial.used?.join('、') || '没有达到稳定阈值'}。ITD ${result.spatial.itdMs.toFixed(2)} ms，低/中/高频 ILD ${result.spatial.ild.map((value) => value.toFixed(1)).join(' / ')} dB，早期反射延迟 ${result.spatial.reflectionDelayMs.toFixed(1)} ms，反射增益 ${result.spatial.reflectionGain.toFixed(3)}。`;
  resultBox.append(detail);
  resultBox.append(spatial);
  const table = document.createElement('div');
  table.className = 'compare-eq';
  for (const band of result.eq) {
    const row = document.createElement('span');
    row.textContent = `${band.hz >= 1000 ? `${band.hz / 1000}k` : band.hz} Hz`;
    const value = document.createElement('strong');
    value.textContent = `${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)} dB`;
    table.append(row, value);
  }
  const field = document.createElement('p');
  field.textContent = result.groupResults.map((item, index) =>
    `第 ${index + 1} 组：自动偏移 ${item.alignmentOffset >= 0 ? '+' : ''}${item.alignmentOffset.toFixed(2)} 秒，音量差 ${item.levelDifference.toFixed(1)} dB${result.reliableGroupIndexes?.includes(index) ? '' : '，未纳入汇总'}`).join('；');
  resultBox.append(table, field);
  const hrtfBox = document.createElement('div');
  hrtfBox.className = 'compare-hrtf-controls';
  const hrtfHead = document.createElement('div');
  hrtfHead.className = 'compare-hrtf-head';
  const hrtfTitle = document.createElement('strong'); hrtfTitle.textContent = 'HRTF 参数';
  const hrtfFile = document.createElement('span'); hrtfFile.textContent = comparison.hrtf?.name || '未选择 HRTF';
  const hrtfButton = button('使用 SADIE II KU100', 'button secondary', async () => {
    const selected = await window.desktop.hrtfPreset('sadie-ii-d1-ku100');
    comparison.hrtf = { ...(comparison.hrtf ?? {}), ...selected, name: 'SADIE II KU100', enabled: true,
      azimuthDeg: comparison.hrtf?.azimuthDeg ?? 30, elevationDeg: comparison.hrtf?.elevationDeg ?? 0,
      mix: comparison.hrtf?.mix ?? 0.85 };
    renderComparison();
  });
  hrtfHead.append(hrtfTitle, hrtfFile, hrtfButton); hrtfBox.append(hrtfHead);
  const hrtfSettings = comparison.hrtf ?? { azimuthDeg: 30, elevationDeg: 0, mix: 0.85 };
  for (const [key, label, min, max, step, format] of [
    ['azimuthDeg', '水平角度', 0, 90, 1, (value) => `${Math.round(value)}°`],
    ['elevationDeg', '垂直角度', -45, 90, 1, (value) => `${Math.round(value)}°`],
    ['mix', '混合比例', 0, 100, 1, (value) => `${Math.round(value * 100)}%`],
  ]) {
    const row = document.createElement('label');
    const name = document.createElement('span'); name.textContent = label;
    const output = document.createElement('output');
    const input = document.createElement('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step;
    const value = key === 'mix' ? Math.round((hrtfSettings[key] ?? 0.85) * 100) : hrtfSettings[key] ?? (key === 'azimuthDeg' ? 30 : 0);
    input.value = value; output.textContent = format(key === 'mix' ? value / 100 : value);
    input.oninput = () => {
      comparison.hrtf ??= { enabled: true };
      comparison.hrtf[key] = key === 'mix' ? Number(input.value) / 100 : Number(input.value);
      output.textContent = format(comparison.hrtf[key]);
    };
    row.append(name, output, input); hrtfBox.append(row);
  }
  resultBox.append(hrtfBox);
  resultBox.hidden = false;
  element('compare-apply').hidden = false;
  element('compare-save').hidden = false;
  element('compare-include-eq').hidden = false;
  element('compare-include-hrtf').hidden = false;
  element('compare-include-hrtf').querySelector('input').checked = Boolean(comparison.hrtf?.path);
}

async function suspendComparisonSystem() {
  // Reference analysis decodes the two files offline. The current APO chain
  // must stay untouched so an interrupted dialog cannot leave system audio off.
  activeSound();
}

async function restoreComparisonSystem() {
  activeSound();
}

async function openComparison() {
  comparisonNeutral = true;
  comparisonRunId += 1;
  comparison = { groups: [{ reference: null, normal: null, referenceStart: 0, normalStart: 0 }],
    zipReference: [], zipNormal: [], matchInfo: null, unmatchedNormals: [], result: null, working: false,
    hrtf: { enabled: false, path: '', name: '', azimuthDeg: 30, elevationDeg: 0, mix: 0.85 } };
  element('compare-seconds').value = 30;
  element('compare-segments').value = 3;
  element('compare-full-track').checked = true;
  element('compare-seconds').disabled = true;
  element('compare-segments').disabled = true;
  element('compare-auto-align').checked = true;
  renderComparison();
  compareDialog.showModal();
  await suspendComparisonSystem();
}

async function importComparisonZip(role, filePath = '') {
  try {
    const files = filePath
      ? await window.desktop.importCompareZipFile(role, filePath)
      : await window.desktop.importCompareZip(role);
    if (!files?.length) return;
    comparison[role === 'reference' ? 'zipReference' : 'zipNormal'] = files;
    matchZipGroups();
    renderComparison();
  } catch (error) {
    const message = error?.message || '未知错误';
    element('compare-status').textContent = message.startsWith('压缩包') || message.startsWith('无法') || message.startsWith('请选择')
      ? message : `压缩包导入失败：${message}`;
  }
}

function matchZipGroups() {
  const references = comparison.zipReference;
  const normals = comparison.zipNormal;
  if (!references.length || !normals.length) return;
  const used = new Set();
  const matchInfo = [];
  const groups = references.map((reference) => {
    const exact = normals.find((normal, index) => !used.has(index) && normal.key === reference.key);
    const partial = exact ?? normals
      .map((normal, index) => ({ normal, index }))
      .filter(({ index, normal }) => !used.has(index) && reference.key.length >= 3 && normal.key.length >= 3
        && (normal.key.includes(reference.key) || reference.key.includes(normal.key)))
      .sort((left, right) => Math.abs(left.normal.key.length - reference.key.length)
        - Math.abs(right.normal.key.length - reference.key.length))[0]?.normal;
    const normalIndex = normals.indexOf(partial);
    if (normalIndex >= 0) used.add(normalIndex);
    matchInfo.push({ reference, normal: partial ?? null, type: exact ? 'exact' : partial ? 'partial' : 'unmatched' });
    return { reference, normal: partial ?? null, referenceStart: 0, normalStart: 0 };
  });
  const unmatchedNormals = normals.filter((normal, index) => !used.has(index));
  normals.forEach((normal, index) => {
    if (!used.has(index)) groups.push({ reference: null, normal, referenceStart: 0, normalStart: 0 });
  });
  comparison.groups = groups;
  comparison.matchInfo = matchInfo;
  comparison.unmatchedNormals = unmatchedNormals;
  comparison.result = null;
}

async function chooseComparisonFiles(groupIndex, role) {
  try {
    const tracks = await window.desktop.openCompare(role);
    if (!tracks) return;
    comparison.groups[groupIndex][role] = tracks;
    comparison.result = null;
    renderComparison();
  } catch {
    element('compare-status').textContent = '选择音源失败，请重试。';
  }
}

async function registerDroppedComparisonFile(groupIndex, role, filePath) {
  try {
    const track = await window.desktop.registerCompareFile(role, filePath);
    if (!track) return;
    comparison.groups[groupIndex][role] = track;
    comparison.result = null;
    renderComparison();
  } catch {
    element('compare-status').textContent = '拖入的文件格式不受支持。';
  }
}

async function analyzeComparison() {
  if (comparison.working || comparison.groups.some((group) => !group.reference || !group.normal)) return;
  await suspendComparisonSystem();
  const runId = comparisonRunId;
    const fullTrack = element('compare-full-track').checked;
    const seconds = fullTrack ? 0 : bounded(Number(element('compare-seconds').value), 30, 180, 30);
    const segments = fullTrack ? 1 : Math.round(bounded(Number(element('compare-segments').value), 1, 8, 3));
  comparison.working = true;
  renderComparison();
  try {
    const groupResults = [];
    for (const group of comparison.groups) {
      groupResults.push(await engine.analyzeReference(
        group.reference.url, group.normal.url, group.referenceStart, group.normalStart, seconds,
        element('compare-auto-align').checked, segments,
      ));
    }
    if (runId === comparisonRunId) comparison.result = combineComparisonResults(groupResults);
  } catch {
    comparison.result = null;
    element('compare-status').textContent = '分析失败。请确认两份文件可播放，并选择同一首歌的相同小节。';
  } finally {
    comparison.working = false;
    renderComparison();
  }
}

function combineComparisonResults(groupResults) {
  const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
  const median = (values, fallback = 0) => {
    const clean = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!clean.length) return fallback;
    const middle = Math.floor(clean.length / 2);
    return clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
  };
  const reliableGroupIndexes = groupResults.map((result, index) => ({ result, index }))
    .filter(({ result }) => result.alignmentConfidence === null
      || (result.alignmentConfidence >= 0.45 && Math.abs(result.alignmentOffset) <= 2))
    .map(({ index }) => index);
  const reliable = groupResults.filter((_, index) => reliableGroupIndexes.includes(index));
  const samples = reliable.length ? reliable : groupResults;
  const eq = samples[0].eq.map((band, index) => ({
    ...band, gain: Number(median(samples.map((result) => result.eq[index].gain)).toFixed(1)),
  }));
  const targetCorrelation = median(samples.map((result) => result.target.correlation));
  const sourceCorrelation = median(samples.map((result) => result.source.correlation));
  const targetSide = median(samples.map((result) => result.target.sideDb));
  const sourceSide = median(samples.map((result) => result.source.sideDb));
  const widthDelta = finite(targetSide - sourceSide);
  const correlationDelta = finite(targetCorrelation - sourceCorrelation);
  const sideCorrection = Math.max(0, finite(sourceSide - targetSide));
  const spatial = {
    width: Math.max(-1, Math.min(1, finite(widthDelta / 8))),
    room: Math.max(0, Math.min(0.6, finite(correlationDelta / 0.5))),
    crossfeed: Math.max(0, Math.min(1, finite(sideCorrection / 3))),
    crossfeedDelayMs: 0.33,
    headShadowHz: 2200,
    sideGainDb: 0,
  };
  const amount = Math.max(Math.abs(spatial.width), spatial.room);
  // The user's global balance already corrects channel differences. Keep
  // direct interaural level and time changes out of reference-derived plans.
  spatial.itdMs = 0;
  spatial.ild = [0, 0, 0];
  spatial.reflectionDelayMs = finite(median(samples.map((result) => finite(result.spatial.reflectionDelayMs, 6.4))), 6.4);
  spatial.reflectionGain = finite(median(samples.map((result) => finite(result.spatial.reflectionGain))), 0);
  spatial.used = [...new Set(samples.flatMap((result) => result.spatial.used ?? []))];
  return {
    groupResults, reliableGroups: samples.length, reliableGroupIndexes, eq, mode: 'custom', amount: Number(amount.toFixed(2)), spatial,
    target: { correlation: targetCorrelation, sideDb: targetSide },
    source: { correlation: sourceCorrelation, sideDb: sourceSide },
  };
}

function comparisonProfile(includeEq = true, includeHrtf = false) {
  if (!comparison.result) return null;
  return { eq: includeEq ? structuredClone(comparison.result.eq) : structuredClone(profile().eq), mode: 'custom', amount: comparison.result.amount,
    spatial: { ...structuredClone(comparison.result.spatial), hrtf: includeHrtf && comparison.hrtf?.path
      ? structuredClone({ ...comparison.hrtf, enabled: true }) : { enabled: false, path: '', name: '', azimuthDeg: 30, elevationDeg: 0, mix: 0.85 } } };
}

function applyComparison(saveAs) {
  const candidate = comparisonProfile(element('compare-include-eq').querySelector('input').checked,
    element('compare-include-hrtf').querySelector('input').checked);
  if (!candidate) return;
  if (saveAs) {
    const entry = { ...candidate, id: crypto.randomUUID(), name: '云视听匹配' };
    settings.profiles.push(entry);
    settings.active = entry.id;
  } else {
    Object.assign(profile(), candidate);
  }
  compareDialog.close();
  refresh();
  void loadHrtfProfile();
  activeSound();
  save();
  showNotice(saveAs ? '已另存为云视听匹配方案' : '已应用参考分析方案');
}

function save(immediate = true) {
  clearTimeout(saveTimer);
  const commit = () => window.desktop.saveSettings(settings)
    .catch(() => showNotice('本次设置写入失败，请重试'));
  if (immediate) void commit();
  else saveTimer = setTimeout(commit, 110);
}

function button(text, style, action) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = style;
  node.textContent = text;
  node.addEventListener('click', action);
  return node;
}

function describeSound() {
  const active = profile();
  let result = { profile: active, balance: settings.balance, balanceOverrides: settings.balanceOverrides, hearing: settings.hearing,
    hearingByEar: settings.hearingByEar, previewGain: 0 };
  if (comparisonNeutral) {
    result = { profile: { ...active, eq: neutralEQ(), mode: 'off' },
      balance: balanceFrequencies.map(() => 0), balanceOverrides: [],
      hearing: [0, 0, 0], hearingByEar: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], previewGain: 0 };
  } else if (guide?.phase === 'balance' && guide.calibration?.phase !== 'saved') {
    result = { ...result, profile: { ...active, eq: neutralEQ(), mode: 'off' },
      balance: balanceFrequencies.map(() => 0), balanceOverrides: [],
      hearing: [0, 0, 0], hearingByEar: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]] };
  } else if (guide?.phase === 'eq') {
    const choice = guide.choice ?? guide.preview;
    const candidate = guide.draft.eq.map((band, index) => index === currentGuideEqIndex() && choice !== null
      ? eqChoice(band, choice) : band);
    result = { profile: { ...guide.draft, eq: candidate, mode: 'off' },
      balance: balanceFrequencies.map(() => 0), balanceOverrides: [],
      hearingByEar: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]],
      previewGain: guide.audition ? guide.match?.[choice] ?? 0 : 0 };
  } else if (['space', 'save'].includes(guide?.phase)) {
    const mode = guide.audition ? guide.preview : guide.draft.mode;
    result = { ...result, profile: { ...guide.draft, mode }, balance: guide.balance,
      balanceOverrides: guide.balanceOverrides, hearingByEar: guide.hearingByEar };
  } else if (bypass) {
    result = { ...result, profile: { ...active, eq: neutralEQ(), mode: 'off' } };
  }
  return result;
}

function activeSound() {
  const render = describeSound();
  engine.apply(render.profile, effectiveBalanceGains(render), settings.volume, {
    previewGain: render.previewGain,
    hearing: render.hearing,
    hearingByEar: render.hearingByEar,
    passthrough: systemStatus.connected && !(wizard.open && guide?.phase === 'eq'),
  });
  if (systemStatus.connected && !comparisonNeutral && !(wizard.open && guide?.phase === 'eq')) {
    pendingAudio = { revision: ++systemRenderRevision, render: structuredClone(render) };
    sendingAudio ??= sendSystemAudio();
  }
  return sendingAudio;
}

async function sendSystemAudio() {
  try {
    while (pendingAudio && systemStatus.connected) {
      const request = pendingAudio;
      pendingAudio = null;
      if (request.revision !== systemRenderRevision) continue;
      await window.desktop.applySystem(request.render);
    }
    if (systemError) {
      systemError = '';
      displaySystem();
    }
  } catch {
    systemError = '更新系统音效失败，检查 Equalizer APO 的配置权限。';
    displaySystem();
  } finally {
    sendingAudio = null;
  }
}

function displaySystem() {
  const { installed, connected } = systemStatus;
  if (window.mobileSoundstage) {
    const supported = systemStatus.mobileSupported !== false;
    document.querySelector('.system-card h2')?.replaceChildren(document.createTextNode('手机系统音效'));
    element('system-status').textContent = connected
      ? '已接入 Android 全局音频效果，其他播放器的声音会经过当前方案。'
      : supported
        ? (systemStatus.reason || '开启后尝试处理其他播放器的系统输出，需要设备允许全局音频效果。')
        : '当前 Android 版本不支持全局音频效果。';
    element('system-status').closest('.system-card').dataset.connected = String(connected);
    element('system-install').hidden = true;
    element('system-device').hidden = true;
    element('system-refresh').hidden = true;
    element('system-toggle').hidden = !supported;
    element('system-toggle').disabled = systemBusy || !supported;
    element('system-toggle').textContent = connected ? '关闭手机系统音效' : '启用手机系统音效';
    element('meter-caption').textContent = connected
      ? '显示试听音频送入 Android 全局音频效果前的读数'
      : '显示手机端试听音频的处理结果';
    return;
  }
  const checking = systemBusy ? '正在检测或更新系统音效…' : '';
  element('system-status').textContent = systemError || checking || (connected
    ? '配置已连接。网易云等播放器通过已选输出设备播放时生效。'
    : installed
      ? '首次使用请先选当前耳机或音箱，再启用系统音效。'
      : '安装 Equalizer APO 后，可处理网易云等应用的声音。');
  element('system-status').closest('.system-card').dataset.connected = String(connected);
  element('system-install').hidden = installed || systemBusy;
  element('system-device').hidden = !installed;
  element('system-refresh').disabled = systemBusy;
  element('system-toggle').disabled = !installed || systemBusy;
  element('system-toggle').textContent = connected ? '关闭系统音效' : '启用系统音效';
  element('meter-caption').textContent = connected
    ? '显示试听音频送入 Windows 前的读数'
    : '显示试听音频的处理结果';
  if (wizard.open && ['eq', 'space'].includes(guide?.phase)) drawGuide();
  if (wizard.open && guide?.phase === 'balance') updateThresholdControls();
}

async function updateSystem(toggle = false) {
  if (systemBusy) return;
  systemBusy = true;
  systemError = '';
  displaySystem();
  try {
    if (toggle) {
      systemStatus = await window.desktop.toggleSystem(!systemStatus.connected);
      settings.systemEnabled = systemStatus.connected;
      save();
    } else {
      systemStatus = await window.desktop.systemStatus();
      if (settings.systemEnabled && systemStatus.installed && !systemStatus.connected) {
        systemStatus = await window.desktop.toggleSystem(true);
      }
    }
    await activeSound();
  } catch (error) {
    systemError = `无法连接系统音效：${error?.message || '未知错误'}`;
  } finally {
    systemBusy = false;
    displaySystem();
  }
}

function drawProfiles() {
  const list = element('profiles');
  list.replaceChildren(...settings.profiles.map((item) => {
    const row = button('', 'profile', () => {
      settings.active = item.id;
      bypass = false;
      refresh();
      void loadHrtfProfile();
      activeSound();
      save();
    });
    row.setAttribute('aria-pressed', String(item.id === settings.active));
    row.setAttribute('aria-label', item.name);
    row.title = item.name;
    const top = document.createElement('div');
    top.className = 'profile-top';
    const label = document.createElement('span');
    label.textContent = item.name;
    const mode = document.createElement('small');
    mode.textContent = modes[item.mode].label;
    top.append(label, mode);
    const curve = document.createElement('canvas');
    curve.width = 180;
    curve.height = 52;
    curve.setAttribute('aria-hidden', 'true');
    const values = eqCurve(item.eq, Array.from({ length: 90 }, (_, i) => 20 * 1000 ** (i / 89)));
    const context = curve.getContext('2d');
    context.strokeStyle = '#dce5f5';
    context.setLineDash([4, 3]);
    context.beginPath();
    context.moveTo(0, 24.5);
    context.lineTo(curve.width, 24.5);
    context.stroke();
    context.setLineDash([]);
    context.strokeStyle = item.id === settings.active ? '#4c78bf' : '#8ba6d6';
    context.lineWidth = 1.65;
    context.beginPath();
    values.forEach((value, i) => {
      const y = bounded(24 - value * 1.4, 3, 48, 24);
      if (i === 0) context.moveTo(0, y);
      else context.lineTo(i * curve.width / (values.length - 1), y);
    });
    context.stroke();
    row.append(top, curve);
    return row;
  }));
}

function changeBand(index, key, input) {
  const band = profile().eq[index];
  const limits = { hz: frequencyRange, gain: [-15, 10], q: [0.3, 6] }[key];
  band[key] = bounded(input.valueAsNumber, ...limits, band[key]);
  if (key === 'hz') band.hz = Math.round(band.hz);
  input.value = band[key];
  if (key === 'gain') {
    const slider = element(`band-gain-${index}`);
    slider.value = band.gain;
    slider.style.setProperty('--fader-fill', `${(band.gain + 15) * 4}%`);
  }
  activeSound();
  drawEq();
  drawProfiles();
  save();
}

function renderBands() {
  element('bands').replaceChildren(...profile().eq.map((band, index) => {
    const box = document.createElement('div');
    box.className = 'band';
    const number = document.createElement('span');
    number.className = 'band-number';
    number.textContent = String(index + 1).padStart(2, '0');
    const gain = document.createElement('input');
    gain.id = `band-gain-${index}`;
    gain.className = 'gain-fader';
    gain.type = 'range';
    gain.min = -15;
    gain.max = 10;
    gain.step = '0.1';
    gain.value = band.gain;
    gain.style.setProperty('--fader-fill', `${(band.gain + 15) * 4}%`);
    gain.setAttribute('aria-label', `第 ${index + 1} 段增益`);
    box.append(number);
    for (const [key, title, min, max] of [['hz', 'Hz', ...frequencyRange], ['gain', 'dB', -15, 10], ['q', 'Q', 0.3, 6]]) {
      const label = document.createElement('label');
      label.dataset.title = title;
      const input = document.createElement('input');
      input.type = 'number';
      input.setAttribute('aria-label', `第 ${index + 1} 段 ${title}`);
      input.min = min;
      input.max = max;
      input.step = key === 'hz' ? '1' : '0.1';
      input.value = band[key];
      input.addEventListener('change', () => changeBand(index, key, input));
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') input.blur();
      });
      label.append(input);
      if (key === 'gain') {
        box.append(gain);
        gain.oninput = () => {
          band.gain = gain.valueAsNumber;
          input.value = gain.value;
          gain.style.setProperty('--fader-fill', `${(band.gain + 15) * 4}%`);
          activeSound();
          drawEq();
          save(false);
        };
        gain.onchange = () => { drawProfiles(); save(); };
      }
      box.append(label);
    }
    return box;
  }));
}

function selectMode(mode) {
  const active = profile();
  if (mode === 'off' && active.mode !== 'off') lastSpatialMode.set(active.id, active.mode);
  active.mode = mode;
  activeSound();
  renderMode();
  drawProfiles();
  save();
}

function renderMode() {
  const active = profile();
  element('modes').replaceChildren(...Object.entries(modes).map(([mode, { label, description }]) => {
    const row = button('', 'mode', () => selectMode(mode));
    const symbol = document.createElement('span');
    symbol.className = 'mode-icon';
    symbol.setAttribute('aria-hidden', 'true');
    symbol.textContent = { off: '◉', wide: '↔', front: '◌' }[mode];
    const copy = document.createElement('span');
    copy.className = 'mode-copy';
    const title = document.createElement('strong');
    const detail = document.createElement('span');
    title.textContent = label;
    detail.textContent = description;
    copy.append(title, detail);
    row.append(symbol, copy);
    row.setAttribute('aria-pressed', String(active.mode === mode));
    return row;
  }));
  element('amount').value = Math.round(active.amount * 100);
  element('amount').disabled = active.mode === 'off';
  element('amount-read').textContent = active.mode === 'off' ? '—' : `${Math.round(active.amount * 100)}%`;
  element('space-toggle').setAttribute('aria-checked', String(active.mode !== 'off'));
  element('space-toggle-label').textContent = active.mode === 'off' ? '未开启' : '已开启';
  element('space-visual').dataset.mode = active.mode;
  element('space-name').textContent = modes[active.mode].label;
  element('space-description').textContent = modes[active.mode].description;
  const hrtf = element('hrtf-controls');
  hrtf.hidden = active.mode === 'off';
  const spatial = active.spatial ?? (active.spatial = {});
  const hrtfSettings = spatial.hrtf ?? (spatial.hrtf = {
    enabled: false, path: '', name: '', azimuthDeg: 30, elevationDeg: 0, mix: 0.85,
  });
  const hrtfFile = element('hrtf-file-name');
  if (hrtfFile) hrtfFile.textContent = hrtfSettings.name || '未加载 SOFA 文件';
  const hrtfEnabled = element('hrtf-enabled');
  if (hrtfEnabled) {
    const hasHrtfSource = Boolean(hrtfSettings.path || hrtfSettings.preset);
    hrtfEnabled.disabled = !hasHrtfSource;
    hrtfEnabled.checked = hasHrtfSource && hrtfSettings.enabled === true;
    if (!hasHrtfSource) hrtfSettings.enabled = false;
  }
  for (const [id, key, format] of [
    ['hrtf-azimuth', 'azimuthDeg', (value) => `${Math.round(value)}°`],
    ['hrtf-elevation', 'elevationDeg', (value) => `${Math.round(value)}°`],
    ['hrtf-mix', 'mix', (value) => `${Math.round(value * 100)}%`],
  ]) {
    const input = element(id);
    const output = element(`${id}-read`);
    if (!input || !output) continue;
    const value = hrtfSettings[key] ?? ({ azimuthDeg: 30, elevationDeg: 0, mix: 0.85 }[key]);
    input.value = key === 'mix' ? Math.round(value * 100) : value;
    output.textContent = format(value);
  }
  for (const [id, key, format] of [
    ['crossfeed', 'crossfeed', (value) => `${Math.round(value * 100)}%`],
    ['head-shadow', 'headShadowHz', (value) => `${Math.round(value)} Hz`],
    ['crossfeed-delay', 'crossfeedDelayMs', (value) => `${Number(value).toFixed(2)} ms`],
    ['reflection-gain', 'reflectionGain', (value) => `${Math.round(value * 100)}%`],
  ]) {
    const input = element(id);
    const output = element(`${id}-read`);
    if (!input || !output) continue;
    const value = spatial[key] ?? ({ crossfeed: 0.12, headShadowHz: 2200, crossfeedDelayMs: 0.33, reflectionGain: 0.087 }[key]);
    input.value = key === 'crossfeed' || key === 'reflectionGain' ? Math.round(value * (key === 'crossfeed' ? 100 : 100)) : value;
    output.textContent = format(value);
  }
  element('compare').setAttribute('aria-pressed', String(bypass));
  element('compare').textContent = bypass ? '恢复当前方案' : '旁通当前方案';
}

async function loadHrtfProfile() {
  const active = profile();
  const hrtf = active.spatial?.hrtf;
  if (hrtf?.preset) {
    try {
      const selected = await window.desktop.hrtfPreset(hrtf.preset);
      if (selected?.path) Object.assign(hrtf, selected, { enabled: hrtf.enabled, mix: hrtf.mix });
    } catch {
      // Keep the profile usable when a bundled asset is unavailable.
    }
  }
  if (!hrtf?.path) {
    activeSound();
    return;
  }
  const token = ++hrtfLoadToken;
  try {
    const data = await window.desktop.loadHrtf(hrtf.path, hrtf.azimuthDeg, hrtf.elevationDeg, hrtf.mix);
    if (token !== hrtfLoadToken) return;
    hrtf.compensation = data.compensation ?? neutralEQ();
    engine.setHrtf(data);
    activeSound();
    save(false);
    showNotice(`已加载 HRTF ${data.leftDirection.azimuth.toFixed(1)}° / ${data.rightDirection.azimuth.toFixed(1)}°`);
  } catch (error) {
    if (token !== hrtfLoadToken) return;
    activeSound();
    showNotice(`HRTF 加载失败：${error.message || 'SOFA 文件无法读取'}`);
    renderMode();
  }
}

function refresh() {
  element('profile-title').textContent = profile().name;
  element('remove').disabled = settings.profiles.length < 2;
  element('delete-profile-visible').disabled = settings.profiles.length < 2;
  drawProfiles();
  renderBands();
  renderMode();
  drawEq();
}

async function play() {
  const signal = beginPlaybackRequest();
  try {
    await engine.ready();
    if (signal.aborted) return;
    await activeSound();
    if (!signal.aborted) await resumePlayback(signal);
  } catch (error) {
    if (!signal.aborted && error.name !== 'AbortError') showNotice(`无法播放试听片段：${error.message || error.name || '未知错误'}`);
  }
}

function togglePlay() {
  cancelTransportSeek();
  if (audio.paused) void play();
  else {
    playbackRequest?.abort();
    audio.pause();
  }
}

function beginPlaybackRequest() {
  playbackRequest?.abort();
  playbackRequest = new AbortController();
  return playbackRequest.signal;
}

async function resumePlayback(signal) {
  engine.fadeTransport(0);
  await audio.play();
  if (!signal.aborted) engine.fadeTransport(1, seekFade);
}

async function locatePlayback(seconds, signal) {
  if (!audio.paused) {
    engine.fadeTransport(0, seekFade);
    await new Promise((resolve) => setTimeout(resolve, (seekFade + 0.01) * 1000));
  }
  if (signal.aborted) return false;
  audio.pause();
  engine.fadeTransport(0);
  if (Math.abs(audio.currentTime - seconds) > 0.001) audio.currentTime = seconds;
  if (!audio.seeking) return true;
  return new Promise((resolve) => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const finish = (event) => {
      listeners.abort();
      resolve(event.type === 'seeked' && !signal.aborted);
    };
    for (const event of ['seeked', 'error', 'emptied']) audio.addEventListener(event, finish, options);
    signal.addEventListener('abort', finish, options);
  });
}

function cancelTransportSeek() {
  clearTimeout(seekTimer);
  seekPreview = null;
  seekShouldResume = undefined;
}

function queueTransportSeek(seconds) {
  clearTimeout(seekTimer);
  const signal = beginPlaybackRequest();
  seekShouldResume ??= !audio.paused;
  seekTimer = setTimeout(async () => {
    try {
      if (await locatePlayback(seconds, signal) && seekShouldResume && seconds < audio.duration) {
        await resumePlayback(signal);
      }
    } catch {
      if (!signal.aborted) showNotice('无法跳转到试听位置');
    } finally {
      if (!signal.aborted) {
        if (seekPreview === seconds) seekPreview = null;
        seekShouldResume = undefined;
        updateTransport();
      }
    }
  }, 90);
}

function timeText(value) {
  const seconds = Number.isFinite(value) ? Math.floor(value) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function updateTransport() {
  const elapsed = seekPreview ?? audio.currentTime;
  const percent = Number.isFinite(audio.duration) && audio.duration > 0 ? elapsed / audio.duration : 0;
  element('elapsed').textContent = timeText(elapsed);
  element('duration').textContent = timeText(audio.duration);
  if (seekPreview === null) element('seek').value = Math.round(1000 * percent);
  element('play').textContent = audio.paused ? '▶' : 'Ⅱ';
  element('play').setAttribute('aria-label', audio.paused ? '播放' : '暂停');
}

function changeTestTrack(track, start = 0, end = null) {
  endAudition();
  cancelTransportSeek();
  playbackRequest?.abort();
  testTrack = track;
  testStart = start;
  if (guide) {
    guide.sample = hearingSamples.find((item) => item.id === track.id) ?? null;
    guide.clipEnd = Number.isFinite(end) ? end : null;
    guide.coverUrl = track.coverUrl || '';
  }
  audio.pause();
  audio.src = track.url;
  engine.resetMeter();
  element('test-track-title').textContent = track.title;
  element('test-track-title').title = track.title;
  element('test-track-sub').textContent = track === demoTrack ? '用于检查当前方案' : '本地测试歌曲';
  if (guide) {
    guide.source = 'local';
    guide.match = undefined;
    drawGuide();
  }
  activeSound();
  updateTransport();
}

function selectHearingSample(sample) {
  if (!guide || !sample) return;
  changeTestTrack(sample, sample.start, sample.end);
  drawGuide();
}

async function chooseTestSong() {
  if (choosingTestSong) return;
  choosingTestSong = true;
  try {
    const song = await window.desktop.openMusic();
    if (song) changeTestTrack(song);
  } catch {
    showNotice('无法选择这首测试歌曲');
  } finally {
    choosingTestSong = false;
  }
}

function updateGuidePlayback() {
  const control = element('test-play');
  const layout = element('audition-layout');
  if (!guide || !layout) return;
  const external = guide.source === 'external';
  const playing = guide.ready && !audio.paused && !audio.ended && !audio.seeking && audio.readyState >= 3;
  const choice = guide.phase === 'eq' ? guide.choice : guide.draft.mode;
  layout.classList.toggle('is-playing', Boolean(playing));
  for (const option of layout.querySelectorAll('.audition-option')) {
    const selected = option.dataset.option === String(choice);
    const current = playing && option.dataset.option === String(guide.preview);
    option.setAttribute('aria-pressed', String(selected));
    option.toggleAttribute('data-playing', Boolean(current));
    if (current) option.setAttribute('aria-current', 'true');
    else option.removeAttribute('aria-current');
    const status = option.querySelector('.audition-status');
    status.textContent = current ? '播放中' : selected ? (external ? '已应用' : '已选择') : '';
  }
  if (!control) return;
  control.textContent = guide.matching ? '取消准备' : guide.audition ? '停止试听' : '依次试听';
  control.disabled = !guide.audition && !(audio.duration > 0 && Number.isFinite(audio.duration));
  updateAuditionProgress();
}

function updateAuditionProgress() {
  const progress = element('audition-progress');
  if (!progress) return;
  const total = guide.playbackLength ?? Math.min(excerptLength, audio.duration - testStart);
  const start = guide.playbackStart ?? testStart;
  const elapsed = guide.ready ? bounded(audio.currentTime - start, 0, total, 0) : 0;
  progress.value = total > 0 ? elapsed / total : 0;
  const timing = `${timeText(elapsed)} / ${timeText(total)}`;
  if (element('audition-time').textContent !== timing) element('audition-time').textContent = timing;
}

function updateExcerptControls() {
  const input = element('test-start');
  if (!input) return;
  const slider = element('test-scrub');
  const hasDuration = Number.isFinite(audio.duration) && audio.duration > 0;
  const max = hasDuration ? Math.max(0, Math.floor((audio.duration - excerptLength) * 100) / 100) : 0;
  testStart = hasDuration ? bounded(testStart, 0, max, testStart) : Math.max(0, testStart);
  for (const control of [input, slider]) {
    control.max = max;
    control.disabled = max === 0 || (guide?.phase === 'space' && guide.sample);
    control.value = testStart;
  }
  element('test-duration').textContent = timeText(audio.duration);
  updateGuidePlayback();
}

function drawTestSong() {
  const section = document.createElement('section');
  section.className = 'test-song';
  const title = document.createElement('strong');
  title.textContent = '测试歌曲';
  const selected = document.createElement('p');
  selected.className = 'test-song-title';
  const external = guide.source === 'external';
  selected.textContent = external ? '网易云等外部播放器' : testTrack.title;
  selected.title = selected.textContent;
  const actions = document.createElement('div');
  actions.className = 'test-song-actions';
  if (guide.phase === 'space' && hearingSamples.length) {
    const select = document.createElement('select');
    select.className = 'test-sample-select';
    select.setAttribute('aria-label', '选择听感测试歌曲');
    hearingSamples.forEach((sample) => {
      const option = document.createElement('option');
      option.value = sample.id;
      const range = Number.isFinite(sample.end) && sample.end > sample.start
        ? ` · ${timeText(sample.start)}–${timeText(sample.end)} · ${sample.cycles > 1 ? `${sample.cycles}轮` : '1轮'}` : '';
      option.textContent = `${sample.title}${range}`;
      option.selected = guide.sample?.id === sample.id;
      select.append(option);
    });
    select.onchange = () => selectHearingSample(hearingSamples.find((sample) => sample.id === select.value));
    actions.append(select);
  }
  if (external || testTrack !== demoTrack) {
    actions.append(button('使用内置试听', 'button quiet', () => changeTestTrack(demoTrack)));
  }
  const fromApp = button(external ? '用当前测试歌曲' : '用外部播放器', 'button quiet', () => {
    endAudition();
    audio.pause();
    guide.source = external ? 'local' : 'external';
    guide.match = undefined;
    guide.matching = false;
    drawGuide();
    activeSound();
  });
  fromApp.disabled = !systemStatus.connected && !external;
  actions.append(fromApp);
  section.append(title, selected, actions);
  if (!external && guide.phase === 'space') {
    const label = document.createElement('label');
    label.className = 'test-start';
    label.textContent = '从第 ';
    const input = document.createElement('input');
    input.id = 'test-start';
    input.type = 'number';
    input.min = 0;
    input.step = 0.01;
    input.setAttribute('aria-label', '试听起点秒数');
    const timeline = document.createElement('div');
    timeline.className = 'test-scrub';
    const slider = document.createElement('input');
    slider.id = 'test-scrub';
    slider.type = 'range';
    slider.min = 0;
    slider.step = 0.01;
    slider.setAttribute('aria-label', '选择试听片段起点');
    const duration = document.createElement('span');
    duration.id = 'test-duration';
    timeline.append(slider, duration);
    const selectStart = (value) => {
      const seconds = Math.round(value * 100) / 100;
      testStart = bounded(seconds, 0, Number(input.max), testStart);
      input.value = slider.value = testStart;
      guide.match = undefined;
      if (guide.audition) void playGuide(guide.preview, guide.sequential);
    };
    slider.oninput = () => { input.value = slider.value; };
    slider.onchange = () => selectStart(slider.valueAsNumber);
    input.onchange = () => selectStart(input.valueAsNumber);
    label.append(input, guide.phase === 'space' && guide.sample
      ? ' 秒开始，连续比较三个状态' : ' 秒开始，每档试听 6 秒');
    section.append(label, timeline);
  }
  if (fromApp.disabled) fromApp.title = '先在主界面启用 Windows 系统音效';
  return section;
}

function materialHint(hz) {
  if (hz < 90) return ['选低频变化清楚的段落，听下潜和冲击。', '低频更有重量', '低频更轻，收束更快'];
  if (hz < 300) return ['选低频线条清楚的段落，听饱满度和闷感。', '低频更厚实', '低频更轻、更干净'];
  if (hz < 700) return ['选钢琴或吉他清楚的段落，听中低频厚度。', '琴声更厚', '声音更薄，闷感减少'];
  if (hz < 1800) return ['选旋律清楚、伴奏较少的段落，听主体远近。', '主体更靠前', '主体更柔和、稍靠后'];
  if (hz < 4500) return ['选音符轮廓清楚的段落，听清晰度和力度。', '轮廓更突出', '轮廓更柔，攻击感更弱'];
  if (hz < 10000) return ['选高频细节明显的段落，听明暗和刺激感。', '细节更明显', '细节更柔，亮度更低'];
  return ['选高频尾音清楚的段落，听延伸和空气感。', '尾音更亮，空气感更强', '尾音更暗、更收敛'];
}

function openName(action) {
  if (action !== 'rename' && settings.profiles.length >= 100) {
    showNotice('方案数量已达到上限');
    return;
  }
  naming = action;
  element('name-heading').textContent = { new: '新建方案', rename: '重命名方案', duplicate: '另存为方案' }[action];
  const input = element('profile-name');
  input.value = action === 'new' ? '' : action === 'duplicate' ? `${profile().name} 副本` : profile().name;
  names.showModal();
  input.select();
}

function openGuide(phase, full = false) {
  if ((full || phase === 'eq') && settings.profiles.length >= 100) {
    showNotice('方案数量已达到上限，请先删除一套方案');
    return;
  }
  const draft = structuredClone(profile());
  draft.eq.sort((a, b) => a.hz - b.hz);
  guide = { phase, full, autoAdvance: phase === 'eq' || full, band: 0, eqBandIndexes: [...guideEqIndexes], choice: null, draft, balance: [...settings.balance],
    balanceOverrides: [...settings.balanceOverrides], hearingByEar: structuredClone(settings.hearingByEar),
    audition: false, source: 'local' };
  if (phase === 'eq' || phase === 'space') applyGuideSample(defaultGuideSample());
  if (phase === 'balance') {
    guide.calibration = startBalance(guide.balance, settings.volume, guide.hearingByEar);
    if (!full) guide.calibration.phase = 'saved';
  }
  cancelTransportSeek();
  playbackRequest?.abort();
  audio.pause();
  element('wizard-notice').hidden = true;
  wizard.showModal();
  drawGuide();
  activeSound();
}

function finishGuide() {
  if (guide?.calibration?.saving) return;
  balancePlayback?.abort();
  stopThresholdTest();
  if (!settings.onboarded) {
    settings.onboarded = true;
    save();
  }
  endAudition();
  wizard.close();
}

function endAudition() {
  if (!guide?.audition) return;
  playbackRequest?.abort();
  cancelAnimationFrame(auditionFrame);
  engine.fadeTransport(0);
  audio.pause();
  if (Number.isFinite(audio.duration) && !audio.error) audio.currentTime = guide.previousTime;
  guide.audition = false;
  guide.ready = false;
  guide.matching = false;
}

function finishAuditionAtEnd() {
  playbackRequest?.abort();
  cancelAnimationFrame(auditionFrame);
  engine.fadeTransport(0);
  audio.pause();
  guide.audition = false;
  guide.ready = false;
  guide.matching = false;
}

function toggleGuideAudition() {
  if (guide.audition) stopAudition();
  else {
    guide.sequenceRound = 0;
    void playGuide(guideOptions()[0], guide.phase === 'space');
  }
}

function stopAudition() {
  endAudition();
  updateGuidePlayback();
  activeSound();
}

function nextPhase(phase) {
  balancePlayback?.abort();
  stopThresholdTest();
  endAudition();
  guide.match = undefined;
  guide.phase = phase;
  if (phase === 'eq') applyGuideSample(eqGuideSample());
  else if (phase === 'space' && !guide.sample) applyGuideSample(defaultGuideSample());
  if (phase === 'balance') guide.calibration = startBalance(guide.balance, settings.volume, guide.hearingByEar);
  drawGuide();
  activeSound();
}

function advanceEq(store) {
  const index = currentGuideEqIndex();
  const band = guide.draft.eq[index];
  if (store && guide.choice !== null) {
    guide.draft.eq[index] = eqChoice(band, guide.choice);
  }
  if (guide.band === guide.eqBandIndexes.length - 1) {
    nextPhase(guide.full ? 'space' : 'save');
    return;
  }
  moveGuideBand(1);
}

function moveGuideBand(offset) {
  endAudition();
  guide.band = bounded(guide.band + offset, 0, guide.eqBandIndexes.length - 1, guide.band);
  guide.choice = null;
  guide.match = undefined;
  if (guide.phase === 'eq') applyGuideSample(eqGuideSample());
  drawGuide();
  activeSound();
  if (guide.autoAdvance && guide.phase === 'eq') {
    guide.sequenceRound = 0;
    setTimeout(() => { if (guide?.phase === 'eq') void playGuide(guideOptions()[0], false); }, 0);
  }
}

function guideOptions() {
  return guide.phase === 'eq' ? eqGains : spaceModes;
}

function auditionWindow(option) {
  if (guide.phase === 'eq' && Number.isFinite(guide.clipEnd) && guide.clipEnd > testStart) {
    return { start: testStart, length: guide.clipEnd - testStart };
  }
  if (guide.phase === 'space' && Number.isFinite(guide.clipEnd) && guide.clipEnd > testStart) {
    const index = Math.max(0, spaceModes.indexOf(option));
    const cycles = Math.max(1, Number(guide.sample?.cycles) || 1);
    const length = (guide.clipEnd - testStart) / (spaceModes.length * cycles);
    const sequenceIndex = (guide.sequenceRound || 0) * spaceModes.length + index;
    return { start: testStart + sequenceIndex * length, length };
  }
  return { start: testStart, length: Math.min(excerptLength, audio.duration - testStart) };
}

function advanceAudition() {
  const options = guideOptions();
  if (guide.phase === 'eq') {
    finishAuditionAtEnd();
    drawGuide();
    activeSound();
    return;
  }
  if (!guide.sequential) { stopAudition(); return; }
  const nextIndex = options.indexOf(guide.preview) + 1;
  if (nextIndex < options.length) {
    void playGuide(options[nextIndex], true);
    return;
  }
  const cycles = Math.max(1, Number(guide.sample?.cycles) || 1);
  if (guide.phase === 'space' && (guide.sequenceRound || 0) + 1 < cycles) {
    guide.sequenceRound = (guide.sequenceRound || 0) + 1;
    void playGuide(options[0], true);
    return;
  }
  stopAudition();
}

function trackAudition() {
  if (!guide?.ready) return;
  const remaining = Math.min(guide.playbackStart + guide.playbackLength, audio.duration) - audio.currentTime;
  if (remaining <= seekFade + 0.01) {
    const signal = playbackRequest.signal;
    engine.fadeTransport(0, seekFade);
    setTimeout(() => { if (!signal.aborted) advanceAudition(); }, seekFade * 1000);
    return;
  }
  updateAuditionProgress();
  auditionFrame = requestAnimationFrame(trackAudition);
}

async function playGuide(option, sequential = false) {
  if (guide.source === 'external' || !(audio.duration > 0 && Number.isFinite(audio.duration))) return;
  const window = guide.phase === 'eq'
    ? { start: 0, length: audio.duration }
    : auditionWindow(option);
  const signal = beginPlaybackRequest();
  cancelAnimationFrame(auditionFrame);
  if (!guide.audition) guide.previousTime = audio.currentTime;
  guide.audition = true;
  guide.ready = false;
  guide.sequential = sequential;
  guide.preview = option;
  guide.playbackStart = window.start;
  guide.playbackLength = window.length;
  guide.matching = guide.phase === 'eq' && guide.match === undefined;
  updateGuidePlayback();
  try {
    await engine.ready();
    if (signal.aborted) return;
    if (!await locatePlayback(window.start, signal)) {
      if (!signal.aborted) stopAudition();
      return;
    }
    if (guide.matching && guide.phase === 'eq') {
      const match = await engine.matchChoices(testTrack.url, testStart, excerptLength,
        guide.draft.eq, currentGuideEqIndex(), effectiveBalanceGains(guide)).catch(() => null);
      if (signal.aborted) return;
      guide.match = match;
      guide.matching = false;
      updateGuidePlayback();
    }
    await activeSound();
    if (signal.aborted) return;
    guide.ready = true;
    await resumePlayback(signal);
    if (!signal.aborted) trackAudition();
  } catch {
    if (signal.aborted) return;
    stopAudition();
    showNotice('无法准备试听片段');
  }
}

function auditionOption(value, title, detail, mark) {
  const option = button('', 'audition-option', () => {
    if (guide.phase === 'eq') {
      guide.choice = value;
      guide.preview = value;
    }
    else guide.draft.mode = value;
    updateGuidePlayback();
    if (guide.phase === 'eq' && guide.audition) activeSound();
    else if (guide.source === 'local' && audio.duration > 0) void playGuide(value);
    else activeSound();
  });
  option.dataset.option = value;
  const icon = document.createElement('span');
  icon.className = 'audition-option-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = mark;
  const copy = document.createElement('span');
  const name = document.createElement('strong');
  name.textContent = title;
  const hint = document.createElement('small');
  hint.textContent = detail;
  copy.append(name, hint);
  const status = document.createElement('span');
  status.className = 'audition-status';
  status.setAttribute('aria-hidden', 'true');
  option.append(icon, copy, status);
  return option;
}

function drawAuditionDeck() {
  const deck = document.createElement('section');
  deck.className = 'audition-deck';
  const turntable = document.createElement('div');
  turntable.className = 'turntable';
  turntable.setAttribute('aria-hidden', 'true');
  const record = document.createElement('div');
  record.className = 'record';
  const center = document.createElement('div');
  center.className = 'record-center';
  if (guide.coverUrl) {
    const cover = document.createElement('img');
    cover.src = guide.coverUrl;
    cover.alt = `${testTrack.title} 专辑封面`;
    center.append(cover);
  } else {
    const label = document.createElement('span');
    label.textContent = '♫';
    center.append(label);
  }
  record.append(center);
  const arm = document.createElement('div');
  arm.className = 'tonearm';
  turntable.append(record, arm);
  deck.append(turntable, drawTestSong());

  if (guide.source === 'local') {
    const transport = document.createElement('div');
    transport.className = 'audition-transport';
    const listen = button('依次试听', 'button primary', toggleGuideAudition);
    listen.id = 'test-play';
    const progress = document.createElement('progress');
    progress.id = 'audition-progress';
    progress.max = 1;
    progress.value = 0;
    progress.setAttribute('aria-label', '当前档位播放进度');
    const time = document.createElement('span');
    time.id = 'audition-time';
    transport.append(listen, progress, time);
    deck.append(transport);
  }
  return deck;
}



function stopThresholdTest() {
  clearInterval(thresholdRampTimer);
  thresholdRampTimer = undefined;
  clearTimeout(thresholdSegmentTimer);
  thresholdSegmentTimer = undefined;
  clearInterval(thresholdCountdownTimer);
  thresholdCountdownTimer = undefined;
  thresholdAbort?.abort();
  thresholdAbort = undefined;
  engine.stopBalanceThreshold();
  if (guide?.calibration) {
    guide.calibration.running = false;
    guide.calibration.holding = false;
    guide.calibration.practiceHolding = false;
  }
}

function updateThresholdControls() {
  const test = guide?.calibration;
  const panel = element('balance-threshold');
  if (!test || !panel) return;
  const startButton = panel.querySelector('[data-threshold-start]');
  const hold = panel.querySelector('[data-threshold-hold]');
  const inPractice = test.phase === 'practice';
  const inCountdown = test.phase === 'countdown';
  if (startButton) {
    startButton.disabled = test.phase !== 'ready' || test.volume === 0;
    startButton.textContent = inPractice ? '练习播放中'
      : inCountdown ? '准备正式测试'
        : test.phase === 'threshold' ? '测试进行中' : '开始练习';
  }
  if (hold) {
    hold.disabled = !(inPractice || test.running);
    hold.textContent = test.trialResponse || test.practiceHolding ? '已听到：保持按住' : '听到声音，按住这里';
    hold.setAttribute('aria-pressed', String(test.trialResponse || test.practiceHolding));
  }
  const level = element('threshold-level');
  if (level) {
    level.textContent = test.phase === 'threshold' && test.running
      ? String(test.frequencyHz) + ' Hz · ' + (test.level > 0 ? '+' : '') + test.level.toFixed(1) + ' dB'
      : inCountdown ? '正式测试将在 ' + test.countdown + ' 秒后开始'
        : inPractice ? '练习音 · 1000 Hz' : '未开始';
  }
  const heading = element('threshold-ear');
  if (heading) {
    heading.textContent = test.phase === 'threshold'
      ? (test.earIndex === 0 ? '左耳' : '右耳') + ' · ' + test.frequencyHz + ' Hz'
      : test.phase === 'countdown' ? '倒计时 · ' + test.countdown + ' 秒' : '练习';
  }
  const status = element('threshold-status');
  if (status) {
    status.textContent = inPractice
      ? '练习时听到声音按住，松开后开始正式测试。'
      : inCountdown
        ? '正式测试将在 ' + test.countdown + ' 秒后开始。'
        : test.running ? '听到当前固定频率时按住，没听到保持松开。' : '先进行一次练习。';
  }
  drawThresholdChart(test);
}

function drawThresholdChart(test) {
  const canvas = element('threshold-chart');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const pixel = window.devicePixelRatio;
  const width = Math.round(rect.width * pixel);
  const height = Math.round(rect.height * pixel);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  const left = 42, right = rect.width - 16, top = 10, bottom = rect.height - 22;
  const [minHz, maxHz] = sweepRange;
  const x = (hz) => left + Math.log10(hz / minHz) / Math.log10(maxHz / minHz) * (right - left);
  const y = (db) => top + (thresholdMaxLevel - bounded(db, thresholdMinLevel, thresholdMaxLevel, thresholdMinLevel))
    / (thresholdMaxLevel - thresholdMinLevel) * (bottom - top);
  ctx.font = '10px monospace';
  ctx.textBaseline = 'middle';
  for (const db of [thresholdMaxLevel, 0, -40, -80, thresholdMinLevel]) {
    ctx.strokeStyle = db === 0 ? '#9fb4d5' : '#e4ebf5';
    ctx.beginPath(); ctx.moveTo(left, y(db)); ctx.lineTo(right, y(db)); ctx.stroke();
    ctx.fillStyle = '#53637c'; ctx.fillText(signed(db) + ' dB', 2, y(db));
  }
  for (const hz of [250, 500, 1000, 2000, 4000, 8000]) {
    ctx.strokeStyle = '#edf1f7';
    ctx.beginPath(); ctx.moveTo(x(hz), top); ctx.lineTo(x(hz), bottom); ctx.stroke();
    ctx.fillStyle = '#53637c'; ctx.fillText(hz >= 1000 ? hz / 1000 + 'k' : String(hz), x(hz) - 8, rect.height - 10);
  }
  const curve = test.levels[test.earIndex] || [];
  if (curve.length) {
    ctx.strokeStyle = '#3568b6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    curve.forEach((sample, index) => index ? ctx.lineTo(x(sample.hz), y(sample.level)) : ctx.moveTo(x(sample.hz), y(sample.level)));
    ctx.stroke();
  }
  if (test.phase === 'threshold' && test.running) {
    ctx.fillStyle = '#d57d35';
    ctx.beginPath(); ctx.arc(x(test.frequencyHz), y(test.level), 4, 0, Math.PI * 2); ctx.fill();
  }
}

async function beginFormalTone(test) {
  if (guide?.calibration !== test || test.phase !== 'threshold') return;
  await activeSound();
  await sendingAudio;
  if (guide?.calibration !== test || test.phase !== 'threshold') return;
  test.running = true;
  test.holding = false;
  test.trialResponse = false;
  thresholdAbort?.abort();
  thresholdAbort = new AbortController();
  const controller = thresholdAbort;
  try {
    await engine.startBalanceThreshold({
      ear: test.earIndex === 0 ? 'left' : 'right',
      frequency: test.frequencyHz,
      volume: test.volume,
      level: test.level,
      signal: controller.signal,
      onEnded: () => finishFormalTone(test),
    });
    if (controller.signal.aborted) return;
    updateThresholdControls();
  } catch {
    if (!controller.signal.aborted) {
      stopThresholdTest();
      showNotice('测试音无法播放，请检查当前输出设备。');
    }
  }
}

function finishFormalTone(test) {
  if (!test?.running || test.phase !== 'threshold') return;
  test.elapsed = toneDuration;
  recordSweepSample(test);
  test.running = false;
  thresholdAbort = undefined;
  const result = recordThresholdResponse(test, test.trialResponse);
  if (!result) {
    thresholdSegmentTimer = setTimeout(() => beginFormalTone(test), 280);
    updateThresholdControls();
    return;
  }
  test.frequencyResults[test.earIndex].push({ hz: test.frequencyHz, result });
  if (test.frequencyIndex < testFrequencies.length - 1) {
    test.frequencyIndex += 1;
    beginFrequency(test);
    thresholdSegmentTimer = setTimeout(() => beginFormalTone(test), 350);
    updateThresholdControls();
    return;
  }
  if (test.earIndex === 0) {
    test.earIndex = 1;
    test.frequencyIndex = 0;
    test.levels[1] = [];
    test.frequencyResults[1] = [];
    beginFrequency(test);
    thresholdSegmentTimer = setTimeout(() => beginFormalTone(test), 500);
    updateThresholdControls();
    return;
  }
  finishBalance(test);
  drawGuide();
  activeSound();
}

function beginFormalEar(test) {
  if (guide?.calibration !== test || test.phase !== 'threshold') return;
  test.running = true;
  test.earIndex = 0;
  test.frequencyIndex = 0;
  test.levels = [[], []];
  test.frequencyResults = [[], []];
  beginFrequency(test);
  void beginFormalTone(test);
}

function beginCountdown(test) {
  if (guide?.calibration !== test) return;
  test.phase = 'countdown';
  test.countdown = 5;
  updateThresholdControls();
  clearInterval(thresholdCountdownTimer);
  thresholdCountdownTimer = setInterval(() => {
    test.countdown -= 1;
    updateThresholdControls();
    if (test.countdown <= 0) {
      clearInterval(thresholdCountdownTimer);
      thresholdCountdownTimer = undefined;
      test.phase = 'threshold';
      beginFormalEar(test);
      updateThresholdControls();
    }
  }, 1000);
}

async function beginPractice() {
  const test = guide?.calibration;
  if (!test || test.phase !== 'ready' || test.volume === 0) return;
  test.phase = 'practice';
  test.practiceHolding = false;
  updateThresholdControls();
  await activeSound();
  await sendingAudio;
  if (guide?.calibration !== test || test.phase !== 'practice') return;
  thresholdAbort = new AbortController();
  const controller = thresholdAbort;
  try {
    await engine.startBalanceThreshold({
      practice: true, volume: test.volume, level: 0, signal: controller.signal,
    });
    if (!controller.signal.aborted) updateThresholdControls();
  } catch {
    if (!controller.signal.aborted) {
      stopThresholdTest();
      showNotice('测试音无法播放，请检查当前输出设备。');
    }
  }
}

function startThresholdTest() {
  if (guide?.calibration?.phase === 'ready') void beginPractice();
}

function rampThreshold(down, cancelled = false) {
  const test = guide?.calibration;
  if (!test) return;
  if (test.phase === 'practice') {
    test.practiceHolding = down;
    engine.rampBalanceThreshold(0, down);
    updateThresholdControls();
    return;
  }
  if (test.phase !== 'threshold' || !test.running) return;
  if (cancelled) {
    test.trialResponse = false;
    test.holding = false;
  } else if (down) {
    test.trialResponse = true;
    test.holding = true;
  } else {
    test.holding = false;
  }
  updateThresholdControls();
}

function completePractice(test) {
  if (test.phase !== 'practice' || !test.practiceHolding) return;
  test.practiceHolding = false;
  engine.stopBalanceThreshold();
  thresholdAbort = undefined;
  beginCountdown(test);
}

async function saveBalanceSettings(control, changes) {
  const session = guide;
  const test = session?.calibration;
  if (!test || test.saving) return;
  test.saving = true;
  control.disabled = true;
  clearTimeout(saveTimer);
  const next = normalizeSettings({ ...settings, ...changes });
  try {
    await window.desktop.saveSettings(next);
    settings = next;
    session.balance = [...next.balance];
    session.balanceOverrides = [...next.balanceOverrides];
    session.hearingByEar = structuredClone(next.hearingByEar);
    test.saving = false;
    if (session.full) nextPhase('eq');
    else finishGuide();
  } catch {
    test.saving = false;
    control.disabled = false;
    showNotice('全局平衡保存失败，请重试。');
  }
}

function thresholdResult({ status, level }) {
  if (status === 'above') return '到 +' + thresholdMaxLevel + ' dB 仍未听到';
  if (status === 'below') return '到 ' + thresholdMinLevel + ' dB 仍能听到';
  if (status === 'missing') return '未测到';
  return signed(Number(level.toFixed(1))) + ' dB';
}

function drawSavedBalance(content, title, hint, action, test) {
  title.textContent = '已保存的左右耳平衡';
  hint.textContent = `修改任一耳，另一耳会等量反向调整。每耳可设 −${maxBalanceGain} 至 +${maxBalanceGain} dB。`;
  const table = document.createElement('table');
  table.className = 'balance-editor';
  const header = table.createTHead().insertRow();
  for (const text of ['频率', '耳间差', '左耳 (dB)', '右耳 (dB)']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = text;
    header.append(cell);
  }
  const body = table.createTBody();
  const originalOverrides = guide.balanceOverrides;
  const edits = [...originalOverrides];
  const gains = effectiveBalanceGains(guide);
  const inputs = [];
  balanceFrequencies.forEach((hz, index) => {
    const row = body.insertRow();
    const frequency = document.createElement('th');
    frequency.scope = 'row';
    frequency.textContent = `${hz} Hz`;
    row.append(frequency);
    row.insertCell().textContent = `${signed(Number(test.values[index].toFixed(1)))} dB`;
    const initial = Number(gains[index].toFixed(1));
    const pair = ['左耳', '右耳'].map((ear, side) => {
      const input = document.createElement('input');
      input.type = 'number';
      input.required = true;
      input.min = -maxBalanceGain;
      input.max = maxBalanceGain;
      input.step = 0.1;
      input.value = (side === 0 ? initial : -initial).toFixed(1);
      input.setAttribute('aria-label', `${hz} Hz ${ear}补偿（dB）`);
      input.oninput = () => {
        if (input.validity.valid) {
          const left = side === 0 ? input.valueAsNumber : -input.valueAsNumber;
          pair[1 - side].value = (-input.valueAsNumber).toFixed(1);
          edits[index] = left === initial ? originalOverrides[index] : left;
        }
        saveButton.disabled = !edits.some((gain, band) => gain !== originalOverrides[band])
          || inputs.some((field) => !field.validity.valid);
      };
      row.insertCell().append(input);
      inputs.push(input);
      return input;
    });
  });
  content.append(table);
  const curve = document.createElement('canvas');
  curve.className = 'balance-curve';
  curve.setAttribute('aria-label', '左右耳平衡补偿曲线');
  curve.width = 640;
  curve.height = 180;
  drawBalanceCurve(curve, gains);
  content.append(curve);
  action('关闭', finishGuide);
  action('重新检测', () => {
    if (test.saving) return;
    guide.calibration = startBalance(test.original, test.volume, test.originalHearing);
    drawGuide();
    activeSound();
  });
  const saveButton = action('保存补偿', async (event) => {
    table.inert = true;
    await saveBalanceSettings(event.currentTarget, { balanceOverrides: edits });
    table.inert = false;
  }, true);
  saveButton.disabled = true;
}

function drawBalanceCurve(canvas, gains) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const left = 42, right = width - 16, top = 16, bottom = height - 28;
  const frequencies = [250, 500, 1000, 2000, 4000, 8000];
  const x = (hz) => left + Math.log10(hz / 250) / Math.log10(8000 / 250) * (right - left);
  const y = (db) => top + (6 - bounded(db, -6, 6, 0)) / 12 * (bottom - top);
  ctx.font = '11px monospace';
  for (const db of [-6, 0, 6]) {
    ctx.strokeStyle = db === 0 ? '#a7bbd8' : '#e4ebf5';
    ctx.beginPath(); ctx.moveTo(left, y(db)); ctx.lineTo(right, y(db)); ctx.stroke();
    ctx.fillStyle = '#53637c'; ctx.fillText(signed(db) + ' dB', 2, y(db));
  }
  frequencies.forEach((hz) => {
    ctx.strokeStyle = '#edf1f7';
    ctx.beginPath(); ctx.moveTo(x(hz), top); ctx.lineTo(x(hz), bottom); ctx.stroke();
    ctx.fillStyle = '#53637c'; ctx.fillText(hz >= 1000 ? hz / 1000 + 'k' : String(hz), x(hz) - 8, height - 8);
  });
  const smoothPoints = (values) => {
    const points = frequencies.map((hz, index) => ({ x: Math.log10(hz), y: Number(values[index] ?? 0) }));
    const slopes = points.map((point, index) => {
      if (index === 0) return (points[1].y - point.y) / (points[1].x - point.x);
      if (index === points.length - 1) return (point.y - points[index - 1].y) / (point.x - points[index - 1].x);
      return (points[index + 1].y - points[index - 1].y) / (points[index + 1].x - points[index - 1].x);
    });
    const result = [];
    for (let index = 0; index < points.length - 1; index++) {
      const first = points[index];
      const second = points[index + 1];
      const span = second.x - first.x;
      for (let step = 0; step < 24; step++) {
        const t = step / 24;
        const t2 = t * t;
        const t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;
        result.push({
          x: 10 ** (first.x + span * t),
          y: h00 * first.y + h10 * span * slopes[index] + h01 * second.y + h11 * span * slopes[index + 1],
        });
      }
    }
    result.push({ x: frequencies.at(-1), y: Number(values.at(-1) ?? 0) });
    return result;
  };
  const draw = (values, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    smoothPoints(values).forEach((point, index) => index ? ctx.lineTo(x(point.x), y(point.y)) : ctx.moveTo(x(point.x), y(point.y)));
    ctx.stroke();
    values.forEach((value, index) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x(frequencies[index]), y(value), 3, 0, Math.PI * 2); ctx.fill(); });
  };
  const clean = frequencies.map((_, index) => Number(gains[index] ?? 0));
  draw(clean, '#3568b6');
  draw(clean.map((value) => -value), '#d57d35');
  ctx.fillStyle = '#3568b6'; ctx.fillText('左耳', right - 90, top + 8);
  ctx.fillStyle = '#d57d35'; ctx.fillText('右耳', right - 45, top + 8);
}

function drawThresholdBalance(content, title, hint, action) {
  const test = guide.calibration;
  const skip = () => {
    if (test.saving) return;
    if (guide.full) nextPhase('eq');
    else finishGuide();
  };
  if (test.phase === 'saved') {
    drawSavedBalance(content, title, hint, action, test);
    return;
  }
  if (test.phase === 'review') {
    title.textContent = '左右耳平衡完成';
    hint.textContent = '左右耳听阈以测试音的相对增益显示。';
    const summary = document.createElement('dl');
    summary.className = 'balance-summary';
    test.results.forEach(({ hz, ears: [left, right] }) => {
      const label = document.createElement('dt');
      label.textContent = hz + ' Hz';
      const value = document.createElement('dd');
      value.textContent = '左耳 ' + thresholdResult(left) + '，右耳 ' + thresholdResult(right);
      const note = document.createElement('small');
      note.textContent = '仅显示测量结果';
      const balanceIndex = balanceFrequencies.indexOf(hz);
      if (balanceIndex >= 0) {
        note.textContent = '保留原补偿';
        if (test.confirmed.includes(balanceIndex)) {
          const difference = left.level - right.level;
          const gain = balanceGain(test.values[balanceIndex]);
          note.textContent = '耳间差 ' + Math.abs(difference).toFixed(1) + ' dB，建议补偿 左 '
            + signed(Number(gain.toFixed(1))) + ' / 右 ' + signed(Number((-gain).toFixed(1))) + ' dB';
        }
      }
      value.append(note);
      summary.append(label, value);
    });
    const measured = test.confirmed.length;
    const totalTrials = test.frequencyResults?.flat().reduce((sum, item) => sum + (item.result?.trials ?? 0), 0) ?? 0;
    const note = document.createElement('p');
    note.textContent = measured
      ? '已确认 ' + measured + ' 个可用于左右耳补偿的频率，共完成 ' + totalTrials + ' 次固定频率试听。'
      : '没有确认可用于补偿的频率，已保留原设置。';
    const curve = document.createElement('canvas');
    curve.className = 'balance-curve';
    curve.setAttribute('aria-label', '左右耳平衡补偿曲线');
    curve.width = 640;
    curve.height = 180;
    drawBalanceCurve(curve, test.values.map((value) => balanceGain(value)));
    content.append(summary, curve, note);
    action('重新测试', () => {
      if (test.saving) return;
      guide.calibration = startBalance(test.original, test.volume, test.originalHearing);
      drawGuide();
      activeSound();
    });
    if (test.confirmed.length) {
      action(guide.full ? '保存平衡，继续到 EQ' : '保存全局平衡',
        (event) => void saveBalanceSettings(event.currentTarget, {
          balance: test.values, hearingByEar: test.hearingByEar,
          balanceOverrides: guide.balanceOverrides.map((gain, index) => test.confirmed.includes(index) ? null : gain),
        }), true);
    } else action(guide.full ? '继续到 EQ' : '保留原设置', skip);
    return;
  }

  title.textContent = '左右耳响度平衡';
  hint.textContent = '先练习一次。正式测试按固定频率逐个播放，听到按住，没听到保持松开。';
  const panel = document.createElement('section');
  panel.className = 'balance-threshold';
  panel.id = 'balance-threshold';
  const heading = document.createElement('strong');
  heading.id = 'threshold-ear';
  heading.textContent = test.phase === 'threshold'
    ? (test.earIndex === 0 ? '左耳 · 连续扫频' : '右耳 · 连续扫频')
    : test.phase === 'countdown' ? '倒计时' : '练习';
  const level = document.createElement('output');
  level.id = 'threshold-level';
  const startButton = button('开始练习', 'button secondary', () => startThresholdTest());
  startButton.dataset.thresholdStart = 'true';
  const hold = button('听到声音，按住这里', 'threshold-hold', () => {});
  hold.dataset.thresholdHold = 'true';
  hold.onpointerdown = (event) => {
    event.preventDefault();
    hold.setPointerCapture?.(event.pointerId);
    rampThreshold(true);
  };
  hold.onpointerup = (event) => {
    hold.releasePointerCapture?.(event.pointerId);
    if (test.phase === 'practice') completePractice(test);
    else rampThreshold(false);
  };
  hold.onpointercancel = () => rampThreshold(false, true);
  hold.onkeydown = (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      rampThreshold(true);
    }
  };
  hold.onkeyup = (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (test.phase === 'practice') completePractice(test);
      else rampThreshold(false);
    }
  };
  const status = document.createElement('p');
  status.id = 'threshold-status';
  status.setAttribute('role', 'status');
  panel.append(heading, level, startButton, hold, status);
  const chart = document.createElement('canvas');
  chart.id = 'threshold-chart';
  chart.setAttribute('aria-label', '当前耳朵的扫频电平曲线');
  panel.append(chart);
  const volume = document.createElement('label');
  volume.className = 'balance-volume';
  volume.textContent = '试听音量';
  const slider = document.createElement('input');
  slider.id = 'threshold-volume';
  slider.type = 'range';
  slider.min = 0;
  slider.max = 100;
  slider.value = Math.round(test.volume * 100);
  slider.oninput = () => {
    test.volume = slider.valueAsNumber / 100;
    updateThresholdControls();
  };
  volume.append(slider);
  panel.append(volume);
  content.append(panel);
  action('保留原设置', skip);
  updateThresholdControls();
}
function drawGuide() {
  const content = element('wizard-content');
  content.replaceChildren();
  const phase = guide.phase;
  element('wizard-step').textContent = {
    intro: '听感测试', balance: '全局设置', eq: `参数均衡器 · ${guide.band + 1} / ${guide.eqBandIndexes.length}`,
    space: '方案声场', save: '方案存档',
  }[phase];
  const title = document.createElement('h2');
  title.id = 'guide-title';
  if (phase === 'balance') title.tabIndex = -1;
  const hint = document.createElement('p');
  const comparing = phase === 'eq' || phase === 'space';
  wizard.classList.toggle('comparison-dialog', comparing);
  const details = document.createElement('section');
  details.className = 'audition-details';
  if (comparing) {
    const layout = document.createElement('div');
    layout.id = 'audition-layout';
    layout.append(drawAuditionDeck(), details);
    content.append(layout);
    details.append(title, hint);
  } else {
    content.append(title, hint);
  }
  const controls = document.createElement('div');
  controls.className = 'dialog-buttons';
  const action = (name, fn, primary = false) => {
    const control = button(name, `button ${primary ? 'primary' : 'secondary'}`, fn);
    controls.append(control);
    return control;
  };

  if (phase === 'intro') {
    title.textContent = '开始设置你的听感';
    hint.textContent = '依次试听八段 EQ 和声场。左右耳平衡可单独打开，不会插入这个向导。';
    action('跳过向导', finishGuide);
    action('开始', () => {
      nextPhase('eq');
      guide.sequenceRound = 0;
      setTimeout(() => { if (guide?.phase === 'eq') void playGuide(guideOptions()[0], true); }, 0);
    }, true);
  }

  if (phase === 'balance') {
    drawThresholdBalance(content, title, hint, action);
  }

  if (phase === 'eq') {
    const index = currentGuideEqIndex();
    const band = guide.draft.eq[index];
    title.textContent = `${band.hz} Hz`;
    const [material, boost, cut] = materialHint(band.hz);
    hint.textContent = '';
    hint.hidden = true;
    const center = document.createElement('label');
    center.className = 'guide-frequency';
    center.textContent = '中心频率 Hz';
    const hz = document.createElement('input');
    hz.type = 'number';
    hz.min = frequencyRange[0];
    hz.max = frequencyRange[1];
    hz.value = band.hz;
    hz.onchange = () => {
      band.hz = Math.round(bounded(hz.valueAsNumber, Number(hz.min), Number(hz.max), band.hz));
      hz.value = band.hz;
      title.textContent = `${band.hz} Hz`;
      const [material, boost, cut] = materialHint(band.hz);
      hint.textContent = '';
      hint.hidden = true;
      guide.match = undefined;
      details.querySelector('.audition-option[data-option="5"] small').textContent =
        `${boost} · Q ${eqChoice(band, 5).q}`;
      details.querySelector('.audition-option[data-option="-10"] small').textContent = `${cut} · Q 2`;
      if (guide.audition) void playGuide(guide.preview, guide.sequential);
      else activeSound();
    };
    center.append(hz);
    details.append(center);
    const choices = document.createElement('div');
    choices.className = 'audition-options';
    choices.append(
      auditionOption(0, '0 dB · 原声', '这一段保持原声', '='),
      auditionOption(5, '+5 dB · 提升', `${boost} · Q ${eqChoice(band, 5).q}`, '+'),
      auditionOption(-10, '-10 dB · 削减', `${cut} · Q 2`, '−'),
    );
    details.append(choices);
    if (guide.band > 0) action('上一段', () => moveGuideBand(-1));
    action('跳过此段', () => advanceEq(false));
    action('确认并继续', () => advanceEq(true), true);
  }

  if (phase === 'space') {
    title.textContent = '选择声场';
    hint.textContent = guide.sample
      ? '从已下载歌曲中选择同一首歌，依次比较三个声场状态。'
      : '选择一首有居中主体、两侧有乐器的歌曲，比较伴奏是否展开、主体位置是否稳定。';
    const choices = document.createElement('div');
    choices.className = 'audition-options';
    for (const [index, [mode, { label, description }]] of Object.entries(modes).entries()) {
      choices.append(auditionOption(mode, label, description, ['○', '↔', '↗'][index]));
    }
    details.append(choices);
    action('上一步', () => nextPhase('eq'));
    action('继续存档', () => nextPhase('save'), true);
  }

  if (phase === 'save') {
    title.textContent = '保存测试方案';
    hint.textContent = '当前测试的八段 EQ 和声场会另存一套。左右耳平衡可从主界面单独设置。';
    const label = document.createElement('label');
    label.htmlFor = 'guide-name';
    label.textContent = '方案名称';
    const name = document.createElement('input');
    name.id = 'guide-name';
    name.maxLength = 40;
    name.value = guide.name ?? (settings.onboarded ? `${profile().name.slice(0, 36)} · 测试` : '我的听感');
    name.oninput = () => { guide.name = name.value; };
    content.append(label, name);
    const commit = async (control) => {
      const title = name.value.trim();
      if (!title) { name.focus(); return; }
      const entry = { ...guide.draft, id: crypto.randomUUID(), name: title };
      const next = { ...settings, onboarded: true, balance: [...guide.balance], balanceOverrides: [...guide.balanceOverrides],
        profiles: [...settings.profiles, entry], active: entry.id };
      control.disabled = true;
      const before = guide;
      try {
        await window.desktop.saveSettings(next);
        settings = next;
        bypass = false;
        if (guide === before) finishGuide();
        else { refresh(); void loadHrtfProfile(); activeSound(); }
      } catch {
        control.disabled = false;
        showNotice('存档失败，请重试');
      }
    };
    action('上一步', () => nextPhase(guide.full ? 'space' : 'eq'));
    action('保存为新方案', (event) => { void commit(event.currentTarget); }, true);
    const saveButton = controls.lastElementChild;
    name.onkeydown = (event) => { if (event.key === 'Enter') saveButton.click(); };
  }
  if (comparing) {
    const interaction = document.createElement('p');
    interaction.className = 'audition-help';
    interaction.textContent = guide.source === 'local' ? '三档使用同一小节。点选喜欢的一档，再继续。' : '在外部播放器循环同一小节，再点选档位比较。';
    details.append(interaction, controls);
  } else {
    content.append(controls);
  }
  updateExcerptControls();
  updateGuidePlayback();
}

function canvasContext(id, clear = true) {
  const canvas = element(id);
  const size = canvas.getBoundingClientRect();
  if (size.width < 2 || size.height < 2) return null;
  const pixel = window.devicePixelRatio;
  const width = Math.round(size.width * pixel);
  const height = Math.round(size.height * pixel);
  const resized = canvas.width !== width || canvas.height !== height;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  if (resized && id === 'spectrogram') spectrogramHistory.length = 0;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
  if (clear) ctx.clearRect(0, 0, size.width, size.height);
  return [ctx, size.width, size.height];
}

function drawEq() {
  const surface = canvasContext('eq-chart');
  if (!surface) return;
  const [ctx, w, h] = surface;
  const x = (hz) => 36 + Math.log10(hz / 20) / 3 * (w - 53);
  const y = (db) => Math.max(7, Math.min(h - 20, 7 + (15 - db) / 34 * (h - 27)));
  ctx.font = '10px monospace';
  ctx.textBaseline = 'middle';
  for (const db of [-15, -8, 0, 8, 15]) {
    ctx.fillStyle = '#56637a';
    ctx.fillText(signed(db), 7, y(db));
    ctx.strokeStyle = db === 0 ? '#aab8cc' : '#e5ebf4';
    ctx.beginPath(); ctx.moveTo(34, y(db)); ctx.lineTo(w - 14, y(db)); ctx.stroke();
  }
  for (const hz of [30, 100, 300, 1000, 3000, 10000, 20000]) {
    ctx.strokeStyle = '#e5ebf4';
    ctx.beginPath(); ctx.moveTo(x(hz), 7); ctx.lineTo(x(hz), h - 20); ctx.stroke();
    ctx.fillStyle = '#56637a';
    ctx.fillText(bandLabel(hz), x(hz) - 7, h - 10);
  }
  const analysis = Array.from({ length: 240 }, (_, index) => 20 * 1000 ** (index / 239));
  const values = eqCurve(profile().eq, analysis);
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, '#6190db42'); fill.addColorStop(1, '#6190db02');
  ctx.beginPath(); ctx.moveTo(x(20), h - 20);
  analysis.forEach((hz, index) => ctx.lineTo(x(hz), y(values[index])));
  ctx.lineTo(x(20000), h - 20); ctx.fillStyle = fill; ctx.fill();
  ctx.beginPath();
  analysis.forEach((hz, index) => index ? ctx.lineTo(x(hz), y(values[index])) : ctx.moveTo(x(hz), y(values[index])));
  ctx.strokeStyle = '#4979c7'; ctx.lineWidth = 1.8; ctx.stroke();
  const centers = profile().eq.map((band) => band.hz);
  const anchors = eqCurve(profile().eq, centers);
  for (const [index, hz] of centers.entries()) {
    ctx.beginPath(); ctx.arc(x(hz), y(anchors[index]), 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#4979c7'; ctx.fill();
  }
}

const meterText = (value) => Number.isFinite(value) ? value.toFixed(1) : '—';
function showReading(frame) {
  for (const key of ['m', 's', 'i']) element(`loud-${key}`).textContent = meterText(frame[key]);
  element('loud-max').textContent = meterText(frame.maxMomentary);
  element('loud-lra').textContent = meterText(frame.lra);
  const target = Number(element('loudness-target').value);
  element('loud-target-delta').textContent = Number.isFinite(frame.i) ? `${signed(Number((frame.i - target).toFixed(1)))} LU` : '—';
  element('true-peak').textContent = meterText(frame.truePeak);
  for (const [index, side] of ['l', 'r'].entries()) {
    element(`level-${side}`).style.width = `${bounded((frame.rms[index] + 60) / 60 * 100, 0, 100, 0)}%`;
    element(`rms-${side}`).textContent = meterText(frame.rms[index]);
    element(`peak-${side}`).textContent = meterText(frame.peak[index]);
  }
  element('correlation').textContent = frame.corr === null ? '—' : signed(Number(frame.corr.toFixed(2)));
}

const left = new Float32Array(1024);
const right = new Float32Array(1024);
const bins = new Float32Array(4096);
const spectrogramHistory = [];
let scopeMode = 'polar';
function drawMonitors() {
  const scope = canvasContext('scope');
  if (scope) {
    const [ctx, w, h] = scope;
    const center = w / 2;
    const radius = Math.min(w, h) * 0.39;
    ctx.strokeStyle = '#d6e1f1';
    ctx.beginPath(); ctx.arc(center, h / 2, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(center - radius, h / 2); ctx.lineTo(center + radius, h / 2);
    ctx.moveTo(center, h / 2 - radius); ctx.lineTo(center, h / 2 + radius); ctx.stroke();
    if (!audio.paused && engine.scope) {
      engine.scope[0].getFloatTimeDomainData(left);
      engine.scope[1].getFloatTimeDomainData(right);
      ctx.fillStyle = '#4979c79c';
      for (let n = 0; n < left.length; n += 3) {
        const x = scopeMode === 'lissajous'
          ? center + left[n] * radius * 2
          : center + (left[n] - right[n]) * radius * 2;
        const y = scopeMode === 'lissajous'
          ? h / 2 - right[n] * radius * 2
          : h / 2 - (left[n] + right[n]) * radius * 2;
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  }
  const spectrum = canvasContext('spectrum');
  if (spectrum) {
    const [ctx, w, h] = spectrum;
    ctx.strokeStyle = '#d6e1f1'; ctx.fillStyle = '#56637a'; ctx.font = '9px monospace';
    const x = (hz) => Math.log10(hz / 20) / 3 * (w - 12) + 3;
    for (const hz of [30, 100, 300, 1000, 3000, 10000]) {
      ctx.beginPath(); ctx.moveTo(x(hz), 6); ctx.lineTo(x(hz), h - 16); ctx.stroke();
      ctx.fillText(bandLabel(hz), x(hz) - 4, h - 4);
    }
    for (const y of [h * 0.22, h * 0.46, h * 0.70, h - 16]) {
      ctx.beginPath(); ctx.moveTo(3, y); ctx.lineTo(w - 9, y); ctx.stroke();
    }
    if (!audio.paused && engine.spectrum) {
      engine.spectrum.getFloatFrequencyData(bins);
      const drawSpectrum = (data, color) => {
        ctx.beginPath();
        for (let px = 0; px <= w - 12; px++) {
          const hz = 20 * 1000 ** (px / (w - 12));
          const bin = Math.round(hz / (48000 / 8192));
          const linear = bounded((data[bin] + 100) / 78, 0, 1, 0);
          const y = h - 16 - linear * (h - 22);
          if (px) ctx.lineTo(px + 3, y);
          else ctx.moveTo(px + 3, y);
        }
        ctx.strokeStyle = color; ctx.stroke();
      };
      drawSpectrum(bins, '#4979c7');
      if (engine.channelSpectrum) {
        const leftBins = new Float32Array(4096); const rightBins = new Float32Array(4096);
        engine.channelSpectrum[0].getFloatFrequencyData(leftBins); engine.channelSpectrum[1].getFloatFrequencyData(rightBins);
        drawSpectrum(leftBins, '#3a8f75'); drawSpectrum(rightBins, '#d57d35');
      }
    }
  }
  const spectrogramCanvas = element('spectrogram');
  if (spectrogramCanvas && !audio.paused && engine.spectrum) {
    const size = spectrogramCanvas.getBoundingClientRect();
    const pixel = window.devicePixelRatio;
    const width = Math.max(2, Math.round(size.width * pixel));
    const height = Math.max(2, Math.round(size.height * pixel));
    if (spectrogramCanvas.width !== width || spectrogramCanvas.height !== height) {
      spectrogramCanvas.width = width;
      spectrogramCanvas.height = height;
    }
    const ctx = spectrogramCanvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    engine.spectrum.getFloatFrequencyData(bins);
    const previous = ctx.getImageData(0, 0, width, height - 1);
    ctx.putImageData(previous, 0, 1);
    const image = ctx.createImageData(width, 1);
    for (let px = 0; px < width; px++) {
      const hz = 20 * 1000 ** (px / Math.max(1, width - 1));
      const bin = Math.min(bins.length - 1, Math.max(0, Math.round(hz / (48000 / 8192))));
      const value = Math.round(bounded((bins[bin] + 100) / 70, 0, 1, 0) * 255);
      image.data[px * 4] = 40;
      image.data[px * 4 + 1] = 90 + value * 0.45;
      image.data[px * 4 + 2] = 150 + value * 0.4;
      image.data[px * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
}

for (const tab of document.querySelectorAll('[data-scope-mode]')) {
  tab.onclick = () => {
    scopeMode = tab.dataset.scopeMode;
    document.querySelectorAll('[data-scope-mode]').forEach((item) => item.classList.toggle('active', item === tab));
  };
}
element('loudness-target').onchange = () => showNotice(`已切换响度目标 ${element('loudness-target').value} LUFS`);

element('system-install').onclick = () => window.desktop.openSystemSetup('install')
  .catch(() => showNotice('无法打开 Equalizer APO 下载页面'));
element('system-device').onclick = () => window.desktop.openSystemSetup('device')
  .catch(() => showNotice('无法打开设备选择器，可从开始菜单启动 Equalizer APO Device Selector'));
element('system-refresh').onclick = () => void updateSystem();
element('system-toggle').onclick = () => void updateSystem(true);
element('choose-test-song').onclick = () => void chooseTestSong();
element('play').onclick = togglePlay;
const seek = element('seek');
seek.oninput = () => {
  if (!Number.isFinite(audio.duration)) return;
  seekPreview = audio.duration * seek.valueAsNumber / Number(seek.max);
  updateTransport();
};
seek.onchange = () => {
  if (!Number.isFinite(audio.duration)) return;
  queueTransportSeek(audio.duration * seek.valueAsNumber / Number(seek.max));
};
audio.addEventListener('timeupdate', updateTransport);
audio.addEventListener('ended', () => {
  if (guide?.ready) advanceAudition();
});
audio.addEventListener('loadedmetadata', () => {
  updateExcerptControls();
  updateTransport();
});
for (const event of ['pause', 'playing', 'emptied', 'waiting', 'seeking', 'seeked']) {
  audio.addEventListener(event, () => {
    updateTransport();
    updateGuidePlayback();
  });
}
audio.addEventListener('error', () => {
  if (testTrack === demoTrack) showNotice('内置试听片段加载失败');
  else {
    changeTestTrack(demoTrack);
    showNotice('这首歌无法播放，已切回内置试听');
  }
});
element('volume').value = Math.round(settings.volume * 100);
element('volume-read').textContent = `${element('volume').value}%`;
element('volume').oninput = (event) => {
  settings.volume = Number(event.target.value) / 100;
  element('volume-read').textContent = `${event.target.value}%`;
  activeSound();
  save(false);
};
element('volume').onchange = () => save();
element('amount').oninput = (event) => {
  profile().amount = Number(event.target.value) / 100;
  element('amount-read').textContent = `${event.target.value}%`;
  activeSound();
  save(false);
};
element('amount').onchange = () => save();
for (const [id, key, scale] of [
  ['crossfeed', 'crossfeed', 100],
  ['head-shadow', 'headShadowHz', 1],
  ['crossfeed-delay', 'crossfeedDelayMs', 1],
  ['reflection-gain', 'reflectionGain', 100],
]) {
  element(id).oninput = (event) => {
    const active = profile();
    active.spatial ??= {};
    active.spatial[key] = Number(event.target.value) / scale;
    const output = element(`${id}-read`);
    output.textContent = id === 'crossfeed' || id === 'reflection-gain'
      ? `${event.target.value}%`
      : id === 'head-shadow' ? `${event.target.value} Hz` : `${Number(event.target.value).toFixed(2)} ms`;
    activeSound();
    save(false);
  };
  element(id).onchange = () => save();
}
element('hrtf-open').onclick = async () => {
  try {
    const selected = await window.desktop.openHrtf();
    if (!selected) return;
    const spatial = profile().spatial ?? (profile().spatial = {});
    spatial.hrtf = {
      enabled: true,
      preset: '',
      path: selected.path,
      name: selected.name,
      azimuthDeg: spatial.hrtf?.azimuthDeg ?? 30,
      elevationDeg: spatial.hrtf?.elevationDeg ?? 0,
      mix: spatial.hrtf?.mix ?? 0.85,
    };
    renderMode();
    save();
    await loadHrtfProfile();
  } catch (error) {
    showNotice(`SOFA 导入失败：${error.message || '文件无法读取'}`);
  }
};
async function applyBundledHrtf(preset, label) {
  try {
    const selected = await window.desktop.hrtfPreset(preset);
    if (!selected) return;
    const spatial = profile().spatial ?? (profile().spatial = {});
    spatial.hrtf = {
      enabled: true,
      preset,
      path: selected.path,
      name: label,
      azimuthDeg: spatial.hrtf?.azimuthDeg ?? 30,
      elevationDeg: spatial.hrtf?.elevationDeg ?? 0,
      mix: spatial.hrtf?.mix ?? 0.85,
    };
    renderMode();
    save();
    await loadHrtfProfile();
  } catch (error) {
    showNotice(`${label} 加载失败：${error.message || '文件无法读取'}`);
  }
}
element('hrtf-default').onclick = () => void applyBundledHrtf('sadie-ii-d1-ku100', 'SADIE II KU100');
element('hrtf-kemar').onclick = () => void applyBundledHrtf('sadie-ii-d2-kemar', 'SADIE II KEMAR');
element('hrtf-generic').onclick = () => void applyBundledHrtf('generic', '内置通用 HRTF');
element('hrtf-enabled').onchange = (event) => {
  profile().spatial.hrtf.enabled = event.target.checked;
  activeSound();
  save();
};
for (const [id, key, scale] of [
  ['hrtf-azimuth', 'azimuthDeg', 1],
  ['hrtf-elevation', 'elevationDeg', 1],
  ['hrtf-mix', 'mix', 100],
]) {
  element(id).oninput = (event) => {
    const hrtf = profile().spatial.hrtf;
    hrtf[key] = Number(event.target.value) / scale;
    element(`${id}-read`).textContent = key === 'mix'
      ? `${event.target.value}%` : `${event.target.value}°`;
    if (hrtf.path) void loadHrtfProfile();
    else activeSound();
    save(false);
  };
  element(id).onchange = () => save();
}
element('compare').onclick = () => { bypass = !bypass; activeSound(); renderMode(); };
element('space-toggle').onclick = () => {
  const active = profile();
  selectMode(active.mode === 'off' ? lastSpatialMode.get(active.id) ?? 'wide' : 'off');
  element('space-toggle').focus();
};
for (const item of document.querySelectorAll('[data-page]')) {
  item.onclick = () => {
    const page = item.dataset.page;
    for (const name of ['effects', 'space']) {
      element(`${name}-page`).hidden = name !== page;
      const nav = document.querySelector(`[data-page="${name}"]`);
      if (name === page) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute('aria-current');
    }
    document.querySelector('.main-panel').scrollTop = 0;
    if (page === 'effects') drawEq();
  };
}
element('reset-eq').onclick = () => { profile().eq = neutralEQ(); activeSound(); refresh(); save(); };
element('reset-meter').onclick = () => { engine.resetMeter(); showNotice('已重置综合响度'); };
element('new-profile').onclick = () => openName('new');
element('rename').onclick = () => openName('rename');
element('duplicate').onclick = () => openName('duplicate');
function removeActiveProfile() {
  if (settings.profiles.length < 2 || !window.confirm(`删除方案「${profile().name}」？`)) return;
  settings.profiles = settings.profiles.filter((item) => item.id !== settings.active);
  settings.active = settings.profiles[0].id;
  refresh(); void loadHrtfProfile(); activeSound(); save();
}
element('remove').onclick = removeActiveProfile;
element('new-profile-visible').onclick = () => openName('new');
element('rename-profile-visible').onclick = () => openName('rename');
element('delete-profile-visible').onclick = removeActiveProfile;
element('name-cancel').onclick = () => names.close();
element('name-form').onsubmit = (event) => {
  event.preventDefault();
  const name = element('profile-name').value.trim();
  if (!name) return;
  if (naming === 'rename') profile().name = name;
  else {
    const id = crypto.randomUUID();
    const previous = naming === 'duplicate'
      ? structuredClone(profile()) : { eq: neutralEQ(), mode: 'off', amount: 0.55 };
    settings.profiles.push({ ...previous, id, name });
    settings.active = id;
    bypass = false;
  }
  names.close();
  refresh(); void loadHrtfProfile(); activeSound(); save();
};
element('balance-open').onclick = () => openGuide('balance');
element('compare-open').onclick = openComparison;
element('guide-open').onclick = () => openGuide('intro', true);
element('eq-guide').onclick = () => openGuide('eq');
element('guide-close').onclick = finishGuide;
element('compare-close').onclick = () => compareDialog.close();
compareDialog.addEventListener('close', () => {
  comparisonRunId += 1;
  comparisonNeutral = false;
  void restoreComparisonSystem();
});
element('compare-add-group').onclick = () => {
  comparison.groups.push({ reference: null, normal: null, referenceStart: 0, normalStart: 0 });
  comparison.result = null;
  renderComparison();
};
element('compare-full-track').onchange = (event) => {
  element('compare-seconds').disabled = event.target.checked;
  element('compare-segments').disabled = event.target.checked;
};
element('compare-reference-zip').onclick = () => void importComparisonZip('reference');
element('compare-normal-zip').onclick = () => void importComparisonZip('normal');
element('compare-analyze').onclick = () => void analyzeComparison();
element('compare-apply').onclick = () => applyComparison(false);
element('compare-save').onclick = () => applyComparison(true);
element('compare-form').onsubmit = (event) => event.preventDefault();
window.desktop.onHidden(() => {
  cancelTransportSeek();
  playbackRequest?.abort();
  stopThresholdTest();
  audio.pause();
  if (wizard.open) finishGuide();
});
wizard.addEventListener('close', () => {
  balancePlayback?.abort();
  stopThresholdTest();
  endAudition();
  guide = null;
  if (!settings.onboarded) {
    settings.onboarded = true;
    save();
  }
  refresh(); activeSound();
});
wizard.addEventListener('cancel', (event) => {
  if (guide?.calibration?.saving) event.preventDefault();
});
document.addEventListener('keydown', (event) => {
  if (event.code === 'Space' && !event.repeat && !wizard.open && !names.open
    && !event.target.closest('button,input,select,textarea')) {
    event.preventDefault();
    togglePlay();
  }
});

audio.src = demoTrack.url;
updateTransport();
refresh();
void loadHrtfProfile();
new ResizeObserver(drawEq).observe(element('eq-chart'));
setInterval(drawMonitors, 65);
if (!settings.onboarded) openGuide('intro', true);
void updateSystem();
