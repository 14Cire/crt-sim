/*! CRT Sim — background: keyboard shortcut + first-run defaults. MIT License. */
const api = globalThis.browser || globalThis.chrome;

api.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const cur = await api.storage.local.get(['crtState', 'crtSites']);
  const init = {};
  if (!cur.crtState) init.crtState = { preset: 'sony-pvm-20m4', overrides: {}, lockLines: false, lockAspect: false };
  if (!cur.crtSites) init.crtSites = { defaultOn: false, hosts: {} };
  if (Object.keys(init).length) await api.storage.local.set(init);
});

api.commands.onCommand.addListener(async command => {
  if (command !== 'toggle-crt') return;
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id == null) return;
  try { await api.tabs.sendMessage(tab.id, { type: 'crt:toggle' }, { frameId: 0 }); } catch (e) { /* page without content script */ }
});
