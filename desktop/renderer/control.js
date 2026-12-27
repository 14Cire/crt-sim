/*! CRT Sim Desktop — control console. MIT License. */
(async function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const init = await window.crt.init();
  const P = init.platform;
  const keyLabel = k => P.platform === 'darwin' ? k.replace('CommandOrControl', '⌘').replace('Alt', '⌥').replace(/\+/g, '') : k.replace('CommandOrControl', 'Ctrl');
  $('ver').textContent = 'v' + P.version + (P.testPattern ? ' · 测试图案模式' : '');
  $('keys').innerHTML = '';
  for (const [k, label] of [['toggle', '显示 / 隐藏'], ['edit', '编辑区域 / 点击穿透'], ['stop', '停止全部']]) {
    const span = document.createElement('span'); const kb = document.createElement('kbd'); kb.textContent = keyLabel(P.shortcuts[k]);
    span.append(kb, ' ' + label); $('keys').appendChild(span);
  }
  if (P.platform === 'darwin' && P.screenAccess !== 'granted' && !P.testPattern) $('perm').hidden = false;
  $('openPrefs').onclick = () => window.crt.openScreenPrefs();
  for (const a of document.querySelectorAll('a[data-url]')) a.onclick = e => { e.preventDefault(); window.crt.openUrl(a.dataset.url); };

  // ---------------- CRT settings panel (shared with the browser extension)
  let extras = { customLuts: init.customLuts, customPresets: init.customPresets };
  let lastLocalEdit = 0;
  const panel = CRTPanel.create($('panel'), {
    state: init.state, customLuts: extras.customLuts, customPresets: extras.customPresets,
    hidden: ['mode', 'reflow', 'aspect', 'beamBlurV', 'mediaVideo', 'mediaCanvas'],
    titles: { general: '性能', geo: '画面', media: '捕获画面' },
    onChange: st => { lastLocalEdit = Date.now(); throttledSet(st); },
    onSavePreset: (name, params) => window.crt.addPreset(name, params),
    onDeletePreset: id => window.crt.deletePreset(id)
  });
  let pending = null, timer = 0;
  function throttledSet(st) { pending = st; if (timer) return; timer = setTimeout(() => { timer = 0; window.crt.setState(pending); }, 33); }
  window.crt.onState(s => { if (Date.now() - lastLocalEdit > 800) panel.setState(s); });
  window.crt.onExtras(x => { extras = x; panel.setExtras(x); renderLuts(); });

  // ---------------- sources
  let tab = 'screen', sources = [], selected = null;
  for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => { tab = b.dataset.tab; selected = null; renderTabs(); renderSources(); };
  function renderTabs() {
    for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-checked', String(b.dataset.tab === tab));
    $('note-screen').hidden = tab !== 'screen'; $('note-window').hidden = tab !== 'window';
    $('warn-mac').hidden = !(tab === 'screen' && P.macExclusionBroken);
    $('actions-screen').hidden = tab !== 'screen'; $('actions-window').hidden = tab !== 'window';
    updateButtons();
  }
  function renderSources() {
    const box = $('sources'); box.replaceChildren();
    const list = sources.filter(s => s.kind === tab);
    if (!list.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = tab === 'screen' ? '没有找到屏幕。macOS 上请先授予屏幕录制权限。' : '没有找到可捕获的窗口（最小化的窗口不会出现）。'; box.appendChild(e); }
    for (const s of list) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'src'; b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(selected && selected.id === s.id));
      const th = document.createElement('div'); th.className = 'thumb'; if (s.thumbnail) th.style.backgroundImage = `url("${s.thumbnail}")`;
      const nm = document.createElement('div'); nm.className = 'name'; nm.textContent = s.name; nm.title = s.name;
      b.append(th, nm);
      b.onclick = () => { selected = s; renderSources(); updateButtons(); };
      b.ondblclick = () => { selected = s; start(tab === 'screen' ? 'full' : 'window'); };
      box.appendChild(b);
    }
    if (!selected && list.length === 1) { selected = list[0]; [...box.children][0].setAttribute('aria-selected', 'true'); }
    updateButtons();
  }
  function updateButtons() { const ok = !!selected && selected.kind === tab; $('startFull').disabled = $('startRegion').disabled = $('startWindow').disabled = !ok; }
  async function loadSources() {
    $('refresh').disabled = true;
    try { sources = await window.crt.sources(); } catch (e) { sources = []; }
    $('refresh').disabled = false;
    if (selected && !sources.some(s => s.id === selected.id)) selected = null;
    renderSources();
  }
  $('refresh').onclick = loadSources;
  async function start(how) {
    if (!selected) return;
    await window.crt.start({ sourceId: selected.id, kind: selected.kind, name: selected.name, displayId: selected.displayId, region: how === 'region' });
  }
  $('startFull').onclick = () => start('full');
  $('startRegion').onclick = () => start('region');
  $('startWindow').onclick = () => start('window');

  // ---------------- running outputs
  function btn(text, cls, on, fn, title) { const b = document.createElement('button'); b.type = 'button'; b.className = 'x ' + (cls || '') + (on ? ' on' : ''); b.textContent = text; if (title) b.title = title; b.onclick = fn; return b; }
  function renderOutputs(list) {
    const ul = $('outputs'); ul.replaceChildren();
    if (!list.length) { const li = document.createElement('li'); li.innerHTML = '<span class="empty" style="padding:4px 0">还没有运行中的 CRT 画面。选一个来源后点上面的按钮开始。</span>'; ul.appendChild(li); return; }
    for (const o of list) {
      const li = document.createElement('li');
      const w = document.createElement('div'); w.className = 'what';
      const b = document.createElement('b'); const tag = document.createElement('span'); tag.className = 'tag';
      tag.textContent = o.kind === 'screen' ? (o.region ? '区域叠加' : '全屏叠加') : '窗口';
      b.append(tag, o.name); const sm = document.createElement('small'); sm.textContent = o.status || '启动中…';
      w.append(b, sm); li.appendChild(w);
      if (o.kind === 'screen' && o.region) li.appendChild(btn(o.edit ? '完成编辑' : '编辑区域', '', o.edit, () => window.crt.toggleEdit(o.id), '拖动 / 拉伸叠加区域'));
      if (o.kind === 'window') {
        li.appendChild(btn('置顶', '', o.alwaysOnTop, () => window.crt.setAlwaysOnTop(o.id, !o.alwaysOnTop)));
        li.appendChild(btn('点击穿透', '', o.clickThrough, () => window.crt.setClickThrough(o.id, !o.clickThrough), '让鼠标点击穿过 CRT 窗口，作用到下面的原窗口'));
      }
      li.appendChild(btn('停止', 'stop', false, () => window.crt.stop(o.id)));
      ul.appendChild(li);
    }
  }
  window.crt.onOutputs(renderOutputs);
  renderOutputs(init.outputs);

  // ---------------- custom LUTs
  const msg = (t, err) => { $('lutMsg').textContent = t; $('lutMsg').classList.toggle('err', !!err); };
  function renderLuts() {
    const ul = $('luts'); ul.replaceChildren();
    for (const id in extras.customLuts) {
      const li = document.createElement('li'); const w = document.createElement('div'); w.className = 'what';
      const b = document.createElement('b'); b.textContent = '★ ' + extras.customLuts[id].name; const sm = document.createElement('small'); sm.textContent = extras.customLuts[id].size + '³';
      w.append(b, sm); li.append(w, btn('删除', 'stop', false, () => window.crt.deleteLut(id))); ul.appendChild(li);
    }
  }
  renderLuts();
  async function readPng(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('图片无法解码')); i.src = url; });
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      return CRTSim.parseLutImage(ctx.getImageData(0, 0, c.width, c.height));
    } finally { URL.revokeObjectURL(url); }
  }
  $('lutFile').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      try {
        const lut = /\.cube$/i.test(f.name) ? CRTSim.parseCube(await f.text()) : await readPng(f);
        await window.crt.addLut(f.name.replace(/\.(cube|png)$/i, ''), CRTSim.u8ToB64(CRTSim.encodeBinLut(lut)), lut.size);
        msg(`已导入 ${f.name}（${lut.size}³）`);
      } catch (err) { msg(`${f.name}：${err.message}`, true); }
    }
  };

  renderTabs();
  loadSources();
  window.addEventListener('focus', () => { if (!document.hidden) loadSources(); });
})();
