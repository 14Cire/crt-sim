/*!
 * CRT Sim Desktop — Electron main process. MIT License.
 *
 * Two kinds of output:
 *  - "screen": a click-through, always-on-top overlay over a display (or a region of it) that shows a
 *              CRT-processed live capture of that display. The overlay is excluded from capture with
 *              setContentProtection(true) (Windows: WDA_EXCLUDEFROMCAPTURE). On macOS 15+ ScreenCaptureKit
 *              ignores that flag, so the UI warns and recommends window capture there.
 *  - "window": a normal window that shows a CRT-processed capture of one application window. Window
 *              capture never contains other windows, so it works everywhere and can be laid over the
 *              source window with click-through enabled.
 */
'use strict';
const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer, session, screen, systemPreferences, shell, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const darwinMajor = isMac ? parseInt(os.release(), 10) : 0;      // Darwin 24 = macOS 15
const macExclusionBroken = isMac && darwinMajor >= 24;
const CHECK_DIR = (process.argv.find(a => a.startsWith('--self-check=')) || '').slice(13);   // start once with a test picture, write what was seen to this folder, quit
const TEST_PATTERN = !!CHECK_DIR || process.argv.includes('--test-pattern');      // synthetic source, for development without screen capture

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
if (CHECK_DIR) {                                                  // build machines have no GPU: draw WebGL in software
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}

// ---------------------------------------------------------------------------
// Persistent store (userData/settings.json)
// ---------------------------------------------------------------------------
const STORE_FILE = () => path.join(app.getPath('userData'), 'settings.json');
let store = {
  state: { preset: 'sony-pvm-20m4', overrides: {}, lockLines: false, lockAspect: false },
  customLuts: {}, customPresets: {},
  regions: {},                 // displayId -> {x, y, width, height} (absolute DIP)
  windowOpts: { alwaysOnTop: false }
};
function loadStore() {
  try { store = Object.assign(store, JSON.parse(fs.readFileSync(STORE_FILE(), 'utf8'))); } catch (e) { /* first run */ }
}
let saveTimer = 0;
function saveStore() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.mkdirSync(path.dirname(STORE_FILE()), { recursive: true }); fs.writeFileSync(STORE_FILE(), JSON.stringify(store, null, 2)); } catch (e) { console.error(e); } }, 250);
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------
const PRELOAD = path.join(__dirname, 'preload.js');
const ICON = path.join(__dirname, 'build', 'icon.png');
let control = null, tray = null;
const outputs = new Map();     // id -> output record
let outSeq = 0, hidden = false;

function broadcast(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}

function outputsSummary() {
  return [...outputs.values()].map(o => ({ id: o.id, kind: o.kind, name: o.name, region: o.region, edit: o.edit, clickThrough: o.clickThrough, alwaysOnTop: o.win.isAlwaysOnTop(), status: o.status || '' }));
}
function notifyOutputs() { if (control && !control.isDestroyed()) control.webContents.send('outputs', outputsSummary()); refreshTray(); }

