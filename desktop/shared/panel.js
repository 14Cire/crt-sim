/*!
 * CRT Sim — settings panel (shared by popup, options page and demo page). MIT License.
 * Usage:
 *   const panel = CRTPanel.create(container, { state, customLuts, customPresets, onChange, onSavePreset, onDeletePreset });
 *   panel.setState(state); panel.setExtras({ customLuts, customPresets });
 */
(function (global) {
  'use strict';
  const D = global.CRTSimData;

  // Keys that describe the user's environment, not the monitor: they survive preset switches.
  const USER_KEYS = ['mode', 'quality', 'reflow', 'mediaVideo', 'mediaCanvas', 'mediaAutoLines', 'mediaAspect', 'mediaOverscan', 'brightBoost'];
  // Input-signal keys: kept on preset switch when "保留输入信号" is ticked.
  const SIGNAL_KEYS = ['signal', 'signalLink', 'hfreq', 'vfreq', 'vblankMs', 'hActive', 'interlace', 'fieldFlicker', 'connection', 'lumaMHz', 'chromaMHz', 'lines'];
  const SIG_PARAMS = ['hfreq', 'vfreq', 'vblankMs', 'hActive', 'interlace'];
  const BW_PARAMS = ['lumaMHz', 'chromaMHz'];
  const pick = (s, keys) => Object.fromEntries(keys.map(k => [k, s[k]]));
  // Editing one timing value turns the signal into 'custom' and pins all timing values.
  const customSignal = (s, patch) => ({ set: Object.assign(pick(s, SIG_PARAMS), patch, { signal: 'custom' }), force: true });
  const customBw = (s, patch) => ({ set: Object.assign(pick(s, BW_PARAMS), patch, { connection: 'custom' }), force: true });
  const mhz = v => (v > 0 ? (+v).toFixed(1) + ' MHz' : '不限');
  const linkNote = s => (s.signalLink ? '已与输入信号联动：拖动线数会反推行频（行频 = 线数 ÷ 场数 ÷ (1/场频 − 场消隐)）。' : '');

  const pct = v => Math.round(v * 100) + '%';
  const f2 = v => (+v).toFixed(2);
  const f3 = v => (+v).toFixed(3);

  const SECTIONS = [
    {
      id: 'general', title: '作用范围与性能', open: true, items: [
        { k: 'mode', t: 'seg', label: '作用范围', opts: [['page', '整个页面'], ['media', '视频/画布'], ['both', '两者']], hint: '“整个页面”把效果叠加到网页上；“视频/画布”用 WebGL 着色器直接处理 <video>/<canvas> 的像素（模拟器、视频）。' },
        { k: 'quality', t: 'seg', label: '画质', opts: [['high', '高'], ['balanced', '均衡'], ['low', '流畅']], hint: '“均衡”关闭亮部光束变宽与远距光晕，“流畅”再关闭辉光。' }
      ]
    },
    {
      id: 'geo', title: '画面', open: true, items: [
        { k: 'aspect', t: 'select', label: '画面比例', opts: [['full', '铺满窗口'], ['4:3', '4:3（标准 CRT）'], ['5:4', '5:4'], ['3:2', '3:2'], ['16:9', '16:9'], ['8:7', '8:7（SNES 像素比）'], ['1:1', '1:1']] },
        { k: 'reflow', t: 'toggle', label: '让网页重排进画面', when: s => s.aspect !== 'full', hint: '关闭后网页保持原宽度，只用黑边裁出画面。' },
        { k: 'curvatureX', t: 'range', label: '水平弧度', en: 'warpX', min: 0, max: 0.125, step: 0.001, show: f3 },
        { k: 'curvatureY', t: 'range', label: '垂直弧度', en: 'warpY', min: 0, max: 0.125, step: 0.001, show: f3 },
        { k: 'cornerRadius', t: 'range', label: '圆角', min: 0, max: 0.12, step: 0.002, show: f3 },
        { k: 'vignette', t: 'range', label: '暗角', min: 0, max: 1, step: 0.01, show: pct }
      ]
    },
    {
      id: 'signal', title: '输入信号（行频 / 带宽）', open: true, items: [
        { k: 'signal', t: 'select', label: '信号制式', opts: 'signals', set: v => ({ set: { signal: v }, clear: SIG_PARAMS }) },
        { k: 'signalLink', t: 'toggle', label: '扫描线数跟随输入信号', hint: '线数 =（行频 ÷ 场频 − 场消隐行数）×（隔行 ? 2 : 1）。关闭后可以在“扫描线”里单独指定线数。' },
        { k: 'hfreq', t: 'range', label: '行频', en: 'H-freq', min: 7, max: 50, step: 0.001, show: v => (+v).toFixed(3) + ' kHz', chips: [15.734, 15.625, 18.432, 25, 31.469], set: (v, s) => customSignal(s, { hfreq: v }) },
        { k: 'vfreq', t: 'range', label: '场频', en: 'V-freq', min: 45, max: 80, step: 0.01, show: v => (+v).toFixed(2) + ' Hz', chips: [50, 59.94, 60], set: (v, s) => customSignal(s, { vfreq: v }) },
        { k: 'interlace', t: 'toggle', label: '隔行扫描（i）', set: (v, s) => {
          const cur = D.SIGNALS[s.signal];
          if (cur && cur.alt && D.SIGNALS[cur.alt].params.interlace === v) return { set: { signal: cur.alt }, clear: SIG_PARAMS };
          return customSignal(s, { interlace: v });
        } },
        { k: 'fieldFlicker', t: 'toggle', label: '逐场交替显示（隔行闪烁）', when: s => s.interlace, hint: '真实的隔行信号每 1/场频 秒只画一半的扫描线。关闭则两场叠在一起显示（静态）。' },
        { k: 'connection', t: 'select', label: '接口 / 视频带宽（相当于“码率”）', opts: 'connections', set: v => ({ set: { connection: v }, clear: BW_PARAMS }) },
        { k: 'lumaMHz', t: 'range', label: '亮度带宽', en: 'Y', min: 0, max: 30, step: 0.1, show: mhz, set: (v, s) => customBw(s, { lumaMHz: v }) },
        { k: 'chromaMHz', t: 'range', label: '色度带宽', en: 'I/Q', min: 0, max: 30, step: 0.1, show: mhz, set: (v, s) => customBw(s, { chromaMHz: v }) },
        { k: '_info', t: 'info' }
      ]
    },
    {
      id: 'scan', title: '扫描线', open: true, items: [
        { k: 'lines', t: 'range', label: '线数', en: 'lines', min: 120, max: 1080, step: 1, show: v => Math.round(v) + ' 线', chips: [224, 240, 256, 288, 384, 480, 576], hintFn: linkNote,
          set: (v, s) => s.signalLink ? customSignal(s, { hfreq: +D.hfreqForLines(s, v).toFixed(3) }) : { set: { lines: v } } },
        { k: 'scanStrength', t: 'range', label: '扫描线强度', min: 0, max: 1, step: 0.01, show: pct },
        { k: 'beamWidth', t: 'range', label: '光束宽度', en: 'hardScan', min: 0, max: 1, step: 0.01, show: v => `${f2(v)} · ${(-(3 + (1 - v) * 17)).toFixed(1)}` },
        { k: 'scanBloom', t: 'range', label: '亮部光束变宽', min: 0, max: 1, step: 0.01, show: pct },
        { k: 'beamBlurV', t: 'range', label: '垂直柔化', min: 0, max: 0.8, step: 0.01, show: f2, hint: '仅整页模式：光束在垂直方向的扩散，单位为一条扫描线。' },
        { k: 'sharpness', t: 'range', label: '水平锐度（聚焦）', en: 'hardPix', min: 0, max: 1, step: 0.01, show: v => `${f2(v)} · ${(-(0.6 + v * 5.4)).toFixed(1)}`, hint: '显像管自身的聚焦。信号带宽造成的模糊在“输入信号”里调。' }
      ]
    },
    {
      id: 'mask', title: '荧光罩', open: false, items: [
        { k: 'maskType', t: 'select', label: '类型', opts: [['none', '无'], ['aperture', '荫栅 Aperture Grille（特丽珑）'], ['slot', '槽罩 Slot Mask'], ['shadow', '荫罩 Shadow Mask（点状）'], ['lottes-tv', 'Lottes · 压缩电视荫罩'], ['lottes-vga', 'Lottes · VGA 荫罩'], ['lottes-vga-stretched', 'Lottes · 拉伸 VGA 荫罩']] },
        { k: 'tvl', t: 'range', label: 'TVL（荧光罩密度）', min: 150, max: 1200, step: 10, show: v => Math.round(v) + ' TVL', chips: [300, 600, 800, 1000], hint: '按 Sony Megatron 的换算：点距 ≈ 画面高度（物理像素）÷ TVL。' },
        { k: 'maskPitchPx', t: 'range', label: '固定点距', min: 0, max: 12, step: 1, show: v => (v > 0 ? v + ' px' : '按 TVL') },
        { k: 'maskStrength', t: 'range', label: '荧光罩强度', min: 0, max: 2, step: 0.05, show: v => `${f2(v)}（暗 ${(1 - 0.5 * v).toFixed(2)} / 亮 ${(1 + 0.5 * v).toFixed(2)}）` },
        { k: 'brightBoost', t: 'range', label: '扫描线亮度补偿', min: 0, max: 1, step: 0.01, show: pct }
      ]
    },
    {
      id: 'glow', title: '辉光 / 光晕', open: false, items: [
        { k: 'glow', t: 'range', label: '辉光', en: 'bloom', min: 0, max: 1, step: 0.01, show: pct },
        { k: 'glowRadius', t: 'range', label: '辉光半径', min: 0.3, max: 6, step: 0.1, show: v => f2(v) + ' 线' },
        { k: 'halation', t: 'range', label: '光晕', en: 'halation', min: 0, max: 0.5, step: 0.005, show: f3 },
        { k: 'halationRadius', t: 'range', label: '光晕半径', min: 0.005, max: 0.15, step: 0.005, show: v => pct(v) + ' 画高' }
      ]
    },
    {
      id: 'color', title: '色彩 / LUT', open: false, items: [
        { k: 'lut', t: 'select', label: 'LUT', opts: 'luts', hint: '整页模式用“矩阵 + 曲线”近似 3D LUT；视频/画布模式按 3D 纹理精确查表。' },
        { k: 'lutStrength', t: 'range', label: 'LUT 强度', min: 0, max: 1, step: 0.01, show: pct, when: s => s.lut && s.lut !== 'none' },
        { k: 'gamut', t: 'select', label: '荧光粉色域', opts: 'gamuts' },
        { k: 'white', t: 'select', label: '白点', opts: 'whites' },
        { k: 'gamma', t: 'range', label: 'CRT Gamma', min: 1.8, max: 3.0, step: 0.01, show: f2 },
        { k: 'brightness', t: 'range', label: '亮度', min: -0.3, max: 0.3, step: 0.005, show: f3 },
        { k: 'contrast', t: 'range', label: '对比度', min: 0.5, max: 1.5, step: 0.01, show: f2 },
        { k: 'saturation', t: 'range', label: '饱和度', min: 0, max: 2, step: 0.01, show: f2 },
        { k: 'noise', t: 'range', label: '噪点', min: 0, max: 0.3, step: 0.005, show: f3 },
        { k: 'flicker', t: 'range', label: '闪烁', min: 0, max: 0.2, step: 0.005, show: f3 }
      ]
    },
    {
      id: 'media', title: '视频 / 画布（WebGL）', open: false, items: [
        { k: 'mediaVideo', t: 'toggle', label: '处理 <video> 视频' },
        { k: 'mediaCanvas', t: 'toggle', label: '处理 <canvas>（网页模拟器等）' },
        { k: 'mediaAutoLines', t: 'toggle', label: '低分辨率源使用原生线数', hint: '源高度 ≤ 600 像素时（如 256×224 的模拟器画布），按源的真实行数生成扫描线。' },
        { k: 'mediaAspect', t: 'select', label: '画面比例', opts: [['auto', '跟随源'], ['4:3', '4:3'], ['16:9', '16:9'], ['8:7', '8:7'], ['5:4', '5:4'], ['1:1', '1:1'], ['stretch', '拉伸铺满']] },
        { k: 'mediaOverscan', t: 'range', label: '过扫描裁切', min: 0, max: 0.1, step: 0.002, show: pct }
      ]
    }
  ];

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    if (props) for (const k in props) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') e.setAttribute('style', v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return e;
  }

  function create(root, opts) {
    opts = Object.assign({ compact: false, hidden: [], titles: {} }, opts);
    let state = normState(opts.state);
    let extras = { customLuts: opts.customLuts || {}, customPresets: opts.customPresets || {} };
    const ctl = {};

    function normState(s) { s = Object.assign({ preset: 'sony-pvm-20m4', overrides: {}, lockLines: false, lockAspect: false }, s || {}); s.overrides = Object.assign({}, s.overrides || {}); return s; }
    const base = () => D.resolveSettings({ preset: state.preset }, extras.customPresets);
    const settings = () => D.resolveSettings(state, extras.customPresets);
    const emit = () => { opts.onChange && opts.onChange(JSON.parse(JSON.stringify(state))); };

    function setValue(k, v) {
      const b = base();
      if (JSON.stringify(b[k]) === JSON.stringify(v)) delete state.overrides[k]; else state.overrides[k] = v;
      refresh(); emit();
    }
    /** Apply a control's change spec: { set: {k: v}, clear: [keys], force } */
    function applySpec(spec) {
      const b = base();
      for (const k of spec.clear || []) delete state.overrides[k];
      for (const k in spec.set) {
        const v = spec.set[k];
        if (!spec.force && JSON.stringify(b[k]) === JSON.stringify(v)) delete state.overrides[k]; else state.overrides[k] = v;
      }
      // pinned custom values that now match a named preset's expansion are harmless; keep them
      refresh(); emit();
    }
    function change(it, v) { if (it.set) applySpec(it.set(v, settings())); else setValue(it.k, v); }
    function resetKey(k) {
      delete state.overrides[k];
      if (k === 'signal' || SIG_PARAMS.includes(k) || k === 'lines') for (const x of ['signal', ...SIG_PARAMS]) delete state.overrides[x];
      if (k === 'connection' || BW_PARAMS.includes(k)) for (const x of ['connection', ...BW_PARAMS]) delete state.overrides[x];
      refresh(); emit();
    }

    function choosePreset(id) {
      const keep = {};
      for (const k of USER_KEYS) if (k in state.overrides) keep[k] = state.overrides[k];
      if (state.lockLines) { // keep the whole input signal (timing + connection + manual line count)
        const cur = settings();
        for (const k of SIGNAL_KEYS) keep[k] = cur[k];
        if (cur.signal !== 'custom') for (const k of SIG_PARAMS) delete keep[k];
        if (cur.connection !== 'custom') for (const k of BW_PARAMS) delete keep[k];
        if (cur.signalLink) delete keep.lines;
      }
      if (state.lockAspect) keep.aspect = settings().aspect;
      state.preset = id; state.overrides = keep;
      // drop locked values that now equal the new base
      const b = base(); for (const k in keep) if (!SIG_PARAMS.includes(k) && !BW_PARAMS.includes(k) && JSON.stringify(b[k]) === JSON.stringify(keep[k])) delete state.overrides[k];
      refresh(); emit();
    }

    function optionList(kind) {
      if (kind === 'luts') {
        const o = [['none', '无']];
        for (const id in D.LUTS) o.push([id, D.LUTS[id].name]);
        for (const id in extras.customLuts) o.push(['custom:' + id, '★ ' + extras.customLuts[id].name]);
        return o;
      }
      if (kind === 'signals') return Object.keys(D.SIGNALS).map(id => [id, D.SIGNALS[id].name]).concat([['custom', '自定义']]);
      if (kind === 'connections') return Object.keys(D.CONNECTIONS).map(id => [id, D.CONNECTIONS[id].name]).concat([['custom', '自定义']]);
      if (kind === 'gamuts') return Object.keys(D.GAMUTS).map(id => [id, D.GAMUTS[id].name]);
      if (kind === 'whites') return Object.keys(D.WHITES).map(id => [id, D.WHITES[id].name]);
      return kind;
    }

    // ------------------------------------------------------------------ build
    root.classList.add('crtp');
    if (opts.compact) root.classList.add('crtp-compact');
    root.replaceChildren();

    const presetSel = h('select', { class: 'crtp-preset', 'aria-label': '显示器预设', onchange: e => choosePreset(e.target.value) });
    const infoName = h('div', { class: 'crtp-info-name' });
    const infoSub = h('div', { class: 'crtp-info-sub' });
    const infoDesc = h('p', { class: 'crtp-info-desc' });
    const infoSrc = h('ul', { class: 'crtp-src' });
    const srcDetails = h('details', { class: 'crtp-src-wrap' }, h('summary', { text: '数据出处' }), infoSrc);
    const modBadge = h('button', { class: 'crtp-mod', type: 'button', title: '清除所有修改，恢复预设值', onclick: () => { const keep = {}; for (const k of USER_KEYS) if (k in state.overrides) keep[k] = state.overrides[k]; state.overrides = keep; refresh(); emit(); } }, '已修改 · 重置');
    const saveName = h('input', { class: 'crtp-save-name', type: 'text', placeholder: '新预设名称', maxlength: '40' });
    const saveBtn = h('button', { type: 'button', class: 'crtp-btn', onclick: doSave }, '另存为预设');
    const delBtn = h('button', { type: 'button', class: 'crtp-btn crtp-btn-ghost', onclick: doDelete }, '删除此预设');
    const lockLines = h('input', { type: 'checkbox', onchange: e => { state.lockLines = e.target.checked; emit(); } });
    const lockAspect = h('input', { type: 'checkbox', onchange: e => { state.lockAspect = e.target.checked; emit(); } });

    function doSave() {
      const name = saveName.value.trim() || ('我的预设 ' + new Date().toLocaleString());
      const params = Object.assign({}, settings()); for (const k of USER_KEYS) delete params[k];
      if (!opts.onSavePreset) return;
      Promise.resolve(opts.onSavePreset(name, params)).then(id => {
        if (!id) return;
        extras.customPresets = Object.assign({}, extras.customPresets, { [id]: { name, params } });
        saveName.value = '';
        const keep = {}; for (const k of USER_KEYS) if (k in state.overrides) keep[k] = state.overrides[k];
        state.preset = 'custom:' + id; state.overrides = keep;
        buildPresetOptions(); refresh(); emit();
      });
    }
    function doDelete() {
      if (!String(state.preset).startsWith('custom:') || !opts.onDeletePreset) return;
      const id = state.preset.slice(7);
      Promise.resolve(opts.onDeletePreset(id)).then(() => {
        const cp = Object.assign({}, extras.customPresets); delete cp[id]; extras.customPresets = cp;
        state.preset = 'sony-pvm-20m4'; buildPresetOptions(); refresh(); emit();
      });
    }

    function buildPresetOptions() {
      presetSel.replaceChildren();
      for (const [gid, gname] of D.GROUPS) {
        const og = h('optgroup', { label: gname });
        for (const p of D.PRESETS.filter(p => p.group === gid)) og.appendChild(h('option', { value: p.id }, `${p.name} — ${p.sub}`));
        presetSel.appendChild(og);
      }
      const ids = Object.keys(extras.customPresets);
      if (ids.length) {
        const og = h('optgroup', { label: '我的预设' });
        for (const id of ids) og.appendChild(h('option', { value: 'custom:' + id }, '★ ' + extras.customPresets[id].name));
        presetSel.appendChild(og);
      }
    }
    buildPresetOptions();

    root.appendChild(h('div', { class: 'crtp-presetbox' },
      h('label', { class: 'crtp-label-top' }, '显示器预设'),
      presetSel,
      h('div', { class: 'crtp-info' }, infoName, infoSub, infoDesc, srcDetails),
      h('div', { class: 'crtp-row-actions' }, modBadge),
      h('div', { class: 'crtp-locks' },
        h('label', {}, lockLines, ' 切换预设时保留输入信号 / 线数'),
        h('label', {}, lockAspect, ' 保留画面比例')),
      h('div', { class: 'crtp-save' }, saveName, saveBtn, delBtn)
    ));

    for (const sec of SECTIONS) {
      const items = sec.items.filter(it => !opts.hidden.includes(it.k));
      if (!items.length) continue;
      const body = h('div', { class: 'crtp-sec-body' });
      const isOpen = opts.compact ? (sec.id === 'general' || sec.id === 'signal' || sec.id === 'scan') : sec.open;
      const det = h('details', { class: 'crtp-sec', open: isOpen }, h('summary', {}, opts.titles[sec.id] || sec.title), body);
      for (const it of items) body.appendChild(buildControl(it));
      root.appendChild(det);
    }

    function buildControl(it) {
      const label = h('span', { class: 'crtp-lbl', title: '双击恢复预设值', ondblclick: () => resetKey(it.k) }, it.label, it.en ? h('em', {}, ' ' + it.en) : null);
      const dot = h('i', { class: 'crtp-dot', title: '已偏离预设值（双击名称恢复）' });
      let input, out = null, extra = null;
      if (it.t === 'range') {
        input = h('input', { type: 'range', min: it.min, max: it.max, step: it.step, 'aria-label': it.label });
        out = h('output', { class: 'crtp-val' });
        input.addEventListener('input', () => { out.textContent = it.show(+input.value); change(it, +input.value); });
        if (it.chips) extra = h('div', { class: 'crtp-chips' }, it.chips.map(c => h('button', { type: 'button', class: 'crtp-chip', onclick: () => change(it, c) }, String(c))));
      } else if (it.t === 'toggle') {
        input = h('input', { type: 'checkbox', class: 'crtp-switch', 'aria-label': it.label, onchange: e => change(it, e.target.checked) });
      } else if (it.t === 'seg') {
        input = h('div', { class: 'crtp-seg', role: 'radiogroup', 'aria-label': it.label }, it.opts.map(([v, t]) => h('button', { type: 'button', 'data-v': v, role: 'radio', onclick: () => change(it, v) }, t)));
      } else if (it.t === 'info') {
        const box = h('div', { class: 'crtp-infobox', 'aria-live': 'polite' });
        const row = h('div', { class: 'crtp-ctl crtp-t-info' }, box);
        ctl[it.k] = { it, row, input: box, out: null, dot: h('i') };
        return row;
      } else {
        input = h('select', { 'aria-label': it.label, onchange: e => change(it, e.target.value) });
      }
      const row = h('div', { class: 'crtp-ctl crtp-t-' + it.t },
        h('div', { class: 'crtp-head' }, dot, label, out),
        input, extra,
        (it.hint || it.hintFn) ? h('div', { class: 'crtp-hint' }, it.hint || '') : null);
      ctl[it.k] = { it, row, input, out, dot, hintEl: row.querySelector('.crtp-hint') };
      return row;
    }

    // ------------------------------------------------------------------ signal info
    function renderInfo(box, s, preset) {
      const d = D.deriveSignal(s);
      const lines = [];
      const fields = s.interlace ? ' × 2 场' : '';
      lines.push(h('div', {}, '每场 ', h('b', {}, d.perField.toFixed(1)), ' 行，场消隐 ', d.blank.toFixed(1), ' 行 → 可见 ', h('b', {}, Math.round(d.activeField) + fields), ' = ', h('b', { class: 'hl' }, d.lines + ' 线'),
        s.signalLink ? '' : `（未联动，当前手动 ${Math.round(s.lines)} 线）`));
      if (isFinite(d.hres)) lines.push(h('div', {}, `有效行时间 ${d.activeUs.toFixed(1)} µs → 水平可分辨约 `, h('b', {}, Math.round(d.hres) + ' 像素'), ' ≈ ', h('b', { class: 'hl' }, Math.round(d.tvl) + ' TVL'), `（显像管荧光罩 ${Math.round(s.tvl)} TVL）`));
      else lines.push(h('div', {}, `有效行时间 ${d.activeUs.toFixed(1)} µs，带宽不限：水平清晰度只受显像管聚焦和荧光罩（${Math.round(s.tvl)} TVL）限制`));
      if (isFinite(d.cres)) lines.push(h('div', {}, `色度只有约 ${Math.round(d.cres)} 像素的水平分辨率：颜色会向左右渗开`));
      const rng = preset && preset.scanRange;
      if (rng && !rng.some(([a, b]) => s.hfreq >= a && s.hfreq <= b)) {
        lines.push(h('div', { class: 'warn' }, `⚠ 真机 ${preset.name} 只支持 ${rng.map(([a, b]) => a === b ? a : a + '–' + b).join(' / ')} kHz 行频，${(+s.hfreq).toFixed(3)} kHz 的信号在实机上无法同步（这里仍照常模拟）。`,
          preset.scanRangeSrc ? h('a', { href: preset.scanRangeSrc.url, target: '_blank', rel: 'noopener noreferrer' }, ' 出处') : null));
      }
      const srcs = [].concat((D.SIGNALS[s.signal] || {}).sources || [], (D.CONNECTIONS[s.connection] || {}).sources || []);
      const note = (D.CONNECTIONS[s.connection] || {}).note;
      if (note) lines.push(h('div', { class: 'muted' }, note));
      if (srcs.length) {
        const seen = new Set();
        lines.push(h('details', { class: 'crtp-src-wrap' }, h('summary', {}, '时序 / 带宽出处'),
          h('ul', { class: 'crtp-src' }, srcs.filter(x => !seen.has(x.url + x.label) && seen.add(x.url + x.label)).map(x => h('li', {}, h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.label))))));
      }
      const wasOpen = box.querySelector('details') && box.querySelector('details').open;
      box.replaceChildren(...lines);
      if (wasOpen) box.querySelector('details').open = true;
    }

    // ------------------------------------------------------------------ refresh
    function refresh() {
      const s = settings(), b = base();
      presetSel.value = state.preset;
      const isCustom = String(state.preset).startsWith('custom:');
      const p = isCustom ? null : D.PRESET_MAP[state.preset];
      infoName.textContent = p ? p.name : (extras.customPresets[String(state.preset).slice(7)] || {}).name || '自定义';
      infoSub.textContent = p ? p.sub : '我的预设';
      infoDesc.textContent = p ? p.desc : '基于你保存时的全部参数。';
      infoSrc.replaceChildren(...(p ? p.sources : []).map(src => h('li', {}, h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.label))));
      srcDetails.style.display = p ? '' : 'none';
      delBtn.style.display = isCustom && opts.onDeletePreset ? '' : 'none';
      saveBtn.style.display = opts.onSavePreset ? '' : 'none';
      saveName.style.display = opts.onSavePreset ? '' : 'none';
      const modified = Object.keys(state.overrides).some(k => !USER_KEYS.includes(k));
      modBadge.parentNode.style.display = modified ? '' : 'none';
      lockLines.checked = !!state.lockLines; lockAspect.checked = !!state.lockAspect;

      for (const k in ctl) {
        const { it, row, input, out, dot, hintEl } = ctl[k];
        if (it.t === 'info') { renderInfo(input, s, p); continue; }
        if (it.hintFn && hintEl) { const t = it.hintFn(s); hintEl.textContent = t; hintEl.style.display = t ? '' : 'none'; }
        const v = s[k];
        row.style.display = it.when && !it.when(s) ? 'none' : '';
        dot.classList.toggle('on', JSON.stringify(v) !== JSON.stringify(b[k]) && !USER_KEYS.includes(k));
        if (k === 'lines') row.classList.toggle('crtp-linked', !!s.signalLink);
        if (it.t === 'range') { if (document.activeElement !== input) input.value = v; out.textContent = it.show(+v); }
        else if (it.t === 'toggle') input.checked = !!v;
        else if (it.t === 'seg') for (const btn of input.children) btn.setAttribute('aria-checked', String(btn.dataset.v === v));
        else {
          const list = optionList(it.opts);
          const sig = JSON.stringify(list);
          if (input._sig !== sig) { input.replaceChildren(...list.map(([ov, ot]) => h('option', { value: ov }, ot))); input._sig = sig; }
          if (![...input.options].some(o => o.value === String(v))) input.appendChild(h('option', { value: String(v) }, String(v)));
          input.value = String(v);
        }
      }
    }
    refresh();

    return {
      setState(s) { state = normState(s); refresh(); },
      setExtras(x) { extras = Object.assign({}, extras, x); buildPresetOptions(); refresh(); },
      getState() { return JSON.parse(JSON.stringify(state)); },
      settings
    };
  }

  global.CRTPanel = { create, USER_KEYS, SECTIONS };
})(typeof window !== 'undefined' ? window : globalThis);
