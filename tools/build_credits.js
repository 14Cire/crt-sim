// Renders CREDITS.md into ui/credits.html (run: npm i marked && node tools/build_credits.js)
const fs = require('fs'), path = require('path');
const marked = require('marked');
const md = fs.readFileSync(path.join(__dirname, '..', 'CREDITS.md'), 'utf8');
const body = (marked.marked || marked.parse)(md).replace(/<a href=/g, '<a target="_blank" rel="noopener noreferrer" href=');
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>CRT Sim · 出处与许可</title><link rel="stylesheet" href="panel.css">
<style>
body{margin:0;padding:32px clamp(16px,5vw,64px);background:var(--bg);color:var(--text);font:14.5px/1.7 var(--sans)}
main{max-width:880px;margin:0 auto}
h1{font-size:28px;margin:0 0 12px;text-shadow:0 0 16px rgba(116,255,180,.3)}
h2{font-size:18px;margin:34px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line);color:var(--accent)}
h3{font-size:15px;margin:22px 0 6px}
a{color:#9fd8ff} code{font:12.5px var(--mono);color:var(--amber)}
table{border-collapse:collapse;width:100%;font-size:13px;margin:10px 0}
th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top} th{background:var(--panel)}
hr{border:0;border-top:1px solid var(--line);margin:28px 0} li{margin:4px 0} em{font-family:inherit;font-style:italic;color:var(--dim);font-size:inherit}
</style></head><body><main>${body}</main></body></html>`;
fs.writeFileSync(path.join(__dirname, '..', 'ui', 'credits.html'), html);
console.log('ui/credits.html written', html.length, 'bytes');