function createControl() {
  if (control && !control.isDestroyed()) { control.show(); control.focus(); return; }
  control = new BrowserWindow({
    width: 1180, height: 820, minWidth: 900, minHeight: 600, title: 'CRT Sim', backgroundColor: '#0b0d0c', icon: ICON, show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  control.loadFile(path.join(__dirname, 'renderer', 'control.html'));
  control.once('ready-to-show', () => control.show());
  control.on('closed', () => { control = null; });
}

function displayFor(src) {
  return screen.getAllDisplays().find(d => String(d.id) === String(src.display_id)) || screen.getPrimaryDisplay();
}

/** Each output gets its own in-memory session so its getDisplayMedia() call is answered with its own source. */
function sessionFor(id, sourceId) {
  const ses = session.fromPartition('crtout-' + id);
  ses.setDisplayMediaRequestHandler(async (_req, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
      const src = sources.find(s => s.id === sourceId);
      if (src) callback({ video: src }); else callback({});
    } catch (e) { console.error(e); callback({}); }
  }, { useSystemPicker: false });
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media' || perm === 'display-capture'));
  return ses;
}

function cropFor(o) {
  if (o.kind !== 'screen') return [0, 0, 1, 1];
  const d = o.display.bounds, b = o.win.getBounds();
  return [(b.x - d.x) / d.width, (b.y - d.y) / d.height, (b.x + b.width - d.x) / d.width, (b.y + b.height - d.y) / d.height].map(v => Math.min(1, Math.max(0, v)));
}
function sendCrop(o) { if (!o.win.isDestroyed()) o.win.webContents.send('crop', cropFor(o)); }

function startOutput({ sourceId, kind, name, region, displayId }) {
  const id = ++outSeq;
  const o = { id, kind, name: name || (kind === 'screen' ? '屏幕' : '窗口'), sourceId, region: !!region, edit: false, clickThrough: kind === 'screen' };
  const ses = TEST_PATTERN ? undefined : sessionFor(id, sourceId);
  const webPreferences = { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false, session: ses };

  if (kind === 'screen') {
    const disp = displayFor({ display_id: displayId });
    o.display = disp;
    let b = disp.bounds;
    if (region) {
      const saved = store.regions[String(disp.id)];
      b = saved || { x: Math.round(disp.bounds.x + disp.bounds.width * 0.2), y: Math.round(disp.bounds.y + disp.bounds.height * 0.15), width: Math.round(disp.bounds.width * 0.6), height: Math.round(disp.bounds.width * 0.45) };
    }
    o.win = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: false, backgroundColor: '#000000',
      alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, enableLargerThanScreen: true, show: false,
      title: 'CRT Sim Overlay', type: isMac ? 'panel' : undefined, roundedCorners: false, webPreferences
    });
    o.win.setAlwaysOnTop(true, 'screen-saver');
    if (isMac) o.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    o.win.setIgnoreMouseEvents(true);
    o.win.setContentProtection(true);            // keep the overlay out of its own capture
    o.win.setBounds(b);                          // some platforms clamp the initial size to the work area
    const upd = () => { sendCrop(o); if (o.region && o.edit) { store.regions[String(disp.id)] = o.win.getBounds(); saveStore(); } };
    o.win.on('move', upd); o.win.on('resize', upd);
  } else {
    const w = 960, h = 720;
    o.win = new BrowserWindow({ width: w, height: h, minWidth: 240, minHeight: 180, title: 'CRT · ' + o.name, backgroundColor: '#000000', icon: ICON, show: false, alwaysOnTop: !!store.windowOpts.alwaysOnTop, webPreferences });
    o.clickThrough = false;
  }

  o.win.on('page-title-updated', e => e.preventDefault());   // keep "CRT · <source>" (also used to hide our own windows from the source list)
  o.win.loadFile(path.join(__dirname, 'renderer', 'output.html'), { query: { id: String(id), kind, name: o.name, test: TEST_PATTERN ? '1' : '' } });
  o.win.once('ready-to-show', () => { if (!hidden) (kind === 'screen' ? o.win.showInactive() : o.win.show()); sendCrop(o); });
  o.win.webContents.on('did-finish-load', () => sendCrop(o));
  o.win.on('closed', () => { outputs.delete(id); notifyOutputs(); });
  outputs.set(id, o);
  notifyOutputs();
  return id;
}

function stopOutput(id) { const o = outputs.get(id); if (o && !o.win.isDestroyed()) o.win.close(); }
function stopAll() { for (const id of [...outputs.keys()]) stopOutput(id); }

/** Region overlay: edit mode makes it movable/resizable; window output: toggles click-through. */
function toggleEdit(id) {
  const list = id ? [outputs.get(id)].filter(Boolean) : [...outputs.values()];
  for (const o of list) {
    if (o.kind === 'screen') {
      if (!o.region) continue;
      o.edit = !o.edit;
      o.win.setIgnoreMouseEvents(!o.edit);
      o.win.setFocusable(o.edit);
      o.win.setResizable(o.edit);
      o.win.setMovable(o.edit);
      if (o.edit) o.win.focus();
      o.win.webContents.send('edit', o.edit);
      if (!o.edit) { store.regions[String(o.display.id)] = o.win.getBounds(); saveStore(); }
    } else {
      setClickThrough(o, !o.clickThrough);
    }
  }
  notifyOutputs();
}

function setClickThrough(o, on) {
  o.clickThrough = !!on;
  o.win.setIgnoreMouseEvents(o.clickThrough);
  if (o.clickThrough) o.win.setAlwaysOnTop(true, 'floating');
  o.win.webContents.send('clickthrough', o.clickThrough);
}

function toggleHidden() {
  hidden = !hidden;
  for (const o of outputs.values()) { if (hidden) o.win.hide(); else (o.kind === 'screen' ? o.win.showInactive() : o.win.show()); }
  refreshTray(); notifyOutputs();
}

