/*! CRT Sim — popup. MIT License. */
(async function () {
  'use strict';
  const api = CRTStore.api;
  const $ = id => document.getElementById(id);
  let data = await CRTStore.load();

  $('openOptions').addEventListener('click', () => { api.runtime.openOptionsPage(); window.close(); });

  // ---- current tab / site
  let host = null;
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    const hello = tab && tab.id != null ? await api.tabs.sendMessage(tab.id, { type: 'crt:hello' }, { frameId: 0 }) : null;
    if (hello) {
      host = hello.host;
      $('renderer').textContent = hello.renderer === 'backdrop' ? '渲染：backdrop-filter（完整效果）' : '渲染：兼容模式（无辉光/弧度）';
    }
  } catch (e) { /* no content script on this page */ }

  const note = $('note');
  if (host) {
    $('host').textContent = host;
    const enabled = Object.prototype.hasOwnProperty.call(data.sites.hosts, host) ? data.sites.hosts[host] : data.sites.defaultOn;
    $('siteToggle').checked = !!enabled;
    $('siteToggle').addEventListener('change', async e => { data.sites = await CRTStore.setSite(host, e.target.checked); });
  } else {
    $('host').textContent = '此页面不可用';
    $('siteToggle').disabled = true;
    note.hidden = false;
    note.textContent = '浏览器内置页面和扩展商店无法注入脚本；刚安装扩展时，请先刷新已打开的网页。';
  }
  $('defaultOn').checked = !!data.sites.defaultOn;
  $('defaultOn').addEventListener('change', async e => {
    data.sites = await CRTStore.setDefaultOn(e.target.checked);
    if (host && !Object.prototype.hasOwnProperty.call(data.sites.hosts, host)) $('siteToggle').checked = e.target.checked;
  });

  // ---- settings panel
  const panel = CRTPanel.create($('panel'), {
    state: data.state,
    customLuts: data.luts,
    customPresets: data.presets,
    compact: true,
    onChange: st => CRTStore.saveState(st),
    onSavePreset: (name, params) => CRTStore.addPreset(name, params),
    onDeletePreset: id => CRTStore.deletePreset(id)
  });

  api.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.crtCustomLuts || ch.crtCustomPresets) panel.setExtras({ customLuts: (ch.crtCustomLuts || {}).newValue || data.luts, customPresets: (ch.crtCustomPresets || {}).newValue || data.presets });
    if (ch.crtSites && host) {
      const s = ch.crtSites.newValue || {};
      $('siteToggle').checked = Object.prototype.hasOwnProperty.call(s.hosts || {}, host) ? !!s.hosts[host] : !!s.defaultOn;
    }
  });
})();
