// Development harness: runs the app with a synthetic source and captures every window.
// electron test/harness.js --no-sandbox
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');
process.argv.push('--test-pattern');
// software WebGL for headless CI (real machines use the GPU)
app.commandLine.appendSwitch('use-gl', 'angle');
app.commandLine.appendSwitch('use-angle', 'swiftshader');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
const main = require('../main.js');
const OUT = process.env.CRT_SHOTS || path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const logs = [];
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (ev) => { const m = ev.message || ''; if (/error|Error|fail/i.test(m)) logs.push(wc.getTitle() + ': ' + m); }));
app.whenReady().then(() => {
  setTimeout(() => {
    main.startOutput({ sourceId: 'test:pattern', kind: 'window', name: 'Test window' });
    main.startOutput({ sourceId: 'test:pattern', kind: 'screen', name: 'Region', region: true, displayId: '' });
  }, 1500);
  setTimeout(async () => {
    for (const w of BrowserWindow.getAllWindows()) {
      const img = await w.webContents.capturePage();
      const name = w.getTitle().replace(/[^\w]+/g, '_') + '_' + w.id;
      fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
      console.log('SHOT', name, JSON.stringify(w.getBounds()));
    }
    console.log('LOGS', JSON.stringify(logs));
    app.quit();
  }, 8000);
});
