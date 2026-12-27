/*! CRT Sim Desktop — output window: captures a screen/window and runs the CRT engine on it. MIT License. */
(async function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  const kind = q.get('kind') || 'window';
  const test = q.get('test') === '1';
  const video = document.getElementById('src');
  const msg = document.getElementById('msg');
  const showMsg = t => { msg.textContent = t; msg.hidden = false; msg.style.display = 'block'; window.crt.status(t); };

  const init = await window.crt.init();
  let state = init.state, extras = { customLuts: init.customLuts, customPresets: init.customPresets };
  const isMac = init.platform.platform === 'darwin';
  document.getElementById('ct-key').textContent = isMac ? '⌘⌥E' : 'Ctrl+Alt+E';

  // ---- engine (media mode only: the captured stream is a <video>)
  const engine = new CRTSim.Engine({
    topFrame: false,
    lutLoader: async id => {
      const r = await window.crt.lut(id);
      if (!r) return null;
      if (r.b64) return CRTSim.decodeBinLut(CRTSim.b64ToU8(r.b64).buffer);
      const u8 = r.bin instanceof Uint8Array ? r.bin : new Uint8Array(r.bin);
      return CRTSim.decodeBinLut(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
    }
  });
  function apply() {
    const s = CRTSimData.resolveSettings(state, extras.customPresets);
    s.mode = 'media'; s.mediaVideo = true; s.mediaCanvas = false;
    if (kind === 'screen') s.mediaAspect = 'stretch';   // the overlay must line up 1:1 with what is underneath
    engine.update(s);
  }
  window.crt.onState(s => { state = s; apply(); });
  window.crt.onExtras(x => { extras = x; engine.luts.clear(); apply(); });
  window.crt.onCrop(c => { video.setAttribute('data-crtsim-crop', c.map(v => v.toFixed(5)).join(',')); for (const it of engine.media.items.values()) it.dirty = true; });
  window.crt.onEdit(on => document.body.classList.toggle('editing', on));
  window.crt.onClickThrough(on => { document.body.classList.toggle('ct', on); if (on) { document.body.classList.remove('ct'); void document.body.offsetWidth; document.body.classList.add('ct'); } });
  addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('editing')) window.crt.exitEdit(); });

  // ---- source stream
  let stream;
  try {
    if (test) stream = testPattern();
    else stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60, max: 60 }, cursor: 'never' }, audio: false });
  } catch (e) {
    const hint = isMac ? '请在“系统设置 → 隐私与安全性 → 屏幕与系统录音”里允许 CRT Sim，然后重新打开它。' : '请确认系统允许屏幕捕获。';
    showMsg(`无法捕获画面（${e.name || e}）。${hint}`);
    return;
  }
  video.srcObject = stream;
  const track = stream.getVideoTracks()[0];
  track.addEventListener('ended', () => showMsg('捕获已结束：源窗口可能已关闭。'));
  try { await video.play(); } catch (e) { /* autoplay with muted video is allowed */ }
  video.addEventListener('loadedmetadata', () => { if (kind === 'window') window.crt.resizeToSource(video.videoWidth, video.videoHeight); }, { once: true });
  apply();

  // ---- status (fps of the captured stream) for the control console
  let frames = 0, last = performance.now();
  const tick = () => { frames++; video.requestVideoFrameCallback(tick); };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick);
  setInterval(() => {
    const now = performance.now(), fps = Math.round(frames * 1000 / (now - last)); frames = 0; last = now;
    const failed = [...engine.media.items.values()].find(it => it.failed);
    window.crt.status(failed ? `渲染失败：${failed.failed}` : `${video.videoWidth}×${video.videoHeight} · ${fps} fps`);
  }, 1000);

  /** Synthetic 60 fps source used by `--test-pattern` (development without OS screen capture). */
  function testPattern() {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d'); let t = 0;
    (function draw() {
      t++;
      const grd = g.createLinearGradient(0, 0, 1280, 0); grd.addColorStop(0, '#101020'); grd.addColorStop(1, '#302050');
      g.fillStyle = grd; g.fillRect(0, 0, 1280, 720);
      ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'].forEach((col, i) => { g.fillStyle = col; g.fillRect(80 + i * 160, 300, 160, 220); });
      g.fillStyle = '#ffffff'; g.font = 'bold 96px sans-serif'; g.fillText('CRT SIM DESKTOP', 120, 200);
      g.fillStyle = '#74ffb4'; g.font = '32px monospace'; g.fillText('TEST PATTERN · frame ' + t, 120, 620);
      g.fillStyle = '#ffd24d'; g.beginPath(); g.arc(640 + Math.sin(t / 40) * 400, 640, 30, 0, Math.PI * 2); g.fill();
      requestAnimationFrame(draw);
    })();
    return c.captureStream(60);
  }
})();
