/*! CRT Sim — extension storage helpers. MIT License. */
(function (global) {
  'use strict';
  const api = global.browser || global.chrome;
  const DEFAULT_STATE = { preset: 'sony-pvm-20m4', overrides: {}, lockLines: false, lockAspect: false };
  const DEFAULT_SITES = { defaultOn: false, hosts: {} };

  async function load() {
    const r = await api.storage.local.get(['crtState', 'crtSites', 'crtCustomLuts', 'crtCustomPresets']);
    return {
      state: r.crtState || DEFAULT_STATE,
      sites: Object.assign({}, DEFAULT_SITES, r.crtSites || {}),
      luts: r.crtCustomLuts || {},
      presets: r.crtCustomPresets || {}
    };
  }

  // Slider drags fire many events; write at most every 60 ms (trailing) so every open tab updates smoothly.
  let pending = null, timer = 0;
  function saveState(state) {
    pending = state;
    if (timer) return;
    timer = setTimeout(() => { timer = 0; const s = pending; pending = null; api.storage.local.set({ crtState: s }); }, 60);
  }
  function flush() { if (timer) { clearTimeout(timer); timer = 0; if (pending) api.storage.local.set({ crtState: pending }); pending = null; } }
  global.addEventListener && global.addEventListener('pagehide', flush);

  async function setSite(host, on) {
    const { sites } = await load();
    sites.hosts = Object.assign({}, sites.hosts, { [host]: !!on });
    await api.storage.local.set({ crtSites: sites });
    return sites;
  }
  async function setDefaultOn(on) {
    const { sites } = await load();
    sites.defaultOn = !!on;
    await api.storage.local.set({ crtSites: sites });
    return sites;
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  async function addPreset(name, params) {
    const { presets } = await load(); const id = newId();
    presets[id] = { name, params };
    await api.storage.local.set({ crtCustomPresets: presets });
    return id;
  }
  async function deletePreset(id) {
    const { presets } = await load(); delete presets[id];
    await api.storage.local.set({ crtCustomPresets: presets });
  }
  async function addLut(name, lut) {
    const { luts } = await load(); const id = newId();
    luts[id] = { name, size: lut.size, b64: global.CRTSim.u8ToB64(global.CRTSim.encodeBinLut(lut)) };
    await api.storage.local.set({ crtCustomLuts: luts });
    return id;
  }
  async function deleteLut(id) {
    const { luts } = await load(); delete luts[id];
    await api.storage.local.set({ crtCustomLuts: luts });
  }

  global.CRTStore = { api, load, saveState, flush, setSite, setDefaultOn, addPreset, deletePreset, addLut, deleteLut, DEFAULT_STATE };
})(typeof window !== 'undefined' ? window : globalThis);
