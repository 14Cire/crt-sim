/*! CRT Sim — options page. MIT License. */
(async function () {
  'use strict';
  const api = CRTStore.api;
  const $ = id => document.getElementById(id);
  let data = await CRTStore.load();
  let lastLocalEdit = 0; // ignore our own (throttled) writes echoing back while the user drags a slider

  const panel = CRTPanel.create($('panel'), {
    state: data.state, customLuts: data.luts, customPresets: data.presets,
    onChange: st => { lastLocalEdit = Date.now(); CRTStore.saveState(st); },
    onSavePreset: (name, params) => CRTStore.addPreset(name, params),
    onDeletePreset: id => CRTStore.deletePreset(id)
  });

  function li(text, onDelete, tag) {
    const el = document.createElement('li');
    const sp = document.createElement('span');
    if (tag) { const t = document.createElement('b'); t.className = 'tag'; t.textContent = tag; sp.appendChild(t); }
    sp.appendChild(document.createTextNode(text));
    const b = document.createElement('button'); b.className = 'x'; b.type = 'button'; b.textContent = '移除'; b.onclick = onDelete;
    el.append(sp, b); return el;
  }

  function renderSites() {
    $('defaultOn').checked = !!data.sites.defaultOn;
    const ul = $('sites'); ul.replaceChildren();
    const hosts = Object.keys(data.sites.hosts || {}).sort();
    if (!hosts.length) { const e = document.createElement('li'); e.innerHTML = '<span style="color:var(--faint)">（暂无，在弹出窗口里开关某个网站后会出现在这里）</span>'; ul.appendChild(e); }
    for (const h of hosts) ul.appendChild(li(h, async () => {
      const sites = (await CRTStore.load()).sites; delete sites.hosts[h];
      await api.storage.local.set({ crtSites: sites });
    }, data.sites.hosts[h] ? '开' : '关'));
  }
  function renderLuts() {
    const ul = $('luts'); ul.replaceChildren();
    for (const id in data.luts) ul.appendChild(li(`${data.luts[id].name}（${data.luts[id].size}³）`, () => CRTStore.deleteLut(id), '★'));
  }
  renderSites(); renderLuts();

  $('defaultOn').addEventListener('change', e => CRTStore.setDefaultOn(e.target.checked));

  // ---- LUT import
  const msg = (el, text, err) => { el.textContent = text; el.classList.toggle('err', !!err); };
  async function readPng(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('图片无法解码')); i.src = url; });
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { colorSpace: 'srgb' }); ctx.drawImage(img, 0, 0);
      return CRTSim.parseLutImage(ctx.getImageData(0, 0, c.width, c.height));
    } finally { URL.revokeObjectURL(url); }
  }
  $('lutFile').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      try {
        const lut = /\.cube$/i.test(f.name) ? CRTSim.parseCube(await f.text()) : await readPng(f);
        await CRTStore.addLut(f.name.replace(/\.(cube|png)$/i, ''), lut);
        msg($('lutMsg'), `已导入 ${f.name}（${lut.size}³）`);
      } catch (err) { msg($('lutMsg'), `${f.name}：${err.message}`, true); }
    }
  });

  // ---- export / import
  $('export').addEventListener('click', async () => {
    CRTStore.flush();
    const d = await CRTStore.load();
    const blob = new Blob([JSON.stringify({ app: 'crt-sim', version: CRTSim.VERSION, state: d.state, presets: d.presets, sites: d.sites }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'crt-sim-settings.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'crt-sim') throw new Error('不是 CRT Sim 导出的文件');
      const set = {};
      if (j.state) set.crtState = j.state;
      if (j.presets) set.crtCustomPresets = Object.assign({}, data.presets, j.presets);
      if (j.sites) set.crtSites = j.sites;
      await api.storage.local.set(set);
      msg($('ioMsg'), '导入完成');
    } catch (err) { msg($('ioMsg'), '导入失败：' + err.message, true); }
  });

  api.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.crtSites) { data.sites = ch.crtSites.newValue || data.sites; renderSites(); }
    if (ch.crtCustomLuts) { data.luts = ch.crtCustomLuts.newValue || {}; renderLuts(); }
    if (ch.crtCustomPresets) data.presets = ch.crtCustomPresets.newValue || {};
    if (ch.crtCustomLuts || ch.crtCustomPresets) panel.setExtras({ customLuts: data.luts, customPresets: data.presets });
    if (ch.crtState && Date.now() - lastLocalEdit > 1000 && JSON.stringify(ch.crtState.newValue) !== JSON.stringify(panel.getState())) panel.setState(ch.crtState.newValue);
  });
})();
