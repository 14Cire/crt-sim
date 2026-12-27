/*!
 * CRT Sim — presets & colour data
 * Original code: MIT License (see LICENSE).
 * Numeric reference data comes from the third-party sources listed in CREDITS.md;
 * each preset carries its own `sources` list so the UI can show where the numbers came from.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Default parameters (every preset is applied on top of these)
  // ---------------------------------------------------------------------------
  const DEFAULTS = {
    mode: 'page',          // page | media | both
    // geometry
    aspect: 'full',        // full | 4:3 | 16:9 | 5:4 | 3:2 | 1:1 | 8:7
    reflow: true,          // page mode: reflow page width into the framed area
    curvatureX: 0.0,       // Lottes warpX (0..0.125)
    curvatureY: 0.0,       // Lottes warpY (0..0.125)
    cornerRadius: 0.02,    // fraction of the shorter side
    vignette: 0.2,
    // input signal (analogue "bit-rate": line/field frequency + video bandwidth)
    signal: 'ntsc-240p',   // see SIGNALS, or 'custom'
    signalLink: true,      // derive the scanline count from the signal timing
    hfreq: 15.734,         // horizontal (line) frequency, kHz
    vfreq: 59.94,          // vertical (field) frequency, Hz
    vblankMs: 1.430,       // vertical blanking time per field, ms
    hActive: 0.829,        // active fraction of a line
    fieldFlicker: true,    // interlaced: alternate fields like a real CRT
    connection: 'rgb',     // see CONNECTIONS, or 'custom'
    lumaMHz: 0,            // luma bandwidth, MHz (0 = unlimited)
    chromaMHz: 0,          // chroma bandwidth, MHz (0 = unlimited)
    // scanlines
    lines: 240,            // scanlines across the picture height (derived when signalLink)
    scanStrength: 0.65,    // 0 = no visible scanlines
    beamWidth: 0.7,        // 0 thin .. 1 wide (mapped to Lottes hardScan, 0.7 ≈ -8)
    scanBloom: 0.35,       // bright lines get wider beams
    beamBlurV: 0.22,       // page: vertical beam spread, fraction of a line
    sharpness: 0.75,       // horizontal sharpness (1 = sharp) ; media: Lottes hardPix
    interlace: false,      // interlaced signal: lines = 2 fields
    // phosphor mask
    maskType: 'aperture',  // none | aperture | slot | shadow | lottes-tv | lottes-vga | lottes-vga-stretched
    tvl: 600,              // mask density: triads across the picture height
    maskPitchPx: 0,        // >0 forces a pitch in device pixels (overrides tvl)
    maskStrength: 0.8,     // 1.0 = Lottes default maskDark 0.5 / maskLight 1.5
    brightBoost: 0.8,      // compensate the darkening of scanlines (0..1)
    // glow
    glow: 0.18,            // short-range glow / Lottes bloomAmount
    glowRadius: 1.5,       // in scanlines
    halation: 0.05,        // long-range halation
    halationRadius: 0.03,  // fraction of picture height
    // colour
    lut: 'none',
    lutStrength: 1.0,
    gamut: 'srgb',         // see GAMUTS
    white: 'D65',          // see WHITES, or a number (Kelvin)
    gamma: 2.4,            // CRT EOTF gamma (2.2 ≈ neutral against sRGB)
    brightness: 0.0,
    contrast: 1.0,
    saturation: 1.0,
    noise: 0.0,
    flicker: 0.0,
    // media (video / canvas) mode
    mediaVideo: true,
    mediaCanvas: true,
    mediaAutoLines: true,  // use the canvas' own height when it looks like a low-res emulator
    mediaAspect: 'auto',   // auto | 4:3 | 16:9 | 8:7 | 5:4 | 1:1 | stretch
    mediaOverscan: 0.0,
    quality: 'high'        // high | balanced | low
  };

  // ---------------------------------------------------------------------------
  // Phosphor gamuts (CIE 1931 xy) and white points
  // ---------------------------------------------------------------------------
  const SRC_GRADE = { label: 'Dogway — Grade (libretro/slang-shaders misc/shaders/grade.slang)', url: 'https://github.com/libretro/slang-shaders/blob/master/misc/shaders/grade.slang' };
  const SRC_UCF = { label: 'UCF CAP5725 — Chromaticity Coordinates of Various Phosphors', url: 'https://www.cs.ucf.edu/courses/cap5725/spring2003/Chromaticity.htm' };
  const SRC_MEGATRON = { label: 'MajorPainTheCactus — Sony Megatron Colour Video Monitor (libretro/slang-shaders hdr/)', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr' };
  const SRC_LOTTES = { label: 'Timothy Lottes — crt-lottes.slang (public domain)', url: 'https://github.com/libretro/slang-shaders/blob/master/crt/shaders/crt-lottes.slang' };
  const SRC_ROYALE = { label: 'TroggleMonkey crt-royale + presets (libretro/slang-shaders presets/)', url: 'https://github.com/libretro/slang-shaders/tree/master/presets' };
  const SRC_LUTS = { label: 'libretro/slang-shaders reshade/shaders/LUT (torridgristle / hunterk)', url: 'https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT' };

  const GAMUTS = {
    'srgb':     { name: 'sRGB / Rec.709（不变）', r: [0.640, 0.330], g: [0.300, 0.600], b: [0.150, 0.060], src: SRC_GRADE },
    'smpte-c':  { name: 'SMPTE-C（P22，NTSC 广播/BVM）', r: [0.630, 0.340], g: [0.310, 0.595], b: [0.155, 0.070], src: SRC_GRADE },
    'ebu':      { name: 'EBU Tech.3213（PAL 470BG）', r: [0.640, 0.330], g: [0.290, 0.600], b: [0.150, 0.060], src: SRC_GRADE },
    'p22-j':    { name: 'P22-J（日本家用 CRT）', r: [0.625, 0.350], g: [0.280, 0.605], b: [0.152, 0.062], src: SRC_GRADE },
    'p22-80':   { name: 'P22（80 年代）', r: [0.6470, 0.3430], g: [0.2820, 0.6200], b: [0.1472, 0.0642], src: SRC_GRADE },
    'p22-90':   { name: 'P22（90 年代着色荧光粉）', r: [0.6661, 0.3329], g: [0.3134, 0.6310], b: [0.1472, 0.0642], src: SRC_GRADE },
    'rptv':     { name: '背投电视 RPTV（90 年代末）', r: [0.640, 0.335], g: [0.341, 0.586], b: [0.150, 0.070], src: SRC_GRADE },
    'ntsc1953': { name: 'NTSC 1953（FCC 原始规范）', r: [0.67, 0.33], g: [0.21, 0.71], b: [0.14, 0.08], src: SRC_UCF },
    'kds-vs19': { name: 'P22 @ KDS VS19（实测）', r: [0.625, 0.340], g: [0.285, 0.605], b: [0.150, 0.065], src: SRC_UCF },
    'nec-c400': { name: 'P22 @ NEC MultiSync C400（实测）', r: [0.610, 0.350], g: [0.307, 0.595], b: [0.150, 0.065], src: SRC_UCF },
    'mono-p1':  { name: '单色 P1 绿（Zn₂SiO₄:Mn，峰值 525nm）', mono: '#33ff33', src: { label: 'Curt Palme — CRT Phosphor Research (P1 525 nm, P3 602 nm)', url: 'https://curtpalme.com/forum_archived/crt_phosphor_research_20090315.pdf' } },
    'mono-p3':  { name: '单色 P3 琥珀（峰值 602nm）', mono: '#ffb000', src: { label: 'Curt Palme — CRT Phosphor Research (P1 525 nm, P3 602 nm)', url: 'https://curtpalme.com/forum_archived/crt_phosphor_research_20090315.pdf' } },
    'mono-p4':  { name: '单色 P4 白（黑白电视荧光粉）', mono: '#e9efff', src: { label: 'Wikipedia — Monochrome monitor (P1 green / P3 amber / P4 white)', url: 'https://en.wikipedia.org/wiki/Monochrome_monitor' } }
  };

  const WHITES = {
    'D65':  { name: 'D65（6504K）', xy: [0.3127, 0.3290] },
    'D93J': { name: '9300K+27MPCD（日本 NTSC-J，x.281 y.311）', xy: [0.281, 0.311], src: SRC_GRADE },
    'D93':  { name: 'D93（9300K 日光轨迹）', kelvin: 9300 },
    'C':    { name: 'Illuminant C（NTSC 1953，6774K）', xy: [0.31006, 0.31616], src: SRC_UCF },
    'D75':  { name: 'D75（7500K）', kelvin: 7500 },
    'D55':  { name: 'D55（5500K）', kelvin: 5500 }
  };

  // ---------------------------------------------------------------------------
  // Input signals (timing) and connections (bandwidth)
  // lines = (H-freq ÷ V-freq − V-blank time × H-freq) × (interlaced ? 2 : 1)
  // horizontal resolvable pixels = 2 × bandwidth(MHz) × active line time(µs); TVL = pixels × 3/4
  // ---------------------------------------------------------------------------
  const SRC_BT470 = { label: 'ITU-R BT.470-5（标称视频带宽 M/NTSC 4.2、B/G 5、I 5.5 MHz；行消隐 12 µs）', url: 'https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.470-5-199802-S!!PDF-E.pdf' };
  const SRC_EG27 = { label: 'SMPTE EG 27-2004（NTSC I 信号 1.3 MHz、Q 信号 0.4 MHz）', url: 'https://pub.smpte.org/doc/eg27/20041108-pub/eg0027-2004_stable2010.pdf' };
  const SRC_UCSB = { label: 'UCSB ECE160 Lecture 5（NTSC 有效行 52.7 µs）', url: 'https://courses.ece.ucsb.edu/ECE160/160_S11PMMS/ECE160Lecture5.pdf' };
  const SRC_RS170 = { label: 'Columbia CSEE4840 Video（15.75 kHz ÷ 60 Hz = 每场 262.5 行）', url: 'https://www.cs.columbia.edu/~sedwards/classes/2016/4840-spring/video.pdf' };
  const SRC_PAT80 = { label: 'US 4630099（NTSC 约 80 线/MHz；多数接收机约 3 MHz ≈ 240 线）', url: 'https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4630099' };
  const SRC_PAT1M = { label: 'US 4622578（许多接收机的色度解调带宽仅约 1 MHz）', url: 'https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4622578' };
  const SRC_VGA = { label: 'VGA 640×480 时序（25.175 MHz，31.469 kHz，59.94 Hz，每行 800 / 每场 525）', url: 'https://www.cs.columbia.edu/~sedwards/classes/2016/4840-spring/video.pdf' };
  const SRC_VIAFB = { label: 'Linux viafb 文档（640×480@60：有效 25.422 µs，场消隐 1.430 ms / 45 行）', url: 'https://docs.kernel.org/next/fb/viafb.html' };
  const SRC_SVGA = { label: 'Altium VGA 时序表（800×600@60：40 MHz，每行 1056）', url: 'https://techdocs.altium.com/display/FPGA/32-bit+VGA+Controllers+-+Timing+Information' };
  const SRC_XGA = { label: 'Columbia CSEE4840 Video（SVGA 37.8 kHz / 40 MHz，XGA 48.5 kHz / 65 MHz）', url: 'https://www.cs.columbia.edu/%7Esedwards/classes/2006/4840/video.pdf' };
  const SRC_MODEL1 = { label: 'Sega Retro — Model 1（496×384，24 kHz，逐行）', url: 'https://segaretro.org/Model_1' };
  const SRC_MEDRES = { label: 'Museum of the Game — 街机显示器时序（中分辨率 25.00 kHz / 60 Hz，有效 32.0 µs、15.4 ms）', url: 'https://arcade-museum.com/monitor.html' };
  const SRC_MDA = { label: 'Wikipedia — IBM MDA（720×350，18.432 kHz，50 Hz）', url: 'https://en.wikipedia.org/wiki/IBM_Monochrome_Display_Adapter' };
  const SRC_1080I = { label: 'SMPTE ST 274 / Wikipedia — 1080i（每帧 1125 行，33.75 kHz，每行 2200 / 有效 1920）', url: 'https://en.wikipedia.org/wiki/1080i' };

  const SIGNALS = {
    'ntsc-240p':  { name: '240p · NTSC 15 kHz（游戏机 / 街机）', params: { hfreq: 15.734, vfreq: 59.94, vblankMs: 1.430, hActive: 0.829, interlace: false }, alt: 'ntsc-480i', sources: [SRC_RS170, SRC_UCSB, SRC_BT470] },
    'ntsc-480i':  { name: '480i · NTSC 隔行（电视 / DVD）', params: { hfreq: 15.734, vfreq: 59.94, vblankMs: 1.430, hActive: 0.829, interlace: true }, alt: 'ntsc-240p', sources: [SRC_RS170, SRC_UCSB, SRC_BT470] },
    'pal-288p':   { name: '288p · PAL 15 kHz', params: { hfreq: 15.625, vfreq: 50, vblankMs: 1.568, hActive: 0.8125, interlace: false }, alt: 'pal-576i', sources: [SRC_BT470] },
    'pal-576i':   { name: '576i · PAL 隔行', params: { hfreq: 15.625, vfreq: 50, vblankMs: 1.568, hActive: 0.8125, interlace: true }, alt: 'pal-288p', sources: [SRC_BT470] },
    'mda-350':    { name: '350 线 · IBM MDA 18 kHz（单色终端）', params: { hfreq: 18.432, vfreq: 50, vblankMs: 1.011, hActive: 0.816, interlace: false }, sources: [SRC_MDA] },
    'medium-384p':{ name: '384p · 中分辨率 24/25 kHz（Sega Model 1/2）', params: { hfreq: 25.0, vfreq: 60, vblankMs: 1.307, hActive: 0.8, interlace: false }, sources: [SRC_MODEL1, SRC_MEDRES] },
    'vga-480p':   { name: '480p · VGA 31 kHz', params: { hfreq: 31.469, vfreq: 59.94, vblankMs: 1.430, hActive: 0.8, interlace: false }, sources: [SRC_VGA, SRC_VIAFB] },
    'svga-600p':  { name: '600p · SVGA 37.9 kHz', params: { hfreq: 37.879, vfreq: 60.317, vblankMs: 0.739, hActive: 0.758, interlace: false }, sources: [SRC_SVGA, SRC_XGA] },
    'xga-768p':   { name: '768p · XGA 48.4 kHz', params: { hfreq: 48.363, vfreq: 60.004, vblankMs: 0.786, hActive: 0.762, interlace: false }, sources: [SRC_XGA] },
    '1080i':      { name: '1080i · 33.75 kHz 隔行（BVM 等）', params: { hfreq: 33.75, vfreq: 60, vblankMs: 0.6667, hActive: 0.873, interlace: true }, sources: [SRC_1080I] }
  };
  const SIGNAL_PARAM_KEYS = ['hfreq', 'vfreq', 'vblankMs', 'hActive', 'interlace'];

  const CONNECTIONS = {
    'rgb':             { name: 'RGB / 色差（不限带宽）', lumaMHz: 0, chromaMHz: 0, sources: [] },
    'svideo':          { name: 'S 端子（亮度 5.0 / 色度 1.3 MHz）', lumaMHz: 5.0, chromaMHz: 1.3, sources: [SRC_BT470, SRC_EG27], note: 'S 端子的亮度不经陷波滤波，5 MHz 为经验值' },
    'composite-pal':   { name: '复合 · PAL B/G（5.0 / 1.3 MHz）', lumaMHz: 5.0, chromaMHz: 1.3, sources: [SRC_BT470] },
    'composite-comb':  { name: '复合 · NTSC 梳状滤波（4.2 / 1.3 MHz）', lumaMHz: 4.2, chromaMHz: 1.3, sources: [SRC_BT470, SRC_EG27] },
    'composite-notch': { name: '复合 · 普通电视陷波滤波（3.0 / 1.0 MHz）', lumaMHz: 3.0, chromaMHz: 1.0, sources: [SRC_PAT80, SRC_PAT1M] }
  };

  const clampN = (v, a, b, d) => { v = +v; return isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };

  /** Derived timing: lines per field, visible lines, active line time, horizontal resolution. */
  function deriveSignal(s) {
    const fh = clampN(s.hfreq, 5, 200, 15.734) * 1000, fv = clampN(s.vfreq, 20, 200, 60);
    const perField = fh / fv;
    const blank = Math.max(0, clampN(s.vblankMs, 0, 10, 0) / 1000 * fh);
    const activeField = Math.max(16, perField - blank);
    const lines = Math.round(activeField * (s.interlace ? 2 : 1));
    const activeUs = (1e6 / fh) * clampN(s.hActive, 0.3, 1, 0.83);
    const hres = s.lumaMHz > 0 ? 2 * s.lumaMHz * activeUs : Infinity;
    const cres = s.chromaMHz > 0 ? 2 * s.chromaMHz * activeUs : Infinity;
    return { perField, blank, activeField, lines, activeUs, hres, cres, tvl: hres * 0.75 };
  }

  /** H-freq (kHz) that yields a given number of visible lines with the current V-freq / blanking. */
  function hfreqForLines(s, lines) {
    const fv = clampN(s.vfreq, 20, 200, 60);
    const denom = 1 / fv - clampN(s.vblankMs, 0, 10, 0) / 1000;
    if (denom <= 0) return s.hfreq;
    return clampN(lines / (s.interlace ? 2 : 1) / denom / 1000, 5, 200, s.hfreq);
  }

  /** Expand signal / connection presets and derive the line count (idempotent). */
  function applySignal(s) {
    const sg = SIGNALS[s.signal]; if (sg) Object.assign(s, sg.params);
    const cn = CONNECTIONS[s.connection]; if (cn) { s.lumaMHz = cn.lumaMHz; s.chromaMHz = cn.chromaMHz; }
    const d = deriveSignal(s);
    if (s.signalLink) s.lines = d.lines;
    Object.defineProperty(s, '_sig', { value: d, enumerable: false, configurable: true, writable: true });
    return s;
  }

  // ---------------------------------------------------------------------------
  // Built-in LUTs (converted from libretro/slang-shaders reshade/shaders/LUT/*.png)
  // ---------------------------------------------------------------------------
  const LUTS = {
    'nec-xm29plus':            { name: 'NEC XM29plus 实拍', file: 'nec-xm29plus.bin', orig: 'NEC_XM29plus_capture.png', src: SRC_LUTS },
    'sony-trinitron-std50':    { name: 'Sony Trinitron Std 50（无 gamma）', file: 'sony-trinitron-std50.bin', orig: 'Sony_Trinitron_Std_50_no_gamma.png', src: SRC_LUTS },
    'mitsubishi-dp750sb-9300k':{ name: 'Mitsubishi Diamond Pro 750SB 9300K', file: 'mitsubishi-dp750sb-9300k.bin', orig: 'Mitsubishi_Diamond_Pro_750SB_9300K.png', src: SRC_LUTS },
    'nec-fe990-9300k':         { name: 'NEC MultiSync FE990 9300K', file: 'nec-fe990-9300k.bin', orig: 'NEC_MultiSync_FE990_9300K.png', src: SRC_LUTS },
    'kurozumi-d93-rec601':     { name: 'Kurozumi PVM 校色 D93 / Rec.601', file: 'kurozumi-d93-rec601.bin', orig: 'Kurozumi_64_D93_Rec601.png', src: SRC_LUTS },
    'kurozumi-d65-rec601':     { name: 'Kurozumi PVM 校色 D65 / Rec.601', file: 'kurozumi-d65-rec601.bin', orig: 'Kurozumi_64_D65_Rec601.png', src: SRC_LUTS },
    'kurozumi-d65-ebu':        { name: 'Kurozumi PVM 校色 D65 / EBU', file: 'kurozumi-d65-ebu.bin', orig: 'Kurozumi_64_D65_EBU.png', src: SRC_LUTS }
  };

  // ---------------------------------------------------------------------------
  // Monitor presets
  // ---------------------------------------------------------------------------
  const GROUPS = [
    ['pro', '广播 / 专业监视器'],
    ['tv', '家用电视'],
    ['pc', '电脑显示器'],
    ['arcade', '街机'],
    ['mono', '单色显示器'],
    ['generic', '通用']
  ];

  const PRESETS = [
    // ---------------- Professional ----------------
    {
      id: 'sony-bvm-d20f1', group: 'pro', name: 'Sony BVM-D20F1', sub: '广播级 · 900 TVL · 荫栅',
      desc: '索尼顶级广播监视器。HR Trinitron 荫栅（Aperture Grille），900 TVL，SMPTE-C 荧光粉，D65。扫描线锐利、几乎无辉光。',
      sources: [
        { label: 'crtdatabase.com — Sony BVM-D20F1U（Linecount 900 TVL）', url: 'https://crtdatabase.com/crts/sony/sony-bvm-d20f1u' },
        { label: 'Sony BVM D-Series brochure（SMPTE-C standard phosphors）', url: 'https://archive.org/download/bvm_dseries/bvm_dseries.pdf' },
        SRC_GRADE
      ],
      scanRange: [[15, 45]], scanRangeSrc: { label: 'Sony BVM-D20F1U 说明书（支持 15–45 kHz 行频）', url: 'https://www.manualsdir.com/manuals/147478/sony-bvm-d20f1u.html?page=10' },
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'aperture', tvl: 900, gamut: 'smpte-c', white: 'D65', gamma: 2.4, beamWidth: 0.55, sharpness: 0.9, scanStrength: 0.8, scanBloom: 0.3, glow: 0.05, halation: 0.006, curvatureX: 0, curvatureY: 0.008, cornerRadius: 0.01, vignette: 0.06, maskStrength: 0.75 }
    },
    {
      id: 'sony-pvm-20m4', group: 'pro', name: 'Sony PVM-20M4', sub: '专业 · 800 TVL · 0.31mm 荫栅',
      desc: '复古游戏圈最受追捧的 PVM 之一。HR Trinitron，800 TVL，荫栅间距 0.31 mm，SMPTE-C 荧光粉，出厂 D65（可切 D93）。',
      sources: [
        { label: 'Sony 产品目录 PVM-20M4U（800 TV lines, AG pitch 0.31 mm, phosphor SMPTE-C）', url: 'https://crtdatabase.com/crts/sony/sony-pvm-20s1wu/brochure.pdf' },
        { label: 'crtdatabase.com — Sony PVM-20M4U（800 TVL）', url: 'https://crtdatabase.com/crts/sony/sony-pvm-20m4u' },
        SRC_GRADE
      ],
      scanRange: [[15.0, 16.5]], scanRangeSrc: { label: 'crtdatabase.com — PVM-20M4U（Horizontal Scan Range: 15 kHz）', url: 'https://crtdatabase.com/crts/sony/sony-pvm-20m4u' },
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'aperture', tvl: 800, gamut: 'smpte-c', white: 'D65', gamma: 2.4, beamWidth: 0.6, sharpness: 0.85, scanStrength: 0.75, scanBloom: 0.35, glow: 0.07, halation: 0.01, curvatureX: 0, curvatureY: 0.012, cornerRadius: 0.015, vignette: 0.1, maskStrength: 0.7 }
    },
    {
      id: 'sony-pvm-20l4', group: 'pro', name: 'Sony PVM-20L4', sub: '专业 · 800 TVL · NTSC-J D93',
      desc: '800 TVL（4:3）荫栅，点距 0.31 mm。色彩系统按 Sony Megatron 的 PVM-20L4 预设取 NTSC-J（D93 白点），亮度略提。',
      sources: [
        { label: 'consolemods.org — PVM-20L4（800 TVL 4:3 / 600 TVL 16:9, 0.31 mm）', url: 'https://consolemods.org/wiki/CRT:PVM-20L4' },
        { label: 'Sony Megatron 预设 crt-sony-megatron-sony-pvm-20L4-sdr.slangp（colour_system=NTSC-J, brightness .15）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'aperture', tvl: 800, gamut: 'smpte-c', white: 'D93', gamma: 2.4, brightness: 0.03, beamWidth: 0.6, sharpness: 0.85, scanStrength: 0.75, glow: 0.07, halation: 0.01, curvatureX: 0, curvatureY: 0.012, cornerRadius: 0.015, vignette: 0.1, maskStrength: 0.7 }
    },
    {
      id: 'sony-pvm-1910', group: 'pro', name: 'Sony PVM-1910', sub: '专业 · 300 TVL 级 · NTSC-J',
      desc: '较早的 19 寸 PVM。按 Megatron 预设：荫栅、低 TVL 档、NTSC-J（D93）、亮度 +0.15、饱和度 +0.1。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-sony-pvm-1910-sdr.slangp（crt_resolution=300TVL, NTSC-J, brightness .15, saturation .1）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'aperture', tvl: 300, gamut: 'smpte-c', white: 'D93', gamma: 2.4, brightness: 0.03, saturation: 1.05, beamWidth: 0.7, sharpness: 0.75, scanStrength: 0.7, glow: 0.1, halation: 0.02, curvatureX: 0, curvatureY: 0.02, cornerRadius: 0.02, vignette: 0.15, maskStrength: 0.8 }
    },
    {
      id: 'sony-pvm-2730', group: 'pro', name: 'Sony PVM-2730', sub: '专业 · 600 TVL · NTSC-J',
      desc: '27 寸 PVM。按 Megatron 预设：荫栅、600 TVL 档、NTSC-J（D93）、亮度 +0.15。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-sony-pvm-2730-sdr.slangp', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'aperture', tvl: 600, gamut: 'smpte-c', white: 'D93', gamma: 2.4, brightness: 0.03, beamWidth: 0.65, sharpness: 0.8, scanStrength: 0.72, glow: 0.09, halation: 0.016, curvatureX: 0, curvatureY: 0.018, cornerRadius: 0.02, vignette: 0.12, maskStrength: 0.75 }
    },
    {
      id: 'jvc-tm-h1950cg', group: 'pro', name: 'JVC TM-H1950CG', sub: '专业 · 荫罩 · 800 TVL 档',
      desc: 'JVC 专业监视器。按 Megatron 预设：Shadow Mask（荫罩/点状），800 TVL 档。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-jvc-professional-TM-H1950CG-sdr.slangp（screen_type=shadow mask, crt_resolution=800TVL）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'shadow', tvl: 800, gamut: 'smpte-c', white: 'D65', gamma: 2.4, beamWidth: 0.62, sharpness: 0.8, scanStrength: 0.7, glow: 0.09, halation: 0.014, curvatureX: 0.01, curvatureY: 0.015, cornerRadius: 0.02, vignette: 0.12, maskStrength: 0.75 }
    },
    {
      id: 'kurozumi-pvm', group: 'pro', name: 'Kurozumi PVM 校色', sub: 'crt-royale-kurozumi · 荫栅 · D93 LUT',
      desc: '复刻 RetroArch 的 crt-royale-kurozumi 预设：荫栅、极细三元组、光束 sigma 0.02–0.16、低光晕（halation .0037），并使用 Kurozumi D93/Rec.601 LUT。',
      sources: [
        { label: 'crt-royale-kurozumi.slangp（mask_type=grille, beam_min/max_sigma .02/.16, halation_weight .0037, crt_gamma 2.4）', url: 'https://github.com/libretro/slang-shaders/blob/master/presets/crt-royale-kurozumi.slangp' },
        { label: 'LUT: Kurozumi_64_D93_Rec601.png', url: 'https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT' },
        SRC_ROYALE
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'aperture', tvl: 900, lut: 'kurozumi-d93-rec601', gamut: 'srgb', white: 'D65', gamma: 2.4, beamWidth: 0.45, sharpness: 0.9, scanStrength: 0.85, scanBloom: 0.45, glow: 0.05, halation: 0.012, curvatureX: 0, curvatureY: 0, cornerRadius: 0.008, vignette: 0.05, maskStrength: 0.7 }
    },

    // ---------------- Consumer TVs ----------------
    {
      id: 'sony-trinitron-tv', group: 'tv', name: 'Sony Trinitron 家用电视', sub: '荫栅 · 约 300 TVL · LUT 实测',
      desc: '典型的家用特丽珑电视：荫栅、较粗的条纹、柱面弧度（仅水平方向弯曲）。色彩使用 torridgristle 制作的 Sony Trinitron Std 50 LUT。',
      sources: [
        { label: 'LUT: Sony_Trinitron_Std_50_no_gamma.png（torridgristle，hunterk 于 2018-12-04 加入）', url: 'https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT' },
        SRC_LOTTES
      ],
      params: { signal: 'ntsc-240p', connection: 'svideo', maskType: 'aperture', tvl: 300, lut: 'sony-trinitron-std50', gamut: 'srgb', white: 'D65', gamma: 2.4, beamWidth: 0.75, sharpness: 0.65, scanStrength: 0.65, scanBloom: 0.45, glow: 0.2, halation: 0.06, curvatureX: 0, curvatureY: 0.035, cornerRadius: 0.035, vignette: 0.25, maskStrength: 0.9 }
    },
    {
      id: 'ntsc-j-consumer', group: 'tv', name: '日版家用显像管（NTSC-J）', sub: '槽罩 · 300 TVL · P22-J 9300K',
      desc: '按 Grade 的 NTSC-J 默认标准：P22-J 荧光粉、9300K+27MPCD 白点；家用电视常见的槽罩（Slot Mask）与球面弧度。',
      sources: [SRC_GRADE, SRC_LOTTES],
      params: { signal: 'ntsc-240p', connection: 'svideo', maskType: 'slot', tvl: 300, gamut: 'p22-j', white: 'D93J', gamma: 2.4, beamWidth: 0.8, sharpness: 0.6, scanStrength: 0.6, scanBloom: 0.5, glow: 0.24, halation: 0.07, curvatureX: 0.025, curvatureY: 0.035, cornerRadius: 0.045, vignette: 0.3, maskStrength: 0.9 }
    },
    {
      id: 'jvc-d-series', group: 'tv', name: 'JVC D-Series AV-36D501', sub: '槽罩 · 600 TVL 档 · NTSC-U',
      desc: '美版高端家用电视。按 Megatron 预设：Slot Mask、亮度 +0.2、对比度与饱和度不变。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-jvc-d-series-AV-36D501-sdr.slangp（screen_type=slot mask, brightness .2）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'svideo', maskType: 'slot', tvl: 600, gamut: 'smpte-c', white: 'D65', gamma: 2.4, brightness: 0.04, beamWidth: 0.72, sharpness: 0.7, scanStrength: 0.65, glow: 0.18, halation: 0.05, curvatureX: 0.02, curvatureY: 0.028, cornerRadius: 0.04, vignette: 0.22, maskStrength: 0.85 }
    },
    {
      id: 'toshiba-microfilter', group: 'tv', name: 'Toshiba Microfilter', sub: '荫罩 · 600 TVL 档',
      desc: '东芝 Microfilter 系列家用电视。按 Megatron 预设：Shadow Mask。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-toshiba-microfilter-sdr.slangp（screen_type=shadow mask）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'svideo', maskType: 'shadow', tvl: 600, gamut: 'smpte-c', white: 'D65', gamma: 2.4, beamWidth: 0.75, sharpness: 0.65, scanStrength: 0.62, glow: 0.2, halation: 0.06, curvatureX: 0.025, curvatureY: 0.032, cornerRadius: 0.045, vignette: 0.25, maskStrength: 0.85 }
    },
    {
      id: 'bang-olufsen-mx8000', group: 'tv', name: 'Bang & Olufsen MX8000', sub: '槽罩 · 600 TVL 档',
      desc: 'B&O MX8000 电视。按 Megatron 预设：Slot Mask。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-bang-olufsen-mx8000-sdr.slangp（screen_type=slot mask）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'svideo', maskType: 'slot', tvl: 600, gamut: 'smpte-c', white: 'D65', gamma: 2.4, beamWidth: 0.72, sharpness: 0.7, scanStrength: 0.65, glow: 0.18, halation: 0.05, curvatureX: 0.02, curvatureY: 0.028, cornerRadius: 0.04, vignette: 0.22, maskStrength: 0.85 }
    },
    {
      id: 'aeg-ctv-4800', group: 'tv', name: 'AEG CTV 4800 VT（PAL）', sub: '槽罩 · 300 TVL 档 · PAL',
      desc: '欧洲 PAL 家用电视。槽罩、低 TVL、饱和度提高（Megatron 预设 saturation .45）；色彩按 Grade 的 PAL 标准取 EBU 470BG 荧光粉、D65。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-aeg-CTV-4800-VT（screen_type=slot mask, crt_resolution=300TVL, saturation .45）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_GRADE
      ],
      params: { signal: 'pal-288p', connection: 'composite-pal', maskType: 'slot', tvl: 300, gamut: 'ebu', white: 'D65', gamma: 2.4, saturation: 1.22, beamWidth: 0.82, sharpness: 0.55, scanStrength: 0.6, scanBloom: 0.5, glow: 0.24, halation: 0.07, curvatureX: 0.03, curvatureY: 0.04, cornerRadius: 0.05, vignette: 0.3, maskStrength: 0.95 }
    },

    // ---------------- Computer monitors ----------------
    {
      id: 'commodore-1084s', group: 'pc', name: 'Commodore 1084S', sub: '槽罩 · 0.42mm · 15kHz · PAL',
      desc: 'Amiga/C64 时代的经典显示器（Philips CM8833 系）。14 寸（可视 13 寸），槽状三元组点距 0.42 mm（约 470 组/画面高 → tvl≈450），15 kHz，PAL 版 640×256。',
      sources: [
        { label: 'Big Book of Amiga Hardware — 1084S（slotted triplet pitch 0.42 mm, 15625 Hz）', url: 'https://bigbookofamigahardware.com/bboah/product.aspx?id=850' },
        { label: 'crtdatabase.com — Commodore 1084S-P（Pitch 0.42 mm）', url: 'https://crtdatabase.com/crts/commodore/commodore-1084s-p' },
        SRC_GRADE
      ],
      scanRange: [[15.4, 16.0]], scanRangeSrc: { label: 'Big Book of Amiga Hardware（1084 系列均为 15.75 kHz 显示器）', url: 'https://bigbookofamigahardware.com/bboah/product.aspx?id=850' },
      params: { signal: 'pal-288p', connection: 'rgb', maskType: 'slot', tvl: 450, gamut: 'ebu', white: 'D65', gamma: 2.4, beamWidth: 0.75, sharpness: 0.7, scanStrength: 0.62, scanBloom: 0.45, glow: 0.2, halation: 0.05, curvatureX: 0.022, curvatureY: 0.03, cornerRadius: 0.04, vignette: 0.22, maskStrength: 0.9 }
    },
    {
      id: 'nec-xm29plus', group: 'pc', name: 'NEC XM29plus', sub: '多频 · 槽罩 · LUT 实拍',
      desc: '29 寸多频显示器（常见于街机/PC 改装）。复刻 crt-royale-xm29plus：槽罩、三元组 3 像素、平面几何、bloom_excess .335、diffusion .075，色彩用 XM29plus 实拍 LUT。',
      sources: [
        { label: 'crt-royale-xm29plus.slangp（mask_type=slot, mask_triad_size_desired=3, beam_max_sigma .25, diffusion .075）', url: 'https://github.com/libretro/slang-shaders/blob/master/presets/crt-royale-xm29plus.slangp' },
        { label: 'LUT: NEC_XM29plus_capture.png（torridgristle）', url: 'https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT' },
        SRC_ROYALE
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'slot', maskPitchPx: 3, lut: 'nec-xm29plus', gamut: 'srgb', white: 'D65', gamma: 2.4, beamWidth: 0.72, sharpness: 0.75, scanStrength: 0.7, scanBloom: 0.55, glow: 0.22, halation: 0.075, curvatureX: 0, curvatureY: 0, cornerRadius: 0.01, vignette: 0.08, maskStrength: 0.85 }
    },
    {
      id: 'viewsonic-a90f', group: 'pc', name: 'ViewSonic A90f+', sub: 'VGA 31kHz · 荫罩 · 800 TVL 档',
      desc: '90 年代末的 19 寸 PC 显示器。按 Megatron 预设：Shadow Mask、800 TVL 档；VGA 行倍频，默认 480 线。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-viewsonic-A90f+-sdr.slangp（screen_type=shadow mask, crt_resolution=800TVL）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'vga-480p', connection: 'rgb', maskType: 'shadow', tvl: 800, gamut: 'srgb', white: 'D93', gamma: 2.3, beamWidth: 0.85, sharpness: 0.9, scanStrength: 0.35, scanBloom: 0.6, glow: 0.08, halation: 0.02, curvatureX: 0.006, curvatureY: 0.008, cornerRadius: 0.012, vignette: 0.08, maskStrength: 0.7 }
    },
    {
      id: 'mitsubishi-dp750sb', group: 'pc', name: 'Mitsubishi Diamond Pro 750SB', sub: 'VGA · 荫栅 · 9300K LUT',
      desc: '三菱钻石珑 PC 显示器（Diamondtron 荫栅），VGA 480 线。色彩使用 torridgristle 制作的 Diamond Pro 750SB 9300K LUT。',
      sources: [
        { label: 'LUT: Mitsubishi_Diamond_Pro_750SB_9300K.png（torridgristle）', url: 'https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT' }
      ],
      params: { signal: 'vga-480p', connection: 'rgb', maskType: 'aperture', tvl: 800, lut: 'mitsubishi-dp750sb-9300k', gamut: 'srgb', white: 'D65', gamma: 2.3, beamWidth: 0.85, sharpness: 0.9, scanStrength: 0.35, scanBloom: 0.6, glow: 0.08, halation: 0.02, curvatureX: 0, curvatureY: 0.006, cornerRadius: 0.01, vignette: 0.06, maskStrength: 0.65 }
    },
    {
      id: 'nec-fe990', group: 'pc', name: 'NEC MultiSync FE990', sub: 'VGA · 9300K LUT',
      desc: 'NEC MultiSync FE990 19 寸 PC 显示器，VGA 480 线。色彩使用 torridgristle 制作的 FE990 9300K LUT。',
      sources: [
        { label: 'LUT: NEC_MultiSync_FE990_9300K.png（torridgristle）', url: 'https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT' }
      ],
      params: { signal: 'vga-480p', connection: 'rgb', maskType: 'shadow', tvl: 800, lut: 'nec-fe990-9300k', gamut: 'srgb', white: 'D65', gamma: 2.3, beamWidth: 0.85, sharpness: 0.9, scanStrength: 0.35, scanBloom: 0.6, glow: 0.08, halation: 0.02, curvatureX: 0.004, curvatureY: 0.006, cornerRadius: 0.01, vignette: 0.06, maskStrength: 0.65 }
    },

    // ---------------- Arcade ----------------
    {
      id: 'crt-lottes-arcade', group: 'arcade', name: 'crt-lottes 街机', sub: 'Lottes 默认参数 · CGA 街机',
      desc: 'Timothy Lottes 的公有领域着色器默认值，“风格接近一台非常好的 CGA 街机显示器”：hardScan -8、hardPix -3、warpX .031、warpY .041、maskDark .5 / maskLight 1.5、拉伸 VGA 荫罩、bloom .15。',
      sources: [SRC_LOTTES],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'lottes-vga-stretched', maskPitchPx: 0, tvl: 600, gamut: 'srgb', white: 'D65', gamma: 2.4, beamWidth: 0.7, sharpness: 0.7, scanStrength: 0.75, scanBloom: 0.35, glow: 0.15, halation: 0.04, curvatureX: 0.031, curvatureY: 0.041, cornerRadius: 0.03, vignette: 0.2, maskStrength: 1.0 }
    },
    {
      id: 'sega-virtua-fighter', group: 'arcade', name: 'Sega Virtua Fighter 机台', sub: '槽罩 · 中分辨率 24 kHz',
      desc: 'SEGA Model 1/2 机台显示器。按 Megatron 预设：Slot Mask；输入信号为 Model 1/2 的 496×384 中分辨率（24 kHz 级）。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-sega-virtua-fighter-sdr.slangp（screen_type=slot mask）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON, SRC_MODEL1
      ],
      params: { signal: 'medium-384p', connection: 'rgb', maskType: 'slot', tvl: 600, gamut: 'smpte-c', white: 'D65', gamma: 2.4, beamWidth: 0.75, sharpness: 0.7, scanStrength: 0.68, glow: 0.2, halation: 0.05, curvatureX: 0.02, curvatureY: 0.03, cornerRadius: 0.035, vignette: 0.2, maskStrength: 0.9 }
    },
    {
      id: 'sammy-atomiswave', group: 'arcade', name: 'Sammy Atomiswave 机台', sub: '槽罩 · NTSC-J · 高饱和',
      desc: '按 Megatron 预设：Slot Mask、NTSC-J（D93）、亮度 +0.05、饱和度 +0.45。',
      sources: [
        { label: 'Sony Megatron 预设 crt-sony-megatron-sammy-atomiswave-sdr.slangp（slot mask, NTSC-J, brightness .05, saturation .45）', url: 'https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets' },
        SRC_MEGATRON
      ],
      params: { signal: 'ntsc-240p', connection: 'rgb', maskType: 'slot', tvl: 600, gamut: 'smpte-c', white: 'D93', gamma: 2.4, brightness: 0.01, saturation: 1.22, beamWidth: 0.75, sharpness: 0.7, scanStrength: 0.68, glow: 0.2, halation: 0.05, curvatureX: 0.02, curvatureY: 0.03, cornerRadius: 0.035, vignette: 0.2, maskStrength: 0.9 }
    },

    // ---------------- Monochrome ----------------
    {
      id: 'mono-green', group: 'mono', name: '绿色单色显示器（P1）', sub: '终端 / 早期 PC',
      desc: '“绿屏”：P1 荧光粉（发光峰值约 525 nm）。无彩色荧光罩，较强辉光。',
      sources: [GAMUTS['mono-p1'].src, GAMUTS['mono-p4'].src],
      params: { signal: 'mda-350', connection: 'rgb', maskType: 'none', gamut: 'mono-p1', white: 'D65', gamma: 2.2, contrast: 1.1, beamWidth: 0.8, sharpness: 0.75, scanStrength: 0.45, scanBloom: 0.5, glow: 0.35, glowRadius: 1.2, halation: 0.08, curvatureX: 0.02, curvatureY: 0.03, cornerRadius: 0.04, vignette: 0.3, noise: 0.03 }
    },
    {
      id: 'mono-amber', group: 'mono', name: '琥珀色单色显示器（P3）', sub: '终端 / 早期 PC',
      desc: 'P3 琥珀荧光粉（发光峰值约 602 nm），曾以“更护眼”为卖点。',
      sources: [GAMUTS['mono-p3'].src, GAMUTS['mono-p4'].src],
      params: { signal: 'mda-350', connection: 'rgb', maskType: 'none', gamut: 'mono-p3', white: 'D65', gamma: 2.2, contrast: 1.1, beamWidth: 0.8, sharpness: 0.75, scanStrength: 0.45, scanBloom: 0.5, glow: 0.32, glowRadius: 1.2, halation: 0.08, curvatureX: 0.02, curvatureY: 0.03, cornerRadius: 0.04, vignette: 0.3, noise: 0.03 }
    },
    {
      id: 'mono-white', group: 'mono', name: '白色单色显示器（P4）', sub: '“纸白”终端',
      desc: 'P4 白色荧光粉（与早期黑白电视相同），略偏冷。',
      sources: [GAMUTS['mono-p4'].src],
      params: { signal: 'mda-350', connection: 'rgb', maskType: 'none', gamut: 'mono-p4', white: 'D65', gamma: 2.2, contrast: 1.05, beamWidth: 0.8, sharpness: 0.8, scanStrength: 0.4, scanBloom: 0.5, glow: 0.25, glowRadius: 1.2, halation: 0.06, curvatureX: 0.02, curvatureY: 0.03, cornerRadius: 0.04, vignette: 0.28, noise: 0.02 }
    },

    // ---------------- Generic ----------------
    {
      id: 'reading-light', group: 'generic', name: '轻度扫描线（适合阅读）', sub: '480 线 · 无荧光罩',
      desc: '只叠加淡淡的 480 线扫描线和一点辉光，日常浏览也不影响阅读。',
      sources: [SRC_LOTTES],
      params: { signal: 'vga-480p', connection: 'rgb', maskType: 'none', scanStrength: 0.35, beamWidth: 0.8, scanBloom: 0.5, beamBlurV: 0.1, sharpness: 0.95, glow: 0.08, halation: 0.02, curvatureX: 0, curvatureY: 0, cornerRadius: 0, vignette: 0.08, gamut: 'srgb', gamma: 2.2 }
    },
    {
      id: 'arcade-heavy', group: 'generic', name: '重度复古（强弧度 + 辉光）', sub: '演示效果用',
      desc: '夸张的球面弧度、粗扫描线、强辉光和光晕，适合截图和演示。',
      sources: [SRC_LOTTES, SRC_GRADE],
      params: { signal: 'ntsc-240p', connection: 'composite-notch', maskType: 'shadow', tvl: 300, gamut: 'p22-80', white: 'D93J', gamma: 2.5, saturation: 1.1, beamWidth: 0.85, sharpness: 0.5, scanStrength: 0.75, scanBloom: 0.6, glow: 0.35, glowRadius: 2.0, halation: 0.12, curvatureX: 0.06, curvatureY: 0.08, cornerRadius: 0.07, vignette: 0.4, maskStrength: 1.1, noise: 0.03, flicker: 0.02 }
    }
  ];

  const PRESET_MAP = Object.fromEntries(PRESETS.map(p => [p.id, p]));

  /** Merge defaults ← preset ← overrides (with optional keys kept from previous overrides). */
  function presetParams(id, customPresets) {
    if (id && String(id).startsWith('custom:')) {
      const cp = (customPresets || {})[String(id).slice(7)];
      return cp ? cp.params : {};
    }
    const p = PRESET_MAP[id];
    return p ? p.params : {};
  }

  /** state = { preset, overrides }  →  full settings object */
  function resolveSettings(state, customPresets) {
    state = state || {};
    return applySignal(Object.assign({}, DEFAULTS, presetParams(state.preset, customPresets), state.overrides || {}));
  }

  global.CRTSimData = { DEFAULTS, GAMUTS, WHITES, LUTS, GROUPS, PRESETS, PRESET_MAP, resolveSettings, presetParams, SIGNALS, SIGNAL_PARAM_KEYS, CONNECTIONS, deriveSignal, hfreqForLines, applySignal, SOURCES: { SRC_GRADE, SRC_UCF, SRC_MEGATRON, SRC_LOTTES, SRC_ROYALE, SRC_LUTS } };
})(typeof window !== 'undefined' ? window : globalThis);
