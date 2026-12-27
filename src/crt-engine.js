/*!
 * CRT Sim engine — scanlines, phosphor masks, glow, curvature and colour/LUT for any web page.
 *
 * Original code: MIT License (see LICENSE).
 * The media-mode fragment shader is a GLSL ES 3.0 port of Timothy Lottes'
 * "PUBLIC DOMAIN CRT STYLED SCAN-LINE SHADER" (crt-lottes.slang, libretro/slang-shaders),
 * extended with LUT / phosphor-gamut colour handling, brightness-dependent beam width and halation.
 * Reference numbers (phosphor primaries, TVL→mask pitch, monitor presets) come from the sources in CREDITS.md.
 *
 * Two render paths:
 *  - Page mode  : two stacked, viewport-fixed overlay layers using `backdrop-filter: url(#svgFilter)`.
 *                 Stage A = colour/LUT/beam blur + scanlines, Stage B = glow/halation/curvature + mask.
 *                 Falls back to `filter` on <html> (colour only) where SVG backdrop filters are unavailable.
 *  - Media mode : a WebGL2 canvas placed over <video>/<canvas> elements, running the Lottes-style shader
 *                 on the real pixels (exact 3D LUT, real beam profile, mask, bloom, curvature).
 */
(function (global) {
  'use strict';

  const DATA = global.CRTSimData;
  if (!DATA) throw new Error('CRT Sim: presets.js must be loaded before crt-engine.js');

  const VERSION = '1.0.0';
  const LAYER_TAG = 'crt-sim-layer';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let UID = 0;

  // ===========================================================================
  // Small helpers
  // ===========================================================================
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const srgbToLin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const linToSrgb = v => { v = Math.max(0, v); return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
  const fmt = v => (Math.abs(v) < 1e-6 ? '0' : (+v).toFixed(5).replace(/0+$/, '').replace(/\.$/, ''));
  const reducedMotion = () => !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function svgEl(tag, attrs, children) {
    const e = document.createElementNS(SVG_NS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, String(attrs[k]));
    if (children) for (const c of children) if (c) e.appendChild(c);
    return e;
  }

  function setStyles(el, styles) {
    for (const k in styles) el.style.setProperty(k, styles[k], 'important');
  }

  function parseAspect(a) {
    if (!a || a === 'full' || a === 'auto' || a === 'stretch') return null;
    const m = /^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/.exec(String(a));
    return m ? (+m[1] / +m[2]) : null;
  }

  // ===========================================================================
  // 3×3 matrix maths & colourimetry
  // ===========================================================================
  const M3 = {
    mul(a, b) { const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]; return r; },
    vec(m, v) { return [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]]; },
    inv(m) {
      const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
      const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
      const det = a * A + b * B + c * C;
      if (Math.abs(det) < 1e-12) return M3.I();
      const k = 1 / det;
      return [[A * k, -(b * i - c * h) * k, (b * f - c * e) * k], [B * k, (a * i - c * g) * k, -(a * f - c * d) * k], [C * k, -(a * h - b * g) * k, (a * e - b * d) * k]];
    },
    I() { return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; },
    scale(m, s) { return m.map(r => r.map(v => v * s)); },
    lerp(a, b, t) { return a.map((r, i) => r.map((v, j) => v + (b[i][j] - v) * t)); },
    isIdentity(m, eps = 1e-4) { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (Math.abs(m[i][j] - (i === j ? 1 : 0)) > eps) return false; return true; }
  };

  const LUMA = [0.2126, 0.7152, 0.0722];
  const XYZ_TO_SRGB = [[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]];

  /** CIE daylight locus (valid 4000–25000 K). */
  function kelvinToXY(T) {
    T = clamp(T, 4000, 25000);
    const x = T <= 7000
      ? -4.6070e9 / T ** 3 + 2.9678e6 / T ** 2 + 0.09911e3 / T + 0.244063
      : -2.0064e9 / T ** 3 + 1.9018e6 / T ** 2 + 0.24748e3 / T + 0.237040;
    return [x, -3.0 * x * x + 2.87 * x - 0.275];
  }

  function whiteXY(w) {
    if (Array.isArray(w)) return w;
    if (typeof w === 'number') return kelvinToXY(w);
    const e = DATA.WHITES[w];
    if (!e) return [0.3127, 0.3290];
    return e.xy || kelvinToXY(e.kelvin);
  }

  function primariesToXYZ(r, g, b, wxy) {
    const col = p => [p[0] / p[1], 1, (1 - p[0] - p[1]) / p[1]];
    const R = col(r), G = col(g), B = col(b);
    const P = [[R[0], G[0], B[0]], [R[1], G[1], B[1]], [R[2], G[2], B[2]]];
    const W = [wxy[0] / wxy[1], 1, (1 - wxy[0] - wxy[1]) / wxy[1]];
    const S = M3.vec(M3.inv(P), W);
    return P.map(row => row.map((v, i) => v * S[i]));
  }

  function hexToLin(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    return [srgbToLin(((n >> 16) & 255) / 255), srgbToLin(((n >> 8) & 255) / 255), srgbToLin((n & 255) / 255)];
  }

  /**
   * Build the colour transform for a settings object.
   * signal : contrast/brightness in signal (gamma-encoded) space
   * gamma  : CRT EOTF exponent
   * matrix : linear CRT RGB → linear sRGB (phosphor gamut, white point, saturation)
   */
  function buildColour(s) {
    const g = DATA.GAMUTS[s.gamut] || DATA.GAMUTS.srgb;
    let M;
    if (g.mono) {
      const t = hexToLin(g.mono); const mx = Math.max(...t);
      const tint = t.map(v => v / mx);
      M = tint.map(tv => LUMA.map(l => tv * l));
    } else {
      const toXYZ = primariesToXYZ(g.r, g.g, g.b, whiteXY(s.white));
      M = M3.mul(XYZ_TO_SRGB, toXYZ);
      const wr = M3.vec(M, [1, 1, 1]);
      const mx = Math.max(...wr);
      if (mx > 1) M = M3.scale(M, 1 / mx);
      const sat = num(s.saturation, 1);
      if (Math.abs(sat - 1) > 1e-4) {
        const L = [LUMA, LUMA, LUMA];
        M = M3.mul(M3.lerp(L, M3.I(), sat), M);
      }
    }
    const contrast = num(s.contrast, 1), brightness = num(s.brightness, 0);
    return {
      slope: contrast,
      intercept: brightness + 0.5 * (1 - contrast),
      gamma: clamp(num(s.gamma, 2.4), 1, 4),
      matrix: M,
      mono: !!g.mono
    };
  }

  // ===========================================================================
  // LUTs: parsing, sampling, and a matrix+curves fit for the SVG path
  // ===========================================================================
  // Internal LUT format: { size: N, data: Uint8Array(N*N*N*3) } ordered [b][g][r][rgb] (r fastest)

  function decodeBinLut(buf) {
    const u8 = new Uint8Array(buf);
    if (u8[0] !== 67 || u8[1] !== 76 || u8[2] !== 85 || u8[3] !== 84) throw new Error('Not a CLUT file');
    const n = u8[4];
    return { size: n, data: u8.slice(5, 5 + n * n * n * 3) };
  }

  function encodeBinLut(lut) {
    const out = new Uint8Array(5 + lut.data.length);
    out.set([67, 76, 85, 84, lut.size]); out.set(lut.data, 5);
    return out;
  }

  function u8ToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToU8(b64) { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

  function lutSample(lut, r, g, b) {
    const n = lut.size, d = lut.data, m = n - 1;
    const fr = clamp(r, 0, 1) * m, fg = clamp(g, 0, 1) * m, fb = clamp(b, 0, 1) * m;
    const r0 = Math.min(m - 1, Math.floor(fr)) | 0, g0 = Math.min(m - 1, Math.floor(fg)) | 0, b0 = Math.min(m - 1, Math.floor(fb)) | 0;
    const tr = fr - r0, tg = fg - g0, tb = fb - b0;
    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const at = (ri, gi, bi) => d[((bi * n + gi) * n + ri) * 3 + c];
      const c00 = at(r0, g0, b0) * (1 - tr) + at(r0 + 1, g0, b0) * tr;
      const c10 = at(r0, g0 + 1, b0) * (1 - tr) + at(r0 + 1, g0 + 1, b0) * tr;
      const c01 = at(r0, g0, b0 + 1) * (1 - tr) + at(r0 + 1, g0, b0 + 1) * tr;
      const c11 = at(r0, g0 + 1, b0 + 1) * (1 - tr) + at(r0 + 1, g0 + 1, b0 + 1) * tr;
      out[c] = ((c00 * (1 - tg) + c10 * tg) * (1 - tb) + (c01 * (1 - tg) + c11 * tg) * tb) / 255;
    }
    return out;
  }

  /** Resample any LUT (Float32 0..1 or Uint8) to an internal Uint8 LUT of size m. */
  function resampleLut(src, m) {
    const n = src.size;
    if (n === m && src.data instanceof Uint8Array) return src;
    const tmp = { size: n, data: src.data instanceof Uint8Array ? src.data : Uint8Array.from(src.data, v => clamp(Math.round(v * 255), 0, 255)) };
    const out = new Uint8Array(m * m * m * 3);
    for (let b = 0; b < m; b++) for (let g = 0; g < m; g++) for (let r = 0; r < m; r++) {
      const c = lutSample(tmp, r / (m - 1), g / (m - 1), b / (m - 1));
      const o = ((b * m + g) * m + r) * 3;
      out[o] = Math.round(c[0] * 255); out[o + 1] = Math.round(c[1] * 255); out[o + 2] = Math.round(c[2] * 255);
    }
    return { size: m, data: out };
  }

  /** Parse an Adobe/Resolve .cube file (LUT_3D_SIZE). */
  function parseCube(text) {
    let size = 0, dmin = [0, 0, 0], dmax = [1, 1, 1];
    const vals = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      const up = line.toUpperCase();
      if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
      if (up.startsWith('DOMAIN_MIN')) { dmin = line.split(/\s+/).slice(1, 4).map(Number); continue; }
      if (up.startsWith('DOMAIN_MAX')) { dmax = line.split(/\s+/).slice(1, 4).map(Number); continue; }
      if (up.startsWith('LUT_1D_SIZE')) throw new Error('只支持 3D LUT（LUT_3D_SIZE）');
      if (/^[A-Z_]/.test(up)) continue;
      const p = line.split(/\s+/).map(Number);
      if (p.length >= 3 && p.every(isFinite)) vals.push(p[0], p[1], p[2]);
    }
    if (!size || vals.length < size * size * size * 3) throw new Error('无效的 .cube 文件');
    const f = new Float32Array(size * size * size * 3);
    for (let i = 0; i < f.length; i++) { const c = i % 3; f[i] = clamp((vals[i] - dmin[c]) / ((dmax[c] - dmin[c]) || 1), 0, 1); }
    // .cube order is r fastest, then g, then b — same as ours
    return resampleLut({ size, data: f }, Math.min(size, 33));
  }

  /** Parse a RetroArch/ReShade strip LUT from ImageData (width = N*N, height = N). */
  function parseLutImage(img) {
    const n = img.height;
    if (img.width !== n * n) throw new Error('LUT 图片尺寸应为 (N×N) × N，例如 1024×32');
    const f = new Uint8Array(n * n * n * 3);
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const si = (g * img.width + b * n + r) * 4, o = ((b * n + g) * n + r) * 3;
      f[o] = img.data[si]; f[o + 1] = img.data[si + 1]; f[o + 2] = img.data[si + 2];
    }
    return resampleLut({ size: n, data: f }, Math.min(n, 33));
  }

  function solve4(A, y) { // Gaussian elimination, 4×4
    const M = A.map((r, i) => r.concat([y[i]]));
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const d = M[c][c] || 1e-9;
      for (let r = 0; r < 4; r++) if (r !== c) { const k = M[r][c] / d; for (let j = c; j < 5; j++) M[r][j] -= k * M[c][j]; }
    }
    return M.map((r, i) => r[4] / (r[i] || 1e-9));
  }

  /**
   * Approximate a 3D LUT with  out = curves( M·in + b )  so it can run inside an SVG filter
   * (feColorMatrix + feComponentTransfer). The gray-axis response defines the curves;
   * the matrix is a least-squares fit of the de-curved LUT.
   */
  function fitLut(lut) {
    if (lut._fit) return lut._fit;
    const K = 33, curves = [[], [], []];
    for (let k = 0; k < K; k++) { const t = k / (K - 1); const c = lutSample(lut, t, t, t); for (let ch = 0; ch < 3; ch++) curves[ch].push(c[ch]); }
    for (const cv of curves) for (let k = 1; k < K; k++) cv[k] = Math.max(cv[k], cv[k - 1] + 1e-5);
    const inv = (cv, y) => {
      if (y <= cv[0]) return 0; if (y >= cv[K - 1]) return 1;
      let lo = 0, hi = K - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cv[mid] <= y) lo = mid; else hi = mid; }
      return (lo + (y - cv[lo]) / (cv[hi] - cv[lo])) / (K - 1);
    };
    const G = 9, ATA = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], ATy = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (let bi = 0; bi < G; bi++) for (let gi = 0; gi < G; gi++) for (let ri = 0; ri < G; ri++) {
      const x = [ri / (G - 1), gi / (G - 1), bi / (G - 1), 1];
      const o = lutSample(lut, x[0], x[1], x[2]);
      for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) ATA[i][j] += x[i] * x[j]; for (let ch = 0; ch < 3; ch++) ATy[ch][i] += x[i] * inv(curves[ch], o[ch]); }
    }
    const m = ATy.map(v => solve4(ATA, v)); // 3 rows × [r g b offset]
    lut._fit = { m, curves };
    return lut._fit;
  }

  // ===========================================================================
  // Phosphor mask tiles (shared by page and media mode)
  // ===========================================================================
  /**
   * Returns { w, h, m: Float32Array(w*h*3) } — linear-light multipliers per device pixel.
   * Generic masks use an analytic pattern supersampled 4×4; Lottes masks follow crt-lottes.slang exactly.
   */
  function makeMaskTile(type, pitch, strength) {
    const s = clamp(num(strength, 0.8), 0, 2);
    const mDark = Math.max(0, 1 - 0.5 * s), mLight = 1 + 0.5 * s;
    const p = Math.max(2, Math.round(pitch));
    let w, h, cov; // cov(x, y) → [r, g, b] coverage in [0,1], x/y in tile px (float)

    const stripe = (u, gapFrac) => { // u in [0,1) across one triad → rgb coverage for stripes with black matrix gap
      const k = Math.min(2, Math.floor(u * 3)); const f = u * 3 - k;
      const on = f > gapFrac / 2 && f < 1 - gapFrac / 2 ? 1 : 0;
      const c = [0, 0, 0]; c[k] = on; return c;
    };

    if (type && type.startsWith('lottes')) {
      const q = Math.max(1, Math.round(p / 3)); // integer scale of Lottes' 1-px patterns on high-DPI screens
      let lw, lh, fn;
      if (type === 'lottes-tv') { // shadowMask 1: very compressed TV-style shadow mask
        lw = 6; lh = 2; fn = (x, y) => { const odd = (x / 6) % 1 < 0.5 ? 1 : 0; const dark = ((y + odd) * 0.5) % 1 < 0.5; const c = [0, 0, 0]; c[Math.floor(x % 3)] = 1; return { c, line: dark ? mDark / mLight : 1 }; };
      } else if (type === 'lottes-vga') { // shadowMask 4
        lw = 6; lh = 4; fn = (x, y) => { const fy = Math.floor(y * 0.5); const xx = (Math.floor(x) + fy * 3) % 6; const c = [0, 0, 0]; c[Math.floor(xx / 2)] = 1; return { c, line: 1 }; };
      } else if (type === 'lottes-vga-stretched') { // shadowMask 3
        lw = 6; lh = 2; fn = (x, y) => { const xx = (Math.floor(x) + Math.floor(y) * 3) % 6; const c = [0, 0, 0]; c[Math.floor(xx / 2)] = 1; return { c, line: 1 }; };
      } else { // lottes aperture (shadowMask 2)
        lw = 3; lh = 1; fn = x => { const c = [0, 0, 0]; c[Math.floor(x) % 3] = 1; return { c, line: 1 }; };
      }
      w = lw * q; h = lh * q;
      const m = new Float32Array(w * h * 3);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const r = fn(Math.floor(x / q) + 0.5 - 0.5, Math.floor(y / q));
        for (let ch = 0; ch < 3; ch++) m[(y * w + x) * 3 + ch] = (mDark + (mLight - mDark) * r.c[ch]) * r.line;
      }
      return { w, h, m, mDark, mLight };
    }

    // Small pitches use the exact Sony Megatron sub-pixel patterns (2px: MG, 3px: RGB, 4px: RGBX)
    const grille = x => {
      const i = Math.floor(x) % p;
      if (p === 2) return i === 0 ? [1, 0, 1] : [0, 1, 0];
      if (p === 3) { const c = [0, 0, 0]; c[i] = 1; return c; }
      if (p === 4) { const c = [0, 0, 0]; if (i < 3) c[i] = 1; return c; }
      return stripe((x % p) / p, 0.18);
    };
    if (type === 'aperture') {
      w = p; h = 1;
      cov = x => grille(x);
    } else if (type === 'slot') {
      const sh = Math.max(3, Math.round(p * 1.5)), gap = Math.max(1, Math.round(sh * 0.2));
      w = p * 2; h = sh;
      cov = (x, y) => {
        const triad = Math.floor(x / p) % 2; const yy = (y + (triad ? sh / 2 : 0)) % sh;
        if (yy >= sh - gap) return [0, 0, 0];
        return grille(x);
      };
    } else if (type === 'shadow') {
      const rh = Math.max(2, Math.round(p * 0.6));
      w = p * 2; h = rh * 2;
      cov = (x, y) => {
        const row = Math.floor(y / rh) % 2; const u = ((x + row * p / 2) % p) / p;
        const k = Math.min(2, Math.floor(u * 3)); const fx = (u * 3 - k) - 0.5, fy = ((y % rh) / rh) - 0.5;
        const c = [0, 0, 0]; if (fx * fx + fy * fy * 0.9 < 0.2) c[k] = 1; return c;
      };
    } else {
      return { w: 1, h: 1, m: new Float32Array([1, 1, 1]), mDark: 1, mLight: 1 };
    }

    const m = new Float32Array(w * h * 3), SS = 4;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = cov(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS); acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
      }
      for (let ch = 0; ch < 3; ch++) m[(y * w + x) * 3 + ch] = mDark + (mLight - mDark) * acc[ch] / (SS * SS);
    }
    return { w, h, m, mDark, mLight };
  }

  function maskPitchFor(s, picHeightDev) {
    if (num(s.maskPitchPx, 0) > 0) return s.maskPitchPx;
    return Math.max(2, picHeightDev / clamp(num(s.tvl, 600), 100, 2000));
  }

  /** Scanline intensity at distance d (in lines) from a beam centre — crt-lottes Gaus() summed over 3 lines. */
  function hardScanFor(s) { return -(3 + (1 - clamp(num(s.beamWidth, 0.7), 0, 1)) * 17); }
  function scanProfile(s) {
    const hs = hardScanFor(s);
    const g = d => Math.pow(2, hs * d * d);
    const peak = g(0) + 2 * g(1);
    return d => Math.min(1, (g(d) + g(d - 1) + g(d + 1)) / peak);
  }

  /** Lottes Warp() — maps output uv to source uv. */
  function warp(u, v, wx, wy) {
    let x = u * 2 - 1, y = v * 2 - 1;
    const nx = x * (1 + y * y * wx), ny = y * (1 + x * x * wy);
    return [nx * 0.5 + 0.5, ny * 0.5 + 0.5];
  }

  // ===========================================================================
  // Page renderer (SVG backdrop filters + overlay layers)
  // ===========================================================================
  class PageRenderer {
    constructor(engine) {
      this.engine = engine;
      this.uid = 'crtsim' + (++UID) + '-' + Math.random().toString(36).slice(2, 7);
      this.mounted = false;
      this.cache = {};
      this.holes = [];
      this.savedHtmlStyle = null;
      this.dataUrlOk = null;
      this.onResize = this.onResize.bind(this);
    }

    get mode() { return this.engine.renderer; } // 'backdrop' | 'compat'

    mount() {
      if (this.mounted) return;
      const root = document.documentElement;
      this.svg = svgEl('svg', { width: 0, height: 0, 'aria-hidden': 'true', 'data-crtsim': '1' });
      setStyles(this.svg, { position: 'absolute', width: '0', height: '0', overflow: 'hidden', 'pointer-events': 'none' });
      this.defs = svgEl('defs');
      this.svg.appendChild(this.defs);
      // Layer stack (bottom → top). Blend modes only work on top-level layers that no later
      // backdrop-filter reads, so the multiply mask and overlay noise sit above stage B.
      const ORDER = ['a', 'b', 'm', 'f', 'n', 'bars'];
      const mk = (stage) => {
        const e = document.createElement(LAYER_TAG);
        e.setAttribute('data-crtsim', stage);
        e.setAttribute('aria-hidden', 'true');
        setStyles(e, { all: 'initial', position: 'fixed', display: 'block', 'pointer-events': 'none', contain: 'strict', 'z-index': String(num(this.engine.opts.zIndex, 2147483642) + ORDER.indexOf(stage)), 'user-select': 'none' });
        return e;
      };
      this.layerA = mk('a');            // backdrop: colour + beam blur, child: scanlines (alpha)
      this.layerB = mk('b');            // backdrop: scan-bloom, glow, halation, gain, curvature
      this.layerM = mk('m');            // phosphor mask (multiply)
      this.layerF = mk('f');            // corners + vignette (alpha) + flicker
      this.layerN = mk('n');            // noise (overlay)
      this.bars = mk('bars');           // black bars around a framed aspect ratio
      setStyles(this.layerM, { 'mix-blend-mode': 'multiply' });
      setStyles(this.layerN, { 'mix-blend-mode': 'overlay' });
      setStyles(this.bars, { contain: 'none' });
      this.scanCanvas = this.mkCanvas(this.layerA, { 'image-rendering': 'pixelated' });
      this.maskCanvas = this.mkCanvas(this.layerM, { 'image-rendering': 'pixelated' });
      this.frameCanvas = this.mkCanvas(this.layerF, {});
      this.noiseCanvas = this.mkCanvas(this.layerN, { 'image-rendering': 'pixelated' });
      this.flickerDiv = document.createElement(LAYER_TAG);
      setStyles(this.flickerDiv, { all: 'initial', position: 'absolute', inset: '0', display: 'block', background: '#000', opacity: '0' });
      this.layerF.appendChild(this.flickerDiv);
      this.allLayers = [this.layerA, this.layerB, this.layerM, this.layerF, this.layerN, this.bars];
      this.styleEl = document.createElement('style');
      this.styleEl.setAttribute('data-crtsim', 'style');
      root.appendChild(this.svg);
      root.appendChild(this.styleEl);
      for (const l of this.allLayers) root.appendChild(l);
      global.addEventListener('resize', this.onResize, { passive: true });
      this.mo = new MutationObserver(() => this.ensureAttached());
      this.mo.observe(root, { childList: true });
      this.mounted = true;
    }

    mkCanvas(parent, extra) {
      const c = document.createElement('canvas');
      c.setAttribute('data-crtsim', 'layer');
      setStyles(c, Object.assign({ all: 'initial', position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: 'block', 'pointer-events': 'none' }, extra));
      parent.appendChild(c);
      return c;
    }

    ensureAttached() {
      if (!this.mounted) return;
      const root = document.documentElement;
      for (const n of [this.svg, this.styleEl, ...this.allLayers]) if (n.parentNode !== root) root.appendChild(n);
    }

    onResize() {
      clearTimeout(this.rt);
      this.rt = setTimeout(() => this.engine.s && this.update(this.engine.s, this.engine.colour, this.engine.lut), 120);
    }

    destroy() {
      if (!this.mounted) return;
      global.removeEventListener('resize', this.onResize);
      this.mo && this.mo.disconnect();
      for (const n of [this.svg, this.styleEl, ...this.allLayers]) n.remove();
      this.restoreHtml();
      const root = document.documentElement;
      if (this.compatApplied) { root.style.removeProperty('filter'); this.compatApplied = false; }
      this.mounted = false;
      this.cache = {};
    }

    restoreHtml() {
      if (this.savedHtmlStyle === null) return;
      const st = document.documentElement.style;
      for (const k of ['width', 'margin-left', 'margin-right', 'margin-top', 'max-width', 'min-width']) {
        const v = this.savedHtmlStyle[k];
        if (v) st.setProperty(k, v.value, v.priority); else st.removeProperty(k);
      }
      this.savedHtmlStyle = null;
    }

    frame(s) {
      const root = document.documentElement;
      const std = document.compatMode === 'CSS1Compat';
      const W = (std ? root.clientWidth : 0) || global.innerWidth, H = (std ? root.clientHeight : 0) || global.innerHeight;
      const ar = parseAspect(s.aspect);
      let fw = W, fh = H;
      if (ar) { if (W / H > ar) { fh = H; fw = Math.round(H * ar); } else { fw = W; fh = Math.round(W / ar); } }
      const fx = Math.round((W - fw) / 2), fy = Math.round((H - fh) / 2);
      return { W, H, fx, fy, fw, fh, ar, dpr: global.devicePixelRatio || 1 };
    }

    probeDataUrl() {
      if (this.dataUrlOk !== null) return Promise.resolve(this.dataUrlOk);
      if (this.probing) return this.probing;
      this.probing = new Promise(res => {
        const img = new Image();
        img.onload = () => { this.dataUrlOk = true; res(true); };
        img.onerror = () => { this.dataUrlOk = false; res(false); };
        img.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
        setTimeout(() => { if (this.dataUrlOk === null) { this.dataUrlOk = false; res(false); } }, 1500);
      });
      return this.probing;
    }

    update(s, colour, lut) {
      this.mount();
      const f = this.frame(s);
      const pitchDev = (f.fh * f.dpr) / clamp(num(s.lines, 240), 60, 2000);   // one frame line
      const pitchCss = pitchDev / f.dpr;
      // interlaced signal shown as alternating fields: beams sit two frame lines apart and
      // the whole raster shifts by one frame line every field (1 / V-freq)
      const fieldMode = !!(s.interlace && s.fieldFlicker !== false && !reducedMotion());
      const q = s.quality || 'high';
      const curved = (s.curvatureX > 0.0005 || s.curvatureY > 0.0005) && this.mode === 'backdrop';
      if (curved && this.dataUrlOk === null) this.probeDataUrl().then(() => this.engine.s && this.update(this.engine.s, this.engine.colour, this.engine.lut));

      // ---- geometry of the layers
      const box = { left: f.fx + 'px', top: f.fy + 'px', width: f.fw + 'px', height: f.fh + 'px' };
      for (const l of [this.layerA, this.layerB, this.layerM, this.layerF, this.layerN]) setStyles(l, box);
      // black bars outside the framed picture
      if (f.ar) setStyles(this.bars, Object.assign({}, box, { display: 'block', 'box-shadow': '0 0 0 100vmax #000' }));
      else setStyles(this.bars, { display: 'none' });
      this.applyReflow(s, f);

      // ---- scanlines (stage A child, alpha-black so the following backdrop stage can read it)
      const scanInfo = this.drawScanlines(s, f, fieldMode ? pitchDev * 2 : pitchDev, fieldMode ? Math.ceil(pitchDev * 2) : 0);

      // ---- mask (stage B child, multiply)
      const maskInfo = this.drawMask(s, f);

      // ---- frame: rounded corners + vignette, in warped coordinates (only warped when curvature really renders)
      const effCurved = !!(curved && this.dataUrlOk === true);
      this.drawFrame(s, f, effCurved);
      this.drawNoise(s, f);
      this.applyAnimations(s, f, fieldMode ? pitchCss : 0);

      // ---- gains: compensate scanline darkening (stage A) and mask light level (stage B)
      const boost = clamp(num(s.brightBoost, 0.8), 0, 1);
      const scanGain = Math.min(1.8, Math.pow(1 / Math.max(0.2, scanInfo.avg), boost));
      const maskGain = maskInfo ? maskInfo.mLight : 1;

      if (this.mode === 'backdrop') {
        this.buildFilters(s, f, colour, lut, { pitchCss, scanGain, maskGain, curved: effCurved, q });
        setStyles(this.layerA, { 'backdrop-filter': `url(#${this.uid}-a)`, '-webkit-backdrop-filter': `url(#${this.uid}-a)` });
        setStyles(this.layerB, { 'backdrop-filter': `url(#${this.uid}-b)`, '-webkit-backdrop-filter': `url(#${this.uid}-b)` });
      } else {
        this.buildCompatFilter(s, colour, lut, scanGain * maskGain);
        document.documentElement.style.setProperty('filter', `url(#${this.uid}-c)`, 'important');
        this.compatApplied = true;
      }
      this.applyHoles(f);
      this.lastFrame = f;
    }

    applyReflow(s, f) {
      const st = document.documentElement.style;
      if (f.ar && s.reflow) {
        if (this.savedHtmlStyle === null) {
          this.savedHtmlStyle = {};
          for (const k of ['width', 'margin-left', 'margin-right', 'margin-top', 'max-width', 'min-width']) {
            const v = st.getPropertyValue(k); this.savedHtmlStyle[k] = v ? { value: v, priority: st.getPropertyPriority(k) } : null;
          }
        }
        st.setProperty('width', f.fw + 'px', 'important');
        st.setProperty('max-width', f.fw + 'px', 'important');
        st.setProperty('min-width', '0', 'important');
        st.setProperty('margin-left', f.fx + 'px', 'important');
        st.setProperty('margin-right', '0', 'important');
        st.setProperty('margin-top', f.fy + 'px', 'important');
      } else {
        this.restoreHtml();
      }
    }

    drawScanlines(s, f, pitchDev, extra) {
      const Hd = Math.max(1, Math.round(f.fh * f.dpr));
      const strength = clamp(num(s.scanStrength, 0.65), 0, 1);
      const key = [Hd, pitchDev.toFixed(4), s.beamWidth, strength, extra].join('|');
      if (this.cache.scan && this.cache.scan.key === key) return this.cache.scan;
      const c = this.scanCanvas;
      // `extra` device rows above the frame so the raster can shift for field alternation without a gap
      c.width = 1; c.height = Hd + extra;
      setStyles(c, { top: (-extra / f.dpr) + 'px', height: ((Hd + extra) / f.dpr) + 'px' });
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(1, Hd + extra);
      const prof = scanProfile(s);
      let sum = 0;
      const SS = 6;
      for (let y = 0; y < Hd + extra; y++) {
        let a = 0;
        for (let k = 0; k < SS; k++) {
          const yy = y - extra + (k + 0.5) / SS + 1e6 * pitchDev; // keep the phase positive
          const ph = (yy / pitchDev) % 1;
          const I = prof(ph - 0.5);                  // linear-light intensity of the beam at this row
          const keep = 1 - strength * (1 - I);       // linear multiplier
          a += Math.pow(keep, 1 / 2.2);              // encode for sRGB-space compositing
        }
        const keepEnc = a / SS;
        if (y >= extra) sum += Math.pow(keepEnc, 2.2);
        img.data[y * 4 + 3] = Math.round((1 - keepEnc) * 255);
      }
      ctx.putImageData(img, 0, 0);
      return (this.cache.scan = { key, avg: sum / Hd });
    }

    drawMask(s, f) {
      const c = this.maskCanvas;
      if (!s.maskType || s.maskType === 'none' || num(s.maskStrength, 0) <= 0) {
        this.layerM.style.setProperty('display', 'none', 'important');
        this.cache.mask = null;
        return null;
      }
      this.layerM.style.setProperty('display', 'block', 'important');
      const Wd = Math.max(1, Math.round(f.fw * f.dpr)), Hd = Math.max(1, Math.round(f.fh * f.dpr));
      const pitch = maskPitchFor(s, Hd);
      const tile = makeMaskTile(s.maskType, pitch, s.maskStrength);
      const oneD = tile.h === 1;
      const key = [s.maskType, Math.round(pitch), s.maskStrength, Wd, oneD ? 1 : Hd].join('|');
      if (this.cache.mask && this.cache.mask.key === key) return this.cache.mask;
      // tile → ImageData, values = (m / mLight)^(1/2.2): the gain mLight is applied in the stage-B filter
      const t = document.createElement('canvas'); t.width = tile.w; t.height = tile.h;
      const tctx = t.getContext('2d'); const id = tctx.createImageData(tile.w, tile.h);
      for (let i = 0; i < tile.w * tile.h; i++) {
        for (let ch = 0; ch < 3; ch++) id.data[i * 4 + ch] = Math.round(255 * Math.pow(clamp(tile.m[i * 3 + ch] / tile.mLight, 0, 1), 1 / 2.2));
        id.data[i * 4 + 3] = 255;
      }
      tctx.putImageData(id, 0, 0);
      c.width = Wd; c.height = oneD ? 1 : Hd;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = ctx.createPattern(t, 'repeat');
      ctx.fillRect(0, 0, c.width, c.height);
      return (this.cache.mask = { key, mLight: tile.mLight });
    }

    drawFrame(s, f, curvedOk) {
      const wx = curvedOk ? clamp(num(s.curvatureX, 0), 0, 0.25) : 0, wy = curvedOk ? clamp(num(s.curvatureY, 0), 0, 0.25) : 0;
      const vig = clamp(num(s.vignette, 0), 0, 1), cr = clamp(num(s.cornerRadius, 0), 0, 0.25);
      const scale = 0.5;
      const w = Math.max(2, Math.round(f.fw * f.dpr * scale)), h = Math.max(2, Math.round(f.fh * f.dpr * scale));
      const key = [w, h, wx, wy, vig, cr].join('|');
      if (this.cache.frame === key) return;
      this.cache.frame = key;
      const c = this.frameCanvas;
      if (vig <= 0 && cr <= 0 && wx <= 0 && wy <= 0) { c.width = 1; c.height = 1; return; }
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const rpx = cr * Math.min(w, h);
      const hw = w / 2, hh = h / 2;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const [u, v] = warp((x + 0.5) / w, (y + 0.5) / h, wx, wy);
        let a = 1;
        // rounded rectangle in source space (signed distance in px)
        const px = Math.abs(u * w - hw) - (hw - rpx), py = Math.abs(v * h - hh) - (hh - rpx);
        const out = Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - rpx;
        a *= clamp(0.5 - out / 1.0, 0, 1);
        if (vig > 0 && a > 0) {
          const uu = clamp(u, 0, 1), vv = clamp(v, 0, 1);
          const g = 16 * uu * vv * (1 - uu) * (1 - vv);
          a *= Math.pow(clamp(g, 0, 1), vig * 0.45);
        }
        img.data[(y * w + x) * 4 + 3] = Math.round((1 - a) * 255);
      }
      ctx.putImageData(img, 0, 0);
    }

    drawNoise(s, f) {
      const n = clamp(num(s.noise, 0), 0, 0.5);
      const c = this.noiseCanvas;
      if (n <= 0) { this.layerN.style.setProperty('display', 'none', 'important'); return; }
      this.layerN.style.setProperty('display', 'block', 'important');
      c.style.setProperty('opacity', String(Math.min(1, n * 4)), 'important');
      const w = Math.round(f.fw * f.dpr / 2) + 64, h = Math.round(f.fh * f.dpr / 2) + 64;
      const key = w + 'x' + h;
      if (this.cache.noise === key) return;
      this.cache.noise = key;
      c.width = w; c.height = h;
      setStyles(c, { width: `calc(100% + ${64 * 2 / f.dpr}px)`, height: `calc(100% + ${64 * 2 / f.dpr}px)`, left: `${-32 * 2 / f.dpr}px`, top: `${-32 * 2 / f.dpr}px` });
      const ctx = c.getContext('2d'); const img = ctx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) { const v = 128 + (Math.random() - 0.5) * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
      ctx.putImageData(img, 0, 0);
    }

    applyAnimations(s, f, fieldShiftCss) {
      const still = reducedMotion();
      const id = this.uid;
      let css = '';
      if (fieldShiftCss > 0 && !still) {
        const period = (2000 / clamp(num(s.vfreq, 60), 20, 200)).toFixed(2); // two fields
        css += `@keyframes ${id}-il{0%{transform:translateY(0)}50%{transform:translateY(${fieldShiftCss.toFixed(3)}px)}}`;
        this.scanCanvas.style.setProperty('animation', `${id}-il ${period}ms steps(1,end) infinite`, 'important');
      } else this.scanCanvas.style.removeProperty('animation');
      if (num(s.noise, 0) > 0 && !still) {
        const d = 32 / f.dpr;
        css += `@keyframes ${id}-nz{0%{transform:translate(0,0)}20%{transform:translate(${d}px,${-d / 2}px)}40%{transform:translate(${-d / 3}px,${d}px)}60%{transform:translate(${d / 2}px,${d / 3}px)}80%{transform:translate(${-d}px,${-d}px)}}`;
        this.noiseCanvas.style.setProperty('animation', `${id}-nz 250ms steps(1,end) infinite`, 'important');
      } else this.noiseCanvas.style.removeProperty('animation');
      const fl = clamp(num(s.flicker, 0), 0, 0.3);
      if (fl > 0 && !still) {
        css += `@keyframes ${id}-fl{0%{opacity:0}50%{opacity:${fl}}}`;
        this.flickerDiv.style.setProperty('animation', `${id}-fl 50ms steps(1,end) infinite`, 'important');
      } else this.flickerDiv.style.removeProperty('animation');
      if (this.styleEl.textContent !== css) this.styleEl.textContent = css;
    }

    /** Colour primitives shared by stage A and compat mode. */
    colourPrims(s, colour, lut, gain) {
      const prims = [];
      const sig = colour;
      if (Math.abs(sig.slope - 1) > 1e-4 || Math.abs(sig.intercept) > 1e-4) {
        const fn = t => svgEl(t, { type: 'linear', slope: fmt(sig.slope), intercept: fmt(sig.intercept) });
        prims.push(svgEl('feComponentTransfer', {}, [fn('feFuncR'), fn('feFuncG'), fn('feFuncB')]));
      }
      const ls = clamp(num(s.lutStrength, 1), 0, 1);
      if (lut && ls > 0) {
        const fit = fitLut(lut);
        const I4 = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
        const m = fit.m.map((row, i) => row.map((v, j) => I4[i][j] + (v - I4[i][j]) * ls));
        const vals = m.map(r => [r[0], r[1], r[2], 0, r[3]].map(fmt).join(' ')).join(' ') + ' 0 0 0 1 0';
        prims.push(svgEl('feColorMatrix', { type: 'matrix', values: vals }));
        const tab = ch => fit.curves[ch].map((v, k) => fmt(k / 32 + (v - k / 32) * ls)).join(' ');
        prims.push(svgEl('feComponentTransfer', {}, [svgEl('feFuncR', { type: 'table', tableValues: tab(0) }), svgEl('feFuncG', { type: 'table', tableValues: tab(1) }), svgEl('feFuncB', { type: 'table', tableValues: tab(2) })]));
      }
      // CRT gamma: t → sRGB_OETF(t^γ), so that the following linearRGB primitive sees t^γ
      if (Math.abs(colour.gamma - 2.2) > 0.01) {
        const tv = []; for (let k = 0; k <= 32; k++) tv.push(fmt(linToSrgb(Math.pow(k / 32, colour.gamma))));
        const t = tv.join(' ');
        prims.push(svgEl('feComponentTransfer', {}, [svgEl('feFuncR', { type: 'table', tableValues: t }), svgEl('feFuncG', { type: 'table', tableValues: t }), svgEl('feFuncB', { type: 'table', tableValues: t })]));
      }
      const M = M3.scale(colour.matrix, gain);
      if (!M3.isIdentity(M)) {
        const vals = M.map(r => [r[0], r[1], r[2], 0, 0].map(fmt).join(' ')).join(' ') + ' 0 0 0 1 0';
        prims.push(svgEl('feColorMatrix', { type: 'matrix', values: vals, 'color-interpolation-filters': 'linearRGB' }));
      }
      return prims;
    }

    /** Composite/S-Video chroma bleed: blur I/Q horizontally while keeping Y (signal space). */
    chromaPrims(s, f) {
      const sig = s._sig || DATA.deriveSignal(s);
      if (!isFinite(sig.cres)) return [];
      const sc = 0.45 * f.fw / sig.cres;
      if (sc < 0.2) return [];
      const kI = 1.192, kQ = 1.046; // scale I/Q into [0,1] around 0.5
      const enc = [[0.299, 0.587, 0.114, 0], [0.596 / kI, -0.274 / kI, -0.322 / kI, 0.5], [0.211 / kQ, -0.523 / kQ, 0.312 / kQ, 0.5]];
      const dec = [[1, 0.956 * kI, 0.621 * kQ], [1, -0.272 * kI, -0.647 * kQ], [1, -1.106 * kI, 1.703 * kQ]];
      const decVals = dec.map(r => [r[0], r[1], r[2], 0, -(r[1] + r[2]) * 0.5].map(fmt).join(' ')).join(' ') + ' 0 0 0 1 0';
      const encVals = enc.map(r => [r[0], r[1], r[2], 0, r[3]].map(fmt).join(' ')).join(' ') + ' 0 0 0 1 0';
      return [
        svgEl('feColorMatrix', { type: 'matrix', values: encVals, result: 'yiq' }),
        svgEl('feColorMatrix', { in: 'yiq', type: 'matrix', values: '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0', result: 'yy' }),
        svgEl('feGaussianBlur', { in: 'yiq', stdDeviation: `${fmt(sc)} 0`, edgeMode: 'duplicate', result: 'cb' }),
        svgEl('feColorMatrix', { in: 'cb', type: 'matrix', values: '0 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0', result: 'iq' }),
        svgEl('feComposite', { in: 'yy', in2: 'iq', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'yiq2' }),
        svgEl('feColorMatrix', { in: 'yiq2', type: 'matrix', values: decVals })
      ];
    }

    buildFilters(s, f, colour, lut, o) {
      const q = o.q;
      // ---------------- Stage A: signal (chroma bleed) + colour + beam blur
      const a = this.chromaPrims(s, f).concat(this.colourPrims(s, colour, lut, o.scanGain));
      const sig = s._sig || DATA.deriveSignal(s);
      const bwBlur = isFinite(sig.hres) ? 0.45 * f.fw / sig.hres : 0;        // luma bandwidth limit
      const focus = (1 - clamp(num(s.sharpness, 0.75), 0, 1)) * o.pitchCss * 0.6;
      const bx = Math.hypot(focus, bwBlur);
      const by = clamp(num(s.beamBlurV, 0.22), 0, 1) * o.pitchCss;
      if (bx > 0.05 || by > 0.05) a.push(svgEl('feGaussianBlur', { stdDeviation: `${fmt(bx)} ${fmt(by)}`, 'color-interpolation-filters': 'linearRGB', edgeMode: 'duplicate' }));
      if (!a.length) a.push(svgEl('feOffset', { dx: 0, dy: 0 }));
      const fa = svgEl('filter', { id: `${this.uid}-a`, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' }, a);

      // ---------------- Stage B: scan-bloom, glow, halation, gain, curvature
      const b = [];
      let cur = 'SourceGraphic';
      const sb = clamp(num(s.scanBloom, 0), 0, 1);
      if (sb > 0 && q === 'high') {
        b.push(svgEl('feGaussianBlur', { in: cur, stdDeviation: `0 ${fmt(o.pitchCss * 0.45)}`, result: 'sbv' }));
        b.push(svgEl('feComposite', { in: 'sbv', in2: 'sbv', operator: 'arithmetic', k1: 1, k2: 0, k3: 0, k4: 0, result: 'sbq' }));
        b.push(svgEl('feComposite', { in: cur, in2: 'sbq', operator: 'arithmetic', k1: 0, k2: 1, k3: fmt(sb * 0.9), k4: 0, result: 'sb' }));
        cur = 'sb';
      }
      const glow = clamp(num(s.glow, 0), 0, 1);
      if (glow > 0 && q !== 'low') {
        b.push(svgEl('feGaussianBlur', { in: cur, stdDeviation: fmt(Math.max(0.5, num(s.glowRadius, 1.5) * o.pitchCss)), result: 'gl' }));
        b.push(svgEl('feComposite', { in: cur, in2: 'gl', operator: 'arithmetic', k1: 0, k2: 1, k3: fmt(glow), k4: 0, result: 'g1' }));
        cur = 'g1';
      }
      const hal = clamp(num(s.halation, 0), 0, 1);
      if (hal > 0 && q === 'high') {
        b.push(svgEl('feGaussianBlur', { in: cur, stdDeviation: fmt(Math.max(1, num(s.halationRadius, 0.03) * f.fh)), result: 'hl' }));
        b.push(svgEl('feComposite', { in: cur, in2: 'hl', operator: 'arithmetic', k1: 0, k2: 1, k3: fmt(hal), k4: 0, result: 'h1' }));
        cur = 'h1';
      }
      if (Math.abs(o.maskGain - 1) > 1e-3) {
        const fn = t => svgEl(t, { type: 'linear', slope: fmt(o.maskGain), intercept: 0 });
        b.push(svgEl('feComponentTransfer', { in: cur, result: 'mg' }, [fn('feFuncR'), fn('feFuncG'), fn('feFuncB')]));
        cur = 'mg';
      }
      if (o.curved) {
        const map = this.displacementMap(s, f);
        b.push(svgEl('feImage', { href: map.url, x: 0, y: 0, width: f.fw, height: f.fh, preserveAspectRatio: 'none', result: 'dmap' }));
        b.push(svgEl('feDisplacementMap', { in: cur, in2: 'dmap', scale: fmt(map.scale), xChannelSelector: 'R', yChannelSelector: 'G', 'color-interpolation-filters': 'sRGB', result: 'dsp' }));
        b.push(svgEl('feFlood', { 'flood-color': '#000', 'flood-opacity': 1, result: 'blk' }));
        b.push(svgEl('feMerge', {}, [svgEl('feMergeNode', { in: 'blk' }), svgEl('feMergeNode', { in: 'dsp' })]));
      }
      if (!b.length) b.push(svgEl('feOffset', { dx: 0, dy: 0 }));
      const fb = svgEl('filter', { id: `${this.uid}-b`, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'linearRGB' }, b);

      this.defs.replaceChildren(fa, fb);
    }

    buildCompatFilter(s, colour, lut, gain) {
      const prims = this.colourPrims(s, colour, lut, gain);
      if (!prims.length) prims.push(svgEl('feOffset', { dx: 0, dy: 0 }));
      this.defs.replaceChildren(svgEl('filter', { id: `${this.uid}-c`, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' }, prims));
    }

    /** Barrel displacement map (Lottes warp) encoded for feDisplacementMap. */
    displacementMap(s, f) {
      const wx = clamp(num(s.curvatureX, 0), 0, 0.25), wy = clamp(num(s.curvatureY, 0), 0, 0.25);
      const key = [f.fw, f.fh, wx, wy].join('|');
      if (this.cache.dmap && this.cache.dmap.key === key) return this.cache.dmap;
      const N = 256;
      const maxD = Math.max(wx * f.fw, wy * f.fh) * 0.5 + 2;
      const scale = maxD * 2;
      const c = document.createElement('canvas'); c.width = N; c.height = N;
      const ctx = c.getContext('2d'); const img = ctx.createImageData(N, N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const u = i / (N - 1), v = j / (N - 1);
        const [su, sv] = warp(u, v, wx, wy);
        const dx = (su - u) * f.fw, dy = (sv - v) * f.fh;
        const o = (j * N + i) * 4;
        img.data[o] = clamp(Math.round(255 * (0.5 + dx / scale)), 0, 255);
        img.data[o + 1] = clamp(Math.round(255 * (0.5 + dy / scale)), 0, 255);
        img.data[o + 2] = 0; img.data[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      return (this.cache.dmap = { key, url: c.toDataURL('image/png'), scale: scale * (255 / 256) });
    }

    setHoles(rects) {
      const key = (rects || []).map(r => [r.left, r.top, r.width, r.height].map(Math.round).join(',')).join(';');
      if (key === this.holesKey) return;
      this.holesKey = key; this.holes = rects || [];
      if (this.lastFrame) this.applyHoles(this.lastFrame);
    }

    applyHoles(f) {
      const hs = this.holes.filter(r => r.width > 2 && r.height > 2);
      const ls = [this.layerA, this.layerB, this.layerM, this.layerF, this.layerN];
      if (!hs.length) { for (const l of ls) l.style.removeProperty('clip-path'); return; }
      let d = `M0 0H${f.fw}V${f.fh}H0Z`;
      for (const r of hs) {
        const x = r.left - f.fx, y = r.top - f.fy;
        d += `M${x.toFixed(1)} ${y.toFixed(1)}H${(x + r.width).toFixed(1)}V${(y + r.height).toFixed(1)}H${x.toFixed(1)}Z`;
      }
      const v = `path(evenodd, "${d}")`;
      for (const l of ls) l.style.setProperty('clip-path', v, 'important');
    }
  }

  // ===========================================================================
  // Media renderer (WebGL2) — crt-lottes port
  // ===========================================================================
  const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FS_DOWN = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec4 uCrop; uniform vec2 uDst; uniform int uTaps;
in vec2 vUv; out vec4 o;
void main(){
  vec2 uv = mix(uCrop.xy, uCrop.zw, vUv);
  vec2 st = (uCrop.zw - uCrop.xy) / uDst;
  vec3 acc = vec3(0.0); float n = float(uTaps);
  for (int j = 0; j < 4; j++) { if (j >= uTaps) break;
    for (int i = 0; i < 4; i++) { if (i >= uTaps) break;
      vec2 off = (vec2(float(i), float(j)) + 0.5) / n - 0.5;
      acc += texture(uSrc, uv + off * st).rgb; } }
  o = vec4(acc / (n * n), 1.0);
}`;

  // Analogue signal path (YIQ luma / chroma bandwidth) followed by the CRT colour pipeline.
  const FS_SIGNAL = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D uSig; uniform vec2 uSize; uniform float uSy; uniform float uSc; uniform float uSp;
uniform vec2 uAdj; uniform sampler3D uLut; uniform float uLutMix; uniform float uLutN;
uniform float uGamma; uniform mat3 uMat; uniform float uEnc;
in vec2 vUv; out vec4 o;
const mat3 RGB2YIQ = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
const mat3 YIQ2RGB = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
void main(){
  vec3 c;
  if (uSy <= 0.0 && uSc <= 0.0) c = texture(uSig, vUv).rgb;
  else {
    float ay = 0.0, wy = 0.0, wq = 0.0; vec2 aq = vec2(0.0);
    for (int k = -12; k <= 12; k++) {
      float x = float(k) * uSp;
      vec3 yiq = RGB2YIQ * texture(uSig, vUv + vec2(x / uSize.x, 0.0)).rgb;
      float w1 = uSy > 0.0 ? exp(-0.5 * x * x / (uSy * uSy)) : (k == 0 ? 1.0 : 0.0);
      float w2 = uSc > 0.0 ? exp(-0.5 * x * x / (uSc * uSc)) : (k == 0 ? 1.0 : 0.0);
      ay += yiq.x * w1; wy += w1; aq += yiq.yz * w2; wq += w2;
    }
    c = YIQ2RGB * vec3(ay / wy, aq / wq);
  }
  c = clamp(c * uAdj.x + uAdj.y, 0.0, 1.0);
  if (uLutMix > 0.0) { vec3 lc = c * ((uLutN - 1.0) / uLutN) + 0.5 / uLutN; c = mix(c, texture(uLut, lc).rgb, uLutMix); }
  vec3 lin = max(uMat * pow(c, vec3(uGamma)), 0.0);
  o = vec4(uEnc > 0.5 ? sqrt(lin) : lin, 1.0);
}`;

  const FS_BLUR = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uDir; uniform float uSigma; uniform float uEnc;
in vec2 vUv; out vec4 o;
vec3 rd(vec2 p){ vec3 c = texture(uTex, p).rgb; return uEnc > 0.5 ? c * c : c; }
void main(){
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int k = -8; k <= 8; k++) { float x = float(k); float w = exp(-0.5 * x * x / (uSigma * uSigma)); acc += rd(vUv + uDir * x) * w; ws += w; }
  vec3 r = acc / ws; o = vec4(uEnc > 0.5 ? sqrt(r) : r, 1.0);
}`;

  // Port of crt-lottes.slang (Timothy Lottes, public domain) + extensions
  const FS_CRT = `#version 300 es
precision highp float;
uniform sampler2D uVirt; uniform sampler2D uHal; uniform sampler2D uMask;
uniform vec2 uVirtSize; uniform vec2 uMaskSize; uniform vec4 uPic; uniform vec2 uCanvas;
uniform float uHardScan, uHardPix, uHardBloomScan, uHardBloomPix, uShape;
uniform vec2 uWarp;
uniform float uBloom, uHalAmt, uScanStr, uScanBloom, uBoost, uMaskOn, uVig, uCorner, uNoise, uFlicker, uTime, uEnc;
uniform float uIL, uField;   // interlaced field rendering: lines of the current field only
out vec4 o;

vec3 ToSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c)); }
vec3 rd(sampler2D t, vec2 p){ vec3 c = texture(t, p).rgb; return uEnc > 0.5 ? c * c : c; }

// Position in emulated pixels / scanlines. For an interlaced field, line k of field f is frame row 2k+f.
vec2 ToLine(vec2 pos){ vec2 p = pos * uVirtSize; if (uIL > 0.5) p.y = (p.y - uField - 0.5) * 0.5 + 0.5; return p; }
// Nearest emulated sample given floating point position and texel offset.
vec3 Fetch(vec2 pos, vec2 off){
  vec2 p = floor(ToLine(pos) + off) + vec2(0.5);
  if (uIL > 0.5) p.y = 2.0 * (p.y - 0.5) + uField + 0.5;
  return uBoost * rd(uVirt, p / uVirtSize);
}
// Distance in emulated pixels to nearest texel.
vec2 Dist(vec2 pos){ vec2 p = ToLine(pos); return -((p - floor(p)) - vec2(0.5)); }
// 1D Gaussian.
float Gaus(float pos, float scale){ return exp2(scale * pow(abs(pos), uShape)); }
vec3 Gaus3(float pos, vec3 scale){ return exp2(scale * pow(abs(pos), uShape)); }

vec3 Horz3(vec2 pos, float off){
  vec3 b = Fetch(pos, vec2(-1.0, off)); vec3 c = Fetch(pos, vec2(0.0, off)); vec3 d = Fetch(pos, vec2(1.0, off));
  float dst = Dist(pos).x; float s = uHardPix;
  float wb = Gaus(dst - 1.0, s), wc = Gaus(dst, s), wd = Gaus(dst + 1.0, s);
  return (b * wb + c * wc + d * wd) / (wb + wc + wd);
}
vec3 Horz5(vec2 pos, float off){
  vec3 a = Fetch(pos, vec2(-2.0, off)); vec3 b = Fetch(pos, vec2(-1.0, off)); vec3 c = Fetch(pos, vec2(0.0, off));
  vec3 d = Fetch(pos, vec2(1.0, off)); vec3 e = Fetch(pos, vec2(2.0, off));
  float dst = Dist(pos).x; float s = uHardPix;
  float wa = Gaus(dst - 2.0, s), wb = Gaus(dst - 1.0, s), wc = Gaus(dst, s), wd = Gaus(dst + 1.0, s), we = Gaus(dst + 2.0, s);
  return (a * wa + b * wb + c * wc + d * wd + e * we) / (wa + wb + wc + wd + we);
}
vec3 Horz7(vec2 pos, float off){
  vec3 a = Fetch(pos, vec2(-3.0, off)); vec3 b = Fetch(pos, vec2(-2.0, off)); vec3 c = Fetch(pos, vec2(-1.0, off));
  vec3 d = Fetch(pos, vec2(0.0, off)); vec3 e = Fetch(pos, vec2(1.0, off)); vec3 f = Fetch(pos, vec2(2.0, off)); vec3 g = Fetch(pos, vec2(3.0, off));
  float dst = Dist(pos).x; float s = uHardBloomPix;
  float wa = Gaus(dst - 3.0, s), wb = Gaus(dst - 2.0, s), wc = Gaus(dst - 1.0, s), wd = Gaus(dst, s), we = Gaus(dst + 1.0, s), wf = Gaus(dst + 2.0, s), wg = Gaus(dst + 3.0, s);
  return (a * wa + b * wb + c * wc + d * wd + e * we + f * wf + g * wg) / (wa + wb + wc + wd + we + wf + wg);
}
float BloomScan(vec2 pos, float off){ return Gaus(Dist(pos).y + off, uHardBloomScan); }

// Allow nearest three lines to effect pixel. Beam width grows with brightness (per channel).
vec3 Tri(vec2 pos){
  vec3 a = Horz3(pos, -1.0); vec3 b = Horz5(pos, 0.0); vec3 c = Horz3(pos, 1.0);
  float dy = Dist(pos).y;
  vec3 sa = uHardScan * (1.0 - uScanBloom * 0.6 * sqrt(clamp(a, 0.0, 1.0)));
  vec3 sb = uHardScan * (1.0 - uScanBloom * 0.6 * sqrt(clamp(b, 0.0, 1.0)));
  vec3 sc = uHardScan * (1.0 - uScanBloom * 0.6 * sqrt(clamp(c, 0.0, 1.0)));
  vec3 wa = Gaus3(dy - 1.0, sa), wb = Gaus3(dy, sb), wc = Gaus3(dy + 1.0, sc);
  vec3 scan = a * wa + b * wb + c * wc;
  vec3 flt = (a * wa + b * wb + c * wc) / max(wa + wb + wc, vec3(1e-4));
  return mix(flt, scan, uScanStr);
}
vec3 Bloom(vec2 pos){
  vec3 a = Horz5(pos, -2.0); vec3 b = Horz7(pos, -1.0); vec3 c = Horz7(pos, 0.0); vec3 d = Horz7(pos, 1.0); vec3 e = Horz5(pos, 2.0);
  return a * BloomScan(pos, -2.0) + b * BloomScan(pos, -1.0) + c * BloomScan(pos, 0.0) + d * BloomScan(pos, 1.0) + e * BloomScan(pos, 2.0);
}
// Distortion of scanlines.
vec2 Warp(vec2 pos){ pos = pos * 2.0 - 1.0; pos *= vec2(1.0 + (pos.y * pos.y) * uWarp.x, 1.0 + (pos.x * pos.x) * uWarp.y); return pos * 0.5 + 0.5; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = (fc - uPic.xy) / uPic.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  uv.y = 1.0 - uv.y;
  vec2 pos = Warp(uv);
  vec3 col = Tri(pos);
  if (uBloom > 0.0) col += Bloom(pos) * uBloom;
  if (uMaskOn > 0.5) col *= texture(uMask, fc / uMaskSize).rgb * 2.0;
  if (uHalAmt > 0.0) col += rd(uHal, pos) * uHalAmt;
  // rounded corners & vignette in warped space
  vec2 px = (pos - 0.5) * uPic.zw; vec2 hb = 0.5 * uPic.zw; float r = uCorner * min(uPic.z, uPic.w);
  vec2 q = abs(px) - (hb - r);
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  float a = clamp(0.5 - sd, 0.0, 1.0);
  vec2 pc = clamp(pos, 0.0, 1.0);
  if (uVig > 0.0) a *= pow(clamp(16.0 * pc.x * pc.y * (1.0 - pc.x) * (1.0 - pc.y), 0.0, 1.0), uVig * 0.45);
  col *= a * (1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * 377.0)));
  vec3 outc = ToSrgb(clamp(col, 0.0, 1.0));
  outc += (hash(fc) - 0.5) * (1.0 / 255.0 + uNoise * 0.35);
  o = vec4(outc, 1.0);
}`;

  function compile(gl, type, src) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(sh); gl.deleteShader(sh); throw new Error('Shader compile failed: ' + log); }
    return sh;
  }
  function program(gl, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link failed: ' + gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p, u: new Proxy(u, { get: (t, k) => (k in t ? t[k] : null) }) };
  }

  class MediaItem {
    constructor(mgr, el) {
      this.mgr = mgr; this.el = el; this.failed = false; this.dirty = true;
      this.isVideo = el.tagName === 'VIDEO';
      const c = this.canvas = document.createElement('canvas');
      c.setAttribute('data-crtsim', 'media');
      setStyles(c, { all: 'initial', position: 'absolute', display: 'block', 'pointer-events': 'none', 'z-index': 'auto', margin: '0', padding: '0', border: '0' });
      const gl = this.gl = c.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) { this.failed = 'no-webgl2'; return; }
      this.halfFloat = !!gl.getExtension('EXT_color_buffer_float');
      try {
        this.pDown = program(gl, FS_DOWN); this.pSignal = program(gl, FS_SIGNAL); this.pBlur = program(gl, FS_BLUR); this.pCrt = program(gl, FS_CRT);
      } catch (e) { console.warn('[CRT Sim]', e); this.failed = 'shader'; return; }
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.srcTex = this.tex2D(gl.LINEAR, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      this.lutTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 2, 2, 2, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255, 0, 255, 255, 0, 0, 0, 255, 255, 0, 255, 0, 255, 255, 255, 255, 255]));
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
      this.maskTex = this.tex2D(gl.NEAREST, gl.REPEAT);
      this.fbos = {};
      c.addEventListener('webglcontextlost', e => { e.preventDefault(); this.failed = 'context-lost'; this.mgr.schedule(); });
      if (this.isVideo && el.requestVideoFrameCallback) {
        const tick = () => { this.dirty = true; if (!this.destroyed) this.vfc = el.requestVideoFrameCallback(tick); };
        this.vfc = el.requestVideoFrameCallback(tick);
      }
      this.place();
    }

    tex2D(filter, wrap) {
      const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      return t;
    }

    fbo(name, w, h, filter) {
      const gl = this.gl; let f = this.fbos[name];
      if (f && f.w === w && f.h === h) return f;
      if (f) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); }
      const tex = this.tex2D(filter, gl.CLAMP_TO_EDGE);
      if (this.halfFloat) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return (this.fbos[name] = { fb, tex, w, h });
    }

    place() {
      const el = this.el, c = this.canvas;
      if (c.parentNode) return;
      const parent = el.parentNode;
      if (parent && parent.nodeType === 1 && parent !== document.documentElement) parent.insertBefore(c, el.nextSibling);
      else document.body.appendChild(c);
    }

    /** Element box in viewport coords + displayed picture rect (handles object-fit for video). */
    geometry() {
      const r = this.el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    }

    sourceSize() {
      const el = this.el;
      return this.isVideo ? [el.videoWidth, el.videoHeight] : [el.width, el.height];
    }

    eligible() {
      const el = this.el;
      if (!el.isConnected) return false;
      if (this.isVideo) { if (el.readyState < 2 || !el.videoWidth || el.mediaKeys) return false; }
      else if (el.width < 64 || el.height < 48) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 160 || r.height < 100) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
      return true;
    }

    sync() { // position the overlay exactly over the element (works for any containing block)
      const c = this.canvas, g = this.geometry();
      this.place();
      const dpr = global.devicePixelRatio || 1;
      const bw = Math.max(1, Math.round(g.width * dpr)), bh = Math.max(1, Math.round(g.height * dpr));
      if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; this.dirty = true; }
      setStyles(c, { width: g.width + 'px', height: g.height + 'px', display: 'block' });
      if (this.offX === undefined) { this.offX = 0; this.offY = 0; setStyles(c, { left: '0px', top: '0px' }); }
      const cr = c.getBoundingClientRect();
      const dx = g.left - cr.left, dy = g.top - cr.top;
      if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
        this.offX += dx; this.offY += dy;
        setStyles(c, { left: this.offX + 'px', top: this.offY + 'px' });
      }
      // stay just above the source element in its stacking context
      const z = getComputedStyle(this.el).zIndex;
      c.style.setProperty('z-index', z === 'auto' ? 'auto' : String(z), 'important');
      return g;
    }

    hide() { if (this.canvas.parentNode) this.canvas.style.setProperty('display', 'none', 'important'); }

    render(s, colour, lut, time) {
      if (this.failed) return;
      const gl = this.gl, el = this.el, c = this.canvas;
      const [sw, sh] = this.sourceSize();
      if (!sw || !sh) return;
      // ---- upload source pixels
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); }
      catch (e) { this.failed = 'tainted'; console.info('[CRT Sim] 跳过跨域/受保护的媒体元素', el, e && e.name); this.hide(); return; }

      // ---- source crop: optional data-crtsim-crop="x0,y0,x1,y1" (normalised) plus overscan
      let cx = [0, 0, 1, 1];
      const ca = el.getAttribute('data-crtsim-crop');
      if (ca) { const v = ca.split(',').map(Number); if (v.length === 4 && v.every(isFinite) && v[2] > v[0] && v[3] > v[1]) cx = v.map(t => clamp(t, 0, 1)); }
      const csw = sw * (cx[2] - cx[0]), csh = sh * (cx[3] - cx[1]);

      // ---- picture geometry
      const W = c.width, H = c.height;
      let ar = parseAspect(s.mediaAspect);
      if (!ar) ar = s.mediaAspect === 'stretch' ? W / H : (this.isVideo ? csw / csh : (el.clientWidth / Math.max(1, el.clientHeight)) || csw / csh);
      let pw = W, ph = H;
      if (W / H > ar) pw = Math.round(H * ar); else ph = Math.round(W / ar);
      const px = Math.round((W - pw) / 2), py = Math.round((H - ph) / 2);

      // ---- virtual (emulated) resolution
      let vh = clamp(Math.round(num(s.lines, 240)), 60, 1200);
      const native = s.mediaAutoLines && csh <= 600;
      if (native) vh = Math.round(csh);
      let vw = native ? Math.round(csw) : Math.round(vh * ar);
      vw = clamp(vw, 32, 2048);
      const ov = clamp(num(s.mediaOverscan, 0), 0, 0.15);
      const cw = cx[2] - cx[0], chh = cx[3] - cx[1];
      const crop = [cx[0] + cw * ov, cx[1] + chh * ov, cx[2] - cw * ov, cx[3] - chh * ov];
      const taps = clamp(Math.ceil(Math.max(csh * (1 - 2 * ov) / vh, csw * (1 - 2 * ov) / vw)), 1, 4);
      const enc = this.halfFloat ? 0 : 1;

      // ---- pass 1: box-downsample the source to the emulated resolution (signal space)
      const fs = this.fbo('sig', vw, vh, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fs.fb); gl.viewport(0, 0, vw, vh);
      const Dn = this.pDown; gl.useProgram(Dn.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.srcTex); gl.uniform1i(Dn.u.uSrc, 0);
      gl.uniform4f(Dn.u.uCrop, crop[0], crop[1], crop[2], crop[3]);   // row 0 = top line (the CRT pass flips back)
      gl.uniform2f(Dn.u.uDst, vw, vh); gl.uniform1i(Dn.u.uTaps, taps);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---- pass 2: analogue bandwidth (luma / chroma) + colour pipeline → linear light
      const sig = s._sig || DATA.deriveSignal(s);
      let sy = isFinite(sig.hres) ? 0.45 * vw / sig.hres : 0, sc = isFinite(sig.cres) ? 0.45 * vw / sig.cres : 0;
      if (sy < 0.2) sy = 0; if (sc < 0.2) sc = 0;
      const fv = this.fbo('virt', vw, vh, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fv.fb); gl.viewport(0, 0, vw, vh);
      const P = this.pSignal; gl.useProgram(P.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fs.tex); gl.uniform1i(P.u.uSig, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex); gl.uniform1i(P.u.uLut, 1);
      if (this.lutRef !== lut) this.uploadLut(lut);
      gl.uniform2f(P.u.uSize, vw, vh);
      gl.uniform1f(P.u.uSy, sy); gl.uniform1f(P.u.uSc, sc); gl.uniform1f(P.u.uSp, Math.max(1, Math.max(sy, sc) / 4));
      gl.uniform2f(P.u.uAdj, colour.slope, colour.intercept);
      gl.uniform1f(P.u.uLutMix, lut ? clamp(num(s.lutStrength, 1), 0, 1) : 0); gl.uniform1f(P.u.uLutN, lut ? lut.size : 2);
      gl.uniform1f(P.u.uGamma, colour.gamma);
      const M = colour.matrix; gl.uniformMatrix3fv(P.u.uMat, false, [M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]]);
      gl.uniform1f(P.u.uEnc, enc);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---- pass 2/3: halation blur (separable, at virtual resolution)
      const hal = clamp(num(s.halation, 0), 0, 1) * (s.quality === 'low' ? 0 : 1);
      let halTex = fv.tex;
      if (hal > 0) {
        const sigma = Math.max(1, num(s.halationRadius, 0.03) * vh * 1.5);
        const sp = Math.max(1, sigma / 3), sg = sigma / sp;
        const fh1 = this.fbo('h1', vw, vh, gl.LINEAR), fh2 = this.fbo('h2', vw, vh, gl.LINEAR);
        const B = this.pBlur; gl.useProgram(B.p); gl.uniform1f(B.u.uSigma, sg); gl.uniform1f(B.u.uEnc, enc); gl.uniform1i(B.u.uTex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fh1.fb); gl.bindTexture(gl.TEXTURE_2D, fv.tex); gl.uniform2f(B.u.uDir, sp / vw, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fh2.fb); gl.bindTexture(gl.TEXTURE_2D, fh1.tex); gl.uniform2f(B.u.uDir, 0, sp / vh); gl.drawArrays(gl.TRIANGLES, 0, 3);
        halTex = fh2.tex;
      }

      // ---- mask tile
      const maskOn = s.maskType && s.maskType !== 'none' && num(s.maskStrength, 0) > 0;
      if (maskOn) {
        const pitch = maskPitchFor(s, ph);
        const key = [s.maskType, Math.round(pitch), s.maskStrength].join('|');
        if (this.maskKey !== key) {
          const t = makeMaskTile(s.maskType, pitch, s.maskStrength);
          const d = new Uint8Array(t.w * t.h * 4);
          for (let i = 0; i < t.w * t.h; i++) { for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = Math.round(clamp(t.m[i * 3 + ch] / 2, 0, 1) * 255); d[i * 4 + 3] = 255; }
          gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
          this.maskKey = key; this.maskSize = [t.w, t.h];
        }
      }

      // ---- pass 4: CRT
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      const C = this.pCrt; gl.useProgram(C.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fv.tex); gl.uniform1i(C.u.uVirt, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, halTex); gl.uniform1i(C.u.uHal, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.maskTex); gl.uniform1i(C.u.uMask, 2);
      gl.uniform2f(C.u.uVirtSize, vw, vh);
      gl.uniform2f(C.u.uMaskSize, (this.maskSize || [1, 1])[0], (this.maskSize || [1, 1])[1]);
      gl.uniform4f(C.u.uPic, px, H - py - ph, pw, ph);
      gl.uniform2f(C.u.uCanvas, W, H);
      const sharp = clamp(num(s.sharpness, 0.75), 0, 1);
      gl.uniform1f(C.u.uHardScan, hardScanFor(s));
      gl.uniform1f(C.u.uHardPix, -(0.6 + sharp * 5.4));          // Lottes default -3 ≈ sharpness 0.44 .. sharp = -6
      gl.uniform1f(C.u.uHardBloomScan, -2.0);
      gl.uniform1f(C.u.uHardBloomPix, -1.5);
      gl.uniform1f(C.u.uShape, 2.0);
      gl.uniform2f(C.u.uWarp, clamp(num(s.curvatureX, 0), 0, 0.25), clamp(num(s.curvatureY, 0), 0, 0.25));
      gl.uniform1f(C.u.uBloom, s.quality === 'low' ? 0 : clamp(num(s.glow, 0), 0, 1) * 0.8);
      gl.uniform1f(C.u.uHalAmt, hal);
      gl.uniform1f(C.u.uScanStr, clamp(num(s.scanStrength, 0.65), 0, 1));
      gl.uniform1f(C.u.uScanBloom, clamp(num(s.scanBloom, 0), 0, 1));
      const boost = 1 + 0.45 * clamp(num(s.brightBoost, 0.8), 0, 1) * clamp(num(s.scanStrength, 0.65), 0, 1);
      gl.uniform1f(C.u.uBoost, boost);
      gl.uniform1f(C.u.uMaskOn, maskOn ? 1 : 0);
      gl.uniform1f(C.u.uVig, clamp(num(s.vignette, 0), 0, 1));
      gl.uniform1f(C.u.uCorner, clamp(num(s.cornerRadius, 0), 0, 0.25));
      gl.uniform1f(C.u.uNoise, clamp(num(s.noise, 0), 0, 0.5));
      gl.uniform1f(C.u.uFlicker, reducedMotion() ? 0 : clamp(num(s.flicker, 0), 0, 0.3));
      gl.uniform1f(C.u.uTime, (time % 100000) / 1000);
      gl.uniform1f(C.u.uEnc, enc);
      const il = !!(s.interlace && s.fieldFlicker !== false && !reducedMotion() && vh >= 4);
      gl.uniform1f(C.u.uIL, il ? 1 : 0);
      gl.uniform1f(C.u.uField, il ? Math.floor(time / 1000 * clamp(num(s.vfreq, 60), 20, 200)) % 2 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.dirty = false;
    }

    uploadLut(lut) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (lut) gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lut.data);
      this.lutRef = lut;
    }

    destroy() {
      this.destroyed = true;
      if (this.vfc && this.el.cancelVideoFrameCallback) this.el.cancelVideoFrameCallback(this.vfc);
      const ext = this.gl && this.gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
      this.canvas.remove();
    }
  }

  class MediaManager {
    constructor(engine) {
      this.engine = engine; this.items = new Map(); this.active = false; this.raf = 0; this.lastScan = 0;
      this.loop = this.loop.bind(this);
    }
    update(s) {
      this.active = true; this.s = s;
      this.lastScan = -Infinity;
      for (const it of this.items.values()) it.dirty = true;
      this.schedule();
    }
    schedule() { if (!this.raf && this.active) this.raf = requestAnimationFrame(this.loop); }
    scan(s) {
      const want = [];
      if (s.mediaVideo) want.push(...document.querySelectorAll('video'));
      if (s.mediaCanvas) want.push(...[...document.querySelectorAll('canvas')].filter(c => !c.hasAttribute('data-crtsim')));
      const set = new Set(want);
      for (const [el, it] of this.items) if (!set.has(el) || !el.isConnected) { it.destroy(); this.items.delete(el); }
      for (const el of want) if (!this.items.has(el) && this.items.size < 6) {
        const probe = { el, isVideo: el.tagName === 'VIDEO' };
        if (!MediaItem.prototype.eligible.call(probe)) continue;
        const it = new MediaItem(this, el);
        this.items.set(el, it);
      }
    }
    loop(t) {
      this.raf = 0;
      if (!this.active) return;
      const s = this.s, eng = this.engine;
      if (t - this.lastScan > 1500) { this.lastScan = t; this.scan(s); }
      const holes = [];
      for (const it of this.items.values()) {
        if (it.failed) { it.hide(); continue; }
        if (!it.eligible()) { it.hide(); continue; }
        const g = it.sync();
        const visible = g.top < global.innerHeight && g.top + g.height > 0 && g.left < global.innerWidth && g.left + g.width > 0;
        if (!visible) continue;
        holes.push(g);
        const animated = (s.noise > 0 || s.flicker > 0 || (s.interlace && s.fieldFlicker !== false));
        if (it.dirty || !it.isVideo || animated || (it.isVideo && !it.el.requestVideoFrameCallback && !it.el.paused)) it.render(s, eng.colour, eng.lut, t);
      }
      if (eng.page && eng.page.mounted) eng.page.setHoles(holes);
      this.raf = requestAnimationFrame(this.loop);
    }
    destroy() {
      this.active = false;
      if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0;
      for (const it of this.items.values()) it.destroy();
      this.items.clear();
      if (this.engine.page && this.engine.page.mounted) this.engine.page.setHoles([]);
    }
  }

  // ===========================================================================
  // Engine
  // ===========================================================================
  function detectRenderer() {
    const ua = navigator.userAgent || '';
    const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
    const chromium = brands.some(b => /Chromium|Google Chrome|Microsoft Edge|Opera|Brave/i.test(b.brand)) || (/Chrome\/\d+/.test(ua) && !/Firefox/.test(ua));
    const ok = global.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'url(#a)') || CSS.supports('-webkit-backdrop-filter', 'url(#a)'));
    return chromium && ok ? 'backdrop' : 'compat';
  }

  class Engine {
    /**
     * @param {object} opts
     *   lutLoader(id) → Promise<{size, data}>   load built-in / custom LUTs
     *   topFrame: boolean                        page mode only runs in the top frame
     *   renderer: 'auto' | 'backdrop' | 'compat'
     *   zIndex: base z-index of the overlay layers (default 2147483642; lower it to keep your own UI above the effect)
     */
    constructor(opts) {
      this.opts = Object.assign({ topFrame: global.top === global, renderer: 'auto', lutLoader: null }, opts || {});
      this.renderer = this.opts.renderer === 'auto' ? detectRenderer() : this.opts.renderer;
      this.page = new PageRenderer(this);
      this.media = new MediaManager(this);
      this.luts = new Map();
      this.lut = null; this.s = null; this.colour = null;
      this.seq = 0;
    }

    async loadLut(id) {
      if (!id || id === 'none') return null;
      if (this.luts.has(id)) return this.luts.get(id);
      let lut = null;
      try {
        if (this.opts.lutLoader) lut = await this.opts.lutLoader(id);
      } catch (e) { console.warn('[CRT Sim] LUT 加载失败', id, e); }
      if (lut && !(lut.data instanceof Uint8Array)) lut = { size: lut.size, data: new Uint8Array(lut.data) };
      this.luts.set(id, lut);
      return lut;
    }

    /** Apply (or re-apply) a fully resolved settings object. */
    async update(settings) {
      const seq = ++this.seq;
      const s = DATA.applySignal(Object.assign({}, DATA.DEFAULTS, settings || {}));
      const lut = await this.loadLut(s.lut);
      if (seq !== this.seq) return; // a newer update superseded this one
      this.s = s; this.lut = lut; this.colour = buildColour(s);
      const pageOn = this.opts.topFrame && (s.mode === 'page' || s.mode === 'both');
      const mediaOn = s.mode === 'media' || s.mode === 'both';
      if (pageOn) this.page.update(s, this.colour, lut); else this.page.destroy();
      if (mediaOn) this.media.update(s); else this.media.destroy();
    }

    destroy() { this.seq++; this.page.destroy(); this.media.destroy(); this.s = null; }
  }

  // ---------------------------------------------------------------------------
  // Convenience API for using the engine directly on your own site
  // ---------------------------------------------------------------------------
  let shared = null;
  function enable(stateOrSettings, opts) {
    opts = opts || {};
    if (!shared) {
      const base = opts.lutBase || '';
      shared = new Engine(Object.assign({
        lutLoader: async id => {
          const meta = DATA.LUTS[id]; if (!meta) return null;
          const r = await fetch(base + meta.file); return decodeBinLut(await r.arrayBuffer());
        }
      }, opts));
    }
    const st = stateOrSettings || {};
    const settings = (st.preset !== undefined || st.overrides) ? DATA.resolveSettings(st) : DATA.applySignal(Object.assign({}, DATA.DEFAULTS, st));
    shared.update(settings);
    return shared;
  }
  function disable() { if (shared) { shared.destroy(); } }

  global.CRTSim = {
    VERSION, Engine, enable, disable, data: DATA,
    buildColour, makeMaskTile, fitLut, parseCube, parseLutImage, resampleLut, lutSample,
    decodeBinLut, encodeBinLut, u8ToB64, b64ToU8, detectRenderer
  };
})(typeof window !== 'undefined' ? window : globalThis);