// ---------------------------------------------------------------------------
// Tray & shortcuts
// ---------------------------------------------------------------------------
const SHORTCUTS = { toggle: 'CommandOrControl+Alt+C', edit: 'CommandOrControl+Alt+E', stop: 'CommandOrControl+Alt+X' };

function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开控制台', click: createControl },
    { type: 'separator' },
    { label: hidden ? '显示 CRT 画面' : '隐藏 CRT 画面', accelerator: SHORTCUTS.toggle, enabled: outputs.size > 0, click: toggleHidden },
    { label: '编辑区域 / 切换点击穿透', accelerator: SHORTCUTS.edit, enabled: outputs.size > 0, click: () => toggleEdit() },
    { label: '停止全部', accelerator: SHORTCUTS.stop, enabled: outputs.size > 0, click: stopAll },
    { type: 'separator' },
    { label: '退出 CRT Sim', role: 'quit' }
  ]));
  tray.setToolTip(`CRT Sim · ${outputs.size} 个画面${hidden ? '（已隐藏）' : ''}`);
}

function createTray() {
  let img = nativeImage.createFromPath(path.join(__dirname, 'build', isMac ? 'trayTemplate.png' : 'tray.png'));
  if (img.isEmpty()) img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  if (isMac) img.setTemplateImage(true);
  tray = new Tray(img);
  tray.on('click', () => { if (!isMac) createControl(); });
  refreshTray();
}

function registerShortcuts() {
  const ok = [];
  ok.push(globalShortcut.register(SHORTCUTS.toggle, toggleHidden));
  ok.push(globalShortcut.register(SHORTCUTS.edit, () => toggleEdit()));
  ok.push(globalShortcut.register(SHORTCUTS.stop, stopAll));
  if (ok.includes(false)) console.warn('Some global shortcuts could not be registered (already in use).');
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function platformInfo() {
  let screenAccess = 'granted';
  if (isMac && systemPreferences.getMediaAccessStatus) { try { screenAccess = systemPreferences.getMediaAccessStatus('screen'); } catch (e) { screenAccess = 'unknown'; } }
  return { platform: process.platform, darwinMajor, macExclusionBroken, screenAccess, testPattern: TEST_PATTERN, shortcuts: SHORTCUTS, version: app.getVersion() };
}

ipcMain.handle('crt:init', () => ({ state: store.state, customLuts: store.customLuts, customPresets: store.customPresets, windowOpts: store.windowOpts, platform: platformInfo(), outputs: outputsSummary() }));

ipcMain.on('crt:setState', (_e, state) => { store.state = state; saveStore(); broadcast('state', state); });

ipcMain.handle('crt:sources', async () => {
  if (TEST_PATTERN) return [{ id: 'test:pattern', name: '测试图案（开发模式）', kind: 'screen', displayId: String(screen.getPrimaryDisplay().id), thumbnail: '' }];
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 }, fetchWindowIcons: false });
  return sources
    .filter(s => !/^CRT (Sim|·)/.test(s.name))                // never offer our own windows
    .map(s => ({ id: s.id, name: s.name, kind: s.id.startsWith('screen:') ? 'screen' : 'window', displayId: s.display_id, thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '' }));
});

ipcMain.handle('crt:start', (_e, spec) => startOutput(spec));
ipcMain.on('crt:stop', (_e, id) => stopOutput(id));
ipcMain.on('crt:stopAll', stopAll);
ipcMain.on('crt:toggleEdit', (_e, id) => toggleEdit(id));
ipcMain.on('crt:exitEdit', (e) => { for (const o of outputs.values()) if (o.win.webContents === e.sender && o.edit) toggleEdit(o.id); });
ipcMain.on('crt:setClickThrough', (_e, { id, on }) => { const o = outputs.get(id); if (o && o.kind === 'window') { setClickThrough(o, on); notifyOutputs(); } });
ipcMain.on('crt:setAlwaysOnTop', (_e, { id, on }) => {
  const o = outputs.get(id); if (!o || o.kind !== 'window') return;
  o.win.setAlwaysOnTop(!!on, 'floating'); store.windowOpts.alwaysOnTop = !!on; saveStore(); notifyOutputs();
});
ipcMain.on('crt:status', (e, status) => { for (const o of outputs.values()) if (o.win.webContents === e.sender) { o.status = status; } notifyOutputs(); });
ipcMain.on('crt:resizeToSource', (e, { w, h }) => {
  for (const o of outputs.values()) if (o.win.webContents === e.sender && o.kind === 'window' && !o.sized) {
    o.sized = true;
    const wa = screen.getDisplayMatching(o.win.getBounds()).workArea;
    const k = Math.min(1, (wa.width * 0.8) / w, (wa.height * 0.8) / h);
    o.win.setContentSize(Math.max(320, Math.round(w * k)), Math.max(240, Math.round(h * k)));
  }
});

