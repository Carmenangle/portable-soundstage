const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, protocol, shell, Tray } = require('electron');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { path7za } = require('7zip-bin');
const { createDemo } = require('./demo.cjs');
const { SystemAudio } = require('./system-audio.cjs');
const { inspectSofa, loadSofa } = require('./hrtf.cjs');

const product = require('./package.json');
const execFileAsync = promisify(execFile);
function unpackedPath(filename) {
  const marker = `${path.sep}app.asar${path.sep}`;
  return filename.includes(marker) ? filename.replace(marker, `${path.sep}app.asar.unpacked${path.sep}`) : filename;
}
const sevenZipExecutable = unpackedPath(path7za);
app.setName(product.productName);
const origin = 'soundstage://app';
const allowedAssets = new Set([
  'index.html', 'style.css', 'mobile-hrtf-data.js', 'jsfive-browser.js', 'mobile-bridge.js', 'app.mjs', 'audio.mjs', 'dsp.mjs', 'model.mjs', 'meters.mjs', 'balance.mjs',
]);
let saveQueue = Promise.resolve();
let audioQueue = Promise.resolve();
let system;
let quitting = false;
let tray;
let demo;
const comparisonTracks = new Map();
const sampleTracks = new Map();
const coverTracks = new Map();
let metadataModule;
const musicTypes = new Map([
  ['mp3', 'audio/mpeg'], ['wav', 'audio/wav'], ['flac', 'audio/flac'],
  ['m4a', 'audio/mp4'], ['mp4', 'audio/mp4'], ['aac', 'audio/aac'], ['ogg', 'audio/ogg'], ['opus', 'audio/ogg'],
]);
let selectedTrack;

app.setPath('userData', process.env.SOUNDSTAGE_DATA_DIR
  ? path.resolve(process.env.SOUNDSTAGE_DATA_DIR)
  : path.join(app.getPath('appData'), product.name));

