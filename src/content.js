/*! CRT Sim — content script: connects extension storage to the engine. MIT License. */
(function () {
  'use strict';
  if (window.__crtSimContent) return;
  window.__crtSimContent = true;

  const api = globalThis.browser || globalThis.chrome;
  const isTop = window.top === window;
  const host = location.hostname || location.protocol;
  const store = { crtState: null, crtSites: null, crtCustomLuts: {}, crtCustomPresets: {} };
  let engine = null;

  function enabledHere() {
    const sites = store.crtSites || { defaultOn: false, hosts: {} };
    const hosts = sites.hosts || {};
    return Object.prototype.hasOwnProperty.call(hosts, host) ? !!hosts[host] : !!sites.defaultOn;
  }

  async function lutLoader(id) {
    if (String(id).startsWith('custom:')) {
      const e = (store.crtCustomLuts || {})[String(id).slice(7)];
      return e ? CRTSim.decodeBinLut(CRTSim.b64ToU8(e.b64).buffer) : null;
    }
    const meta = CRTSimData.LUTS[id];
    if (!meta) return null;
    const res = await fetch(api.runtime.getURL('luts/' + meta.file));
    return CRTSim.decodeBinLut(await res.arrayBuffer());
  }

  function apply() {
    const s = CRTSimData.resolveSettings(store.crtState || { preset: 'sony-pvm-20m4' }, store.crtCustomPresets);
    const wantsHere = enabledHere() && (isTop || s.mode !== 'page');
    if (!wantsHere) { if (engine) { engine.destroy(); engine = null; } return; }
    if (!engine) engine = new CRTSim.Engine({ lutLoader, topFrame: isTop });
    engine.update(s);
  }

  api.storage.local.get(Object.keys(store)).then(r => { Object.assign(store, r); apply(); });

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let touched = false;
    for (const k in changes) if (k in store) { store[k] = changes[k].newValue; touched = true; }
    if (!touched) return;
    if (changes.crtCustomLuts && engine) engine.luts.clear();
    apply();
  });

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !isTop) return;
    if (msg.type === 'crt:hello') {
      sendResponse({ host, enabled: enabledHere(), renderer: engine ? engine.renderer : CRTSim.detectRenderer() });
    } else if (msg.type === 'crt:toggle') {
      const sites = Object.assign({ defaultOn: false, hosts: {} }, store.crtSites || {});
      sites.hosts = Object.assign({}, sites.hosts, { [host]: !enabledHere() });
      api.storage.local.set({ crtSites: sites });
      sendResponse({ enabled: sites.hosts[host] });
    }
  });
})();
