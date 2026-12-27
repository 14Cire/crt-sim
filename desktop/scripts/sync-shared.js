// Copies the shared CRT engine, presets, settings panel and LUTs from the browser-extension
// project (../) into ./shared so the desktop app is self-contained. Run: npm run sync
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..'), out = path.join(__dirname, '..', 'shared');
fs.mkdirSync(path.join(out, 'luts'), { recursive: true });
for (const [from, to] of [['src/presets.js', 'presets.js'], ['src/crt-engine.js', 'crt-engine.js'], ['ui/panel.js', 'panel.js'], ['ui/panel.css', 'panel.css']])
  fs.copyFileSync(path.join(root, from), path.join(out, to));
for (const f of fs.readdirSync(path.join(root, 'luts')).filter(f => f.endsWith('.bin'))) fs.copyFileSync(path.join(root, 'luts', f), path.join(out, 'luts', f));
for (const f of ['CREDITS.md', 'LICENSE']) fs.copyFileSync(path.join(root, f), path.join(__dirname, '..', f));
console.log('shared files synced →', out);