ipcMain.handle('crt:lut', (_e, id) => {
  if (String(id).startsWith('custom:')) { const e = store.customLuts[String(id).slice(7)]; return e ? { b64: e.b64 } : null; }
  const file = path.join(__dirname, 'shared', 'luts', path.basename(String(id)) + '.bin');
  try { return { bin: fs.readFileSync(file) }; } catch (e) { return null; }
});
ipcMain.handle('crt:addLut', (_e, { name, b64, size }) => {
  const id = Date.now().toString(36); store.customLuts[id] = { name, b64, size }; saveStore();
  broadcast('extras', { customLuts: store.customLuts, customPresets: store.customPresets }); return id;
});
ipcMain.handle('crt:deleteLut', (_e, id) => { delete store.customLuts[id]; saveStore(); broadcast('extras', { customLuts: store.customLuts, customPresets: store.customPresets }); });
ipcMain.handle('crt:addPreset', (_e, { name, params }) => {
  const id = Date.now().toString(36); store.customPresets[id] = { name, params }; saveStore();
  broadcast('extras', { customLuts: store.customLuts, customPresets: store.customPresets }); return id;
});
ipcMain.handle('crt:deletePreset', (_e, id) => { delete store.customPresets[id]; saveStore(); broadcast('extras', { customLuts: store.customLuts, customPresets: store.customPresets }); });
ipcMain.on('crt:openScreenPrefs', () => {
  if (isMac) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  else if (isWin) shell.openExternal('ms-settings:privacy');
});
ipcMain.on('crt:openUrl', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', createControl);

app.whenReady().then(() => {
  loadStore();
  if (isWin) app.setAppUserModelId('local.crtsim.desktop');
  createTray();
  registerShortcuts();
  createControl();
  screen.on('display-removed', () => { for (const o of outputs.values()) if (o.kind === 'screen' && !screen.getAllDisplays().some(d => d.id === o.display.id)) stopOutput(o.id); });
  app.on('activate', createControl);
});

/** `--self-check=<folder>`: used after packaging. Opens the console and one CRT window with the test picture,
 *  saves a picture of each plus self-check.json, and quits. Exit code 0 means the CRT window was drawing. */
async function selfCheck(dir) {
  const wait = ms => new Promise(r => setTimeout(r, ms)), errors = [];
  app.on('web-contents-created', (_e, wc) => wc.on('console-message', ev => { if (ev.level === 'error') errors.push(ev.message); }));
  fs.mkdirSync(dir, { recursive: true });
  await wait(2500);
  const id = startOutput({ sourceId: 'test:pattern', kind: 'window', name: 'self-check' });
  let status = '';
  for (let i = 0; i < 40 && !/[1-9]\d* fps/.test(status); i++) { await wait(500); status = outputs.get(id)?.status || ''; }
  await wait(1500);
  const shots = [];
  for (const w of BrowserWindow.getAllWindows()) {
    const f = w === control ? 'console.png' : 'crt.png';
    try { fs.writeFileSync(path.join(dir, f), (await w.webContents.capturePage()).toPNG()); shots.push(f); } catch (e) { errors.push(String(e)); }
  }
  status = outputs.get(id)?.status || status;
  const ok = / fps/.test(status) && !/失败/.test(status) && shots.length === 2;
  fs.writeFileSync(path.join(dir, 'self-check.json'), JSON.stringify({ ok, status, errors, shots, platform: process.platform, arch: process.arch, os: os.release(), version: app.getVersion(), electron: process.versions.electron, gpu: app.getGPUFeatureStatus() }, null, 2));
  app.exit(ok ? 0 : 1);
}
if (CHECK_DIR) app.whenReady().then(() => selfCheck(CHECK_DIR)).catch(e => { console.error(e); app.exit(1); });

app.on('window-all-closed', () => { /* keep running in the tray */ });
app.on('will-quit', () => { globalShortcut.unregisterAll(); });

module.exports = { startOutput };   // used by the test harness