protocol.registerSchemesAsPrivileged([{
  scheme: 'soundstage',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

function requestedRange(header, size) {
  if (!header) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;

  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? [start, end] : null;
}

function serveDemo(request) {
  const data = demo ??= createDemo();
  const range = request.headers.get('range');
  const bounds = requestedRange(range, data.length);
  if (!bounds) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.length}` } });
  }
  const [start, end] = bounds;
  const headers = {
    'Content-Type': 'audio/wav',
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
  };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${data.length}`;
  const body = request.method === 'HEAD' ? null : data.subarray(start, end + 1);
  return new Response(body, { status: range ? 206 : 200, headers });
}

async function serveTrack(request, id) {
  const track = selectedTrack?.id === id ? selectedTrack : comparisonTracks.get(id) ?? sampleTracks.get(id);
  if (!track || track.id !== id) return new Response(null, { status: 404 });
  try {
    const file = await fs.stat(track.path);
    if (!file.isFile()) return new Response(null, { status: 404 });
    const size = file.size;
    const range = request.headers.get('range');
    const bounds = requestedRange(range, size);
    if (!bounds) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const [start, end] = bounds;
    const headers = { 'Content-Type': track.type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(track.path, { start, end, signal: request.signal }));
    return new Response(body, {
      status: range ? 206 : 200, headers,
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

async function serveCover(request, id) {
  const cover = coverTracks.get(id);
  if (!cover) return new Response(null, { status: 404 });
  return new Response(cover.data, { status: 200, headers: { 'Content-Type': cover.type, 'Cache-Control': 'no-store' } });
}

async function extractCover(filename) {
  try {
    metadataModule ??= await import('music-metadata');
    const metadata = await metadataModule.parseFile(filename, { skipCovers: false });
    const picture = metadata.common.picture?.[0];
    if (!picture?.data?.length) return '';
    const id = randomUUID();
    coverTracks.set(id, { data: Buffer.from(picture.data), type: picture.format || 'image/jpeg' });
    return `/covers/${id}`;
  } catch {
    return '';
  }
}

function mainFrame(event) {
  return event.senderFrame?.url === `${origin}/index.html`;
}

function showWindow(window) {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function createTray(window) {
  const size = 32;
  const bitmap = Buffer.alloc(size * size * 4);
  for (let y = 3; y < 29; y++) {
    for (let x = 3; x < 29; x++) {
      if (Math.hypot(Math.max(8 - x, x - 23, 0), Math.max(8 - y, y - 23, 0)) > 5) continue;
      const bar = [10, 15, 21, 28].some((value, i) => x >= value - 2 && x < value
        && Math.abs(y - 15.5) < [3, 6, 8, 4][i]);
      const pixel = (y * size + x) * 4;
      bitmap.set(bar ? [255, 255, 255, 255] : [197, 122, 50, 255], pixel);
    }
  }
  tray = new Tray(nativeImage.createFromBitmap(bitmap, { width: size, height: size }));
  tray.setToolTip(product.productName);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `打开 ${product.productName}`, click: () => showWindow(window) },
    { label: '退出应用', click: () => app.quit() },
  ]));
  tray.on('click', () => showWindow(window));
}

function audioTask(task) {
  const pending = audioQueue.catch(() => {}).then(task);
  audioQueue = pending;
  return pending;
}

async function start() {
  const { bounded, normalizeSettings } = await import('./ui/model.mjs');
  const { effectiveBalanceGains } = await import('./ui/balance.mjs');
  let extractZip;
  try {
    ({ extract: extractZip } = await import('@electron-internal/extract-zip'));
  } catch {
    extractZip = null;
  }
  system = new SystemAudio(await import('./ui/dsp.mjs'));
  const stateDir = app.getPath('userData');
  const settingsPath = path.join(stateDir, 'settings.json');
  await fs.mkdir(stateDir, { recursive: true });
  let settings;
  try {
    const raw = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
    settings = normalizeSettings(raw);
    if (raw.balanceVersion !== 4 || raw.hearingVersion !== 4 || raw.eqVersion !== 2) {
      await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    settings = normalizeSettings();
  }

  protocol.handle('soundstage', (request) => {
    const url = new URL(request.url);
    if (url.host !== 'app') return new Response(null, { status: 404 });
    if (url.pathname === '/tracks/demo') return serveDemo(request);
    if (url.pathname.startsWith('/covers/')) return serveCover(request, url.pathname.slice(8));
    if (url.pathname.startsWith('/tracks/')) return serveTrack(request, url.pathname.slice(8));
    const name = url.pathname.slice(1);
    if (!allowedAssets.has(name)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(path.join(__dirname, 'ui', name)).href);
  });

  ipcMain.handle('settings:load', (event) => {
    if (mainFrame(event)) return settings;
  });
  ipcMain.handle('settings:save', (event, input) => {
    if (!mainFrame(event)) throw new Error('Invalid settings request');
    const next = normalizeSettings(input);
    const write = saveQueue.catch(() => {}).then(async () => {
      const temp = `${settingsPath}.tmp`;
      await fs.writeFile(temp, JSON.stringify(next, null, 2), 'utf8');
      await fs.rename(temp, settingsPath);
      settings = next;
    });
    saveQueue = write;
    return write;
  });
  ipcMain.handle('music:open', async (event) => {
    if (!mainFrame(event)) return null;
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: '选择测试歌曲',
      properties: ['openFile'],
      filters: [{ name: '音频文件', extensions: [...musicTypes.keys()] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const filename = result.filePaths[0];
    const extension = path.extname(filename).slice(1).toLowerCase();
    if (!musicTypes.has(extension)) throw new Error('不支持此音频格式');
    const id = randomUUID();
    selectedTrack = { id, path: filename, type: musicTypes.get(extension) };
    return { title: path.basename(filename, path.extname(filename)), url: `/tracks/${id}`, coverUrl: await extractCover(filename) };
  });
  ipcMain.handle('music:samples', async (event) => {
    if (!mainFrame(event)) return [];
    const candidates = [];
    const roots = ['C:\\CloudMusic', 'C:\\CloudMusic\\VipSongsDownload'];
    const visited = new Set();
    const auditionRanges = new Map([
      ['Tuxedo - Do It', { start: 159, end: 177, cycles: 1 }],
      ['Adele - Hello', { start: 67, end: 118, cycles: 2 }],
      ['Ed Sheeran - What Do I Know', { start: 33, end: 82, cycles: 1 }],
      ['Hiroyuki Sawano - A Letter', { start: 62, end: 102, cycles: 1 }],
      ['IU - Blueming', { start: 8, end: 85, cycles: 2 }],
      ['Jacob Tillberg - Heartless', { start: 22, end: 79, cycles: 2 }],
    ]);
    async function collect(directory) {
      let entries;
      try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const filename = path.join(directory, entry.name);
        if (entry.isDirectory()) await collect(filename);
        else {
          const extension = path.extname(entry.name).slice(1).toLowerCase();
          if (!musicTypes.has(extension) || visited.has(filename.toLowerCase())) continue;
          visited.add(filename.toLowerCase());
          const title = path.basename(entry.name, path.extname(entry.name));
          const range = auditionRanges.get(title) ?? { start: 0, end: null, cycles: 1 };
          candidates.push({ title, path: filename, ...range });
        }
      }
    }
    for (const root of roots) await collect(root);
    candidates.sort((left, right) => left.title.localeCompare(right.title, 'zh-CN'));
    const result = [];
    for (const candidate of candidates) {
      try {
        const file = await fs.stat(candidate.path);
        if (!file.isFile()) continue;
        const id = randomUUID();
        const extension = path.extname(candidate.path).slice(1).toLowerCase();
        const track = { ...candidate, id, type: musicTypes.get(extension) };
        sampleTracks.set(id, track);
        result.push({ id, title: candidate.title, url: `/tracks/${id}`, start: candidate.start, end: candidate.end, cycles: candidate.cycles,
          coverUrl: await extractCover(candidate.path) });
      } catch {
        // A sample is optional when its local file is absent.
      }
    }
    return result;
  });
  ipcMain.handle('music:openCompare', async (event, role) => {
    if (!mainFrame(event)) return null;
    if (!['reference', 'normal'].includes(role)) throw new Error('Invalid comparison role');
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: role === 'reference' ? '选择云视听参考音源' : '选择普通音源',
      properties: ['openFile'],
      filters: [{ name: '音频或视频文件', extensions: [...musicTypes.keys()] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return registerComparisonTrack(result.filePaths[0]);
  });
  ipcMain.handle('music:registerCompareFile', async (event, role, filename) => {
    if (!mainFrame(event)) return null;
    if (!['reference', 'normal'].includes(role) || typeof filename !== 'string') throw new Error('Invalid comparison file');
    return registerComparisonTrack(filename);
  });
  ipcMain.handle('hrtf:open', async (event) => {
    if (!mainFrame(event)) return null;
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: '选择 SOFA HRTF 文件',
      properties: ['openFile'],
      filters: [{ name: 'SOFA HRTF 文件', extensions: ['sofa'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return inspectSofa(result.filePaths[0]);
  });
  ipcMain.handle('hrtf:default', async (event) => {
    if (!mainFrame(event)) return null;
    const filename = path.join(__dirname, 'assets', 'default-hrtf.sofa');
    return inspectSofa(filename);
  });
  ipcMain.handle('hrtf:preset', async (event, preset) => {
    if (!mainFrame(event) || typeof preset !== 'string') return null;
    const presets = {
      'sadie-ii-d1-ku100': ['default-hrtf.sofa', 'SADIE II KU100'],
      'sadie-ii-d2-kemar': ['sadie-ii-d2-kemar.sofa', 'SADIE II KEMAR'],
      generic: ['generic-hrtf.sofa', '内置通用 HRTF'],
    };
    const entry = presets[preset];
    if (!entry) throw new Error('未知 HRTF 预设');
    const selected = await inspectSofa(path.join(__dirname, 'assets', entry[0]));
    return { ...selected, preset, name: entry[1] };
  });
  ipcMain.handle('hrtf:inspect', async (event, filename) => {
    if (!mainFrame(event) || typeof filename !== 'string') return null;
    return inspectSofa(filename);
  });
  ipcMain.handle('hrtf:load', async (event, filename, azimuth, elevation, mix) => {
    if (!mainFrame(event) || typeof filename !== 'string') return null;
    return loadSofa(filename, azimuth, elevation, mix);
  });

  function registerComparisonTrack(filename) {
      const extension = path.extname(filename).slice(1).toLowerCase();
      if (!musicTypes.has(extension)) throw new Error('不支持此音频格式');
      const id = randomUUID();
      const track = { id, path: filename, type: musicTypes.get(extension) };
      comparisonTracks.set(id, track);
      const title = path.basename(filename, path.extname(filename));
      const key = title.normalize('NFKC').toLocaleLowerCase()
        .replace(/[([{【（].*?[)\]}】）]/gu, ' ')
        .replace(/云视听音频|参考音源|普通音源|original|audio/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, '');
      return { title, key, url: `/tracks/${id}` };
  }

  async function importComparisonZipFromPath(zipPath) {
    const archiveExtension = typeof zipPath === 'string' ? path.extname(zipPath).toLowerCase() : '';
    if (!['.zip', '.rar', '.7z'].includes(archiveExtension)) {
      throw new Error('请选择 ZIP、RAR 或 7Z 压缩包。');
    }
    try {
      const archive = await fs.stat(zipPath);
      if (!archive.isFile()) throw new Error('压缩包路径不是文件。');
    } catch (error) {
      throw new Error(`无法读取压缩包：${error.message}`);
    }
    const extraction = path.join(stateDir, 'comparison-zips', randomUUID());
    await fs.mkdir(extraction, { recursive: true });
    let extracted = false;
    let lastError;
    const resetExtraction = async () => {
      await fs.rm(extraction, { recursive: true, force: true });
      await fs.mkdir(extraction, { recursive: true });
    };
    try {
      await execFileAsync(sevenZipExecutable, ['x', '-y', `-o${extraction}`, zipPath], {
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
      extracted = true;
    } catch (error) {
      lastError = error;
      await resetExtraction();
    }
    if (!extracted && archiveExtension === '.zip' && extractZip) {
      try {
        await extractZip(zipPath, { dir: extraction });
        extracted = true;
      } catch (error) {
        lastError = error;
        await resetExtraction();
      }
    }
    if (!extracted && archiveExtension === '.zip') try {
      await execFileAsync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
        "$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath $env:SOUNDSTAGE_ZIP_SOURCE -DestinationPath $env:SOUNDSTAGE_ZIP_DEST -Force",
      ], {
        windowsHide: true,
        env: { ...process.env, SOUNDSTAGE_ZIP_SOURCE: zipPath, SOUNDSTAGE_ZIP_DEST: extraction },
        maxBuffer: 2 * 1024 * 1024,
      });
      extracted = true;
    } catch (error) {
      lastError = error;
    }
    if (!extracted && archiveExtension === '.zip') {
      try {
        await execFileAsync('tar.exe', ['-xf', zipPath, '-C', extraction], {
          windowsHide: true,
          maxBuffer: 2 * 1024 * 1024,
        });
        extracted = true;
      } catch (error) {
        lastError = error;
        await resetExtraction();
      }
    }
    if (!extracted) {
      const detail = String(lastError?.stderr || lastError?.message || '未知解压错误').trim();
      throw new Error(`压缩包解压失败：${detail}`);
    }
    const files = [];
    async function collect(directory) {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) await collect(full);
        else if (musicTypes.has(path.extname(entry.name).slice(1).toLowerCase())) files.push(full);
      }
    }
    await collect(extraction);
    if (!files.length) throw new Error('压缩包内没有支持的音频文件。支持 WAV、FLAC、MP3、M4A、MP4、AAC、OGG、OPUS。');
    return files.sort((left, right) => left.localeCompare(right, 'zh-CN')).map(registerComparisonTrack);
  }

  ipcMain.handle('music:importCompareZip', async (event, role) => {
    if (!mainFrame(event)) return null;
    if (!['reference', 'normal'].includes(role)) throw new Error('Invalid comparison role');
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: role === 'reference' ? '导入云视听参考音源压缩包' : '导入普通音源压缩包',
      properties: ['openFile'],
      filters: [{ name: '压缩包', extensions: ['zip', 'rar', '7z'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return importComparisonZipFromPath(result.filePaths[0]);
  });
  ipcMain.handle('music:importCompareZipFile', async (event, role, zipPath) => {
    if (!mainFrame(event)) return null;
    if (!['reference', 'normal'].includes(role)) throw new Error('Invalid comparison role');
    return importComparisonZipFromPath(zipPath);
  });
  ipcMain.handle('system:status', (event) => {
    if (!mainFrame(event)) return;
    return audioTask(() => system.detect());
  });
  ipcMain.handle('system:toggle', (event, enabled) => {
    if (!mainFrame(event)) return;
    return audioTask(async () => {
      if (enabled !== true) return system.disconnect();
      if (system.connected) return system.status();
      await system.connect();
      try {
        await system.apply(settings.profiles.find((profile) => profile.id === settings.active),
          effectiveBalanceGains(settings), 0);
      } catch (error) {
        await system.disconnect();
        throw error;
      }
      return system.status();
    });
  });
  ipcMain.handle('system:apply', (event, payload) => {
    if (!mainFrame(event) || quitting) return;
    const normalized = normalizeSettings({ profiles: [{ ...payload?.profile, id: 'preview' }],
      balanceVersion: 4, balance: payload?.balance, balanceOverrides: payload?.balanceOverrides, hearingVersion: 4,
      hearing: payload?.hearing, hearingByEar: payload?.hearingByEar });
    const gain = bounded(payload?.previewGain, -30, 0, 0);
    return audioTask(() => system.apply(normalized.profiles[0], effectiveBalanceGains(normalized), gain));
  });
  ipcMain.handle('system:setup', async (event, action) => {
    if (!mainFrame(event)) return;
    if (action === 'install') return shell.openExternal('https://sourceforge.net/projects/equalizerapo/');
    if (action === 'device') {
      const selector = await audioTask(async () => {
        await system.detect();
        return system.selector();
      });
      if (!selector) throw new Error('找不到 Equalizer APO 设备选择器。');
      const error = await shell.openPath(selector);
      if (error) throw new Error(error);
    }
  });

  const window = new BrowserWindow({
    title: product.productName,
    width: 1280,
    height: 860,
    minWidth: 940,
    minHeight: 650,
    backgroundColor: '#f6f8fc',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true },
  });
  window.removeMenu();
  createTray(window);
  let closeDialogOpen = false;
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (closeDialogOpen) return;
    closeDialogOpen = true;
    dialog.showMessageBox(window, {
      type: 'question',
      title: product.productName,
      message: '要隐藏到系统托盘吗？',
      detail: '隐藏后系统音效继续生效。退出会关闭本应用的系统音效。',
      buttons: ['隐藏到托盘', '退出应用', '取消'],
      defaultId: 0,
      cancelId: 2,
    }).then(({ response }) => {
      if (response === 0) {
        window.webContents.send('window:hidden');
        window.hide();
      }
      if (response === 1) app.quit();
    }).finally(() => { closeDialogOpen = false; });
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    if (target !== `${origin}/index.html`) event.preventDefault();
  });
  await window.loadURL(`${origin}/index.html`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    showWindow(window);
  });
  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox(`${product.productName} 启动失败`, error.message);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    Promise.allSettled([saveQueue, audioTask(() => system?.disconnect())]).then(([, audioResult]) => {
      if (audioResult.status === 'rejected') dialog.showErrorBox('关闭系统音效失败', audioResult.reason.message);
      tray?.destroy();
      app.quit();
    });
  });
}
