#!/usr/bin/env node
// Generates src/theme-bento.css — the "Bento" light theme — from the compiled app CSS.
//
// Pages are written with the original SHM colour classes (bg-white, text-[#0B1B3A], bg-[#246BDE],
// border-[#E2E8F0], bg-slate-50 …). Instead of editing hundreds of classes by hand, this script reads
// the built stylesheet, finds every rule that sets a colour, and emits an override with the SAME
// selector and media/supports wrapper, prefixed by a zero-specificity scope:
//     :where(body:has(.shm-shell)) <selector> { <Bento colour> }
// so hover/focus/group/placeholder/responsive variants keep working exactly as before.
// Shapes, shadows, the sidebar and form styling live in src/theme-bento-base.css (hand-written).
//
// Usage (after adding new colour classes):  npm run build && npm run theme:generate && npm run build
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src', 'theme-bento.css');
const SCOPE = ':where(body:has(.shm-shell))';

// ---------------------------------------------------------------- palette
// Bento: warm off-white canvas, white tiles, near-black ink, vivid blue accent
const S = {
  canvas: '#F5F5F7', tile: '#FFFFFF', fill: '#F5F5F7', fill2: '#EDEDF0', fill3: '#E3E3E8', hover: '#E8E8ED',
  line: '#E8E8ED', line2: '#D2D2D7',
  ink: '#1D1D1F', ink2: '#3A3A3C', muted: '#6E6E73', faint: '#86868B',
  dark: '#1D1D1F',
  accent: '#0071E3', accentHover: '#0062C4', accentText: '#0066CC', accentTint: '#E8F2FD', accentTint2: '#D6E8FC', accentLine: '#B9D7F8',
};

// ---------------------------------------------------------------- colour math (sRGB <-> OKLCH)
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
}
function rgbToOklch({ r, g, b }) {
  const [R, G, B] = [toLin(r), toLin(g), toLin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, Bb), H: ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360 };
}
function oklchToRgb({ L, C, H }) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}
function oklchToHex(c) {
  let { L, C, H } = c;
  for (let i = 0; i < 40; i++) { // reduce chroma until in sRGB gamut
    const { r, g, b } = oklchToRgb({ L, C, H });
    if ([r, g, b].every((v) => v >= -1e-4 && v <= 1 + 1e-4)) break;
    C *= 0.92;
  }
  const { r, g, b } = oklchToRgb({ L, C, H });
  return '#' + [r, g, b].map((v) => Math.round(clamp(fromLin(clamp(v))) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const ok = (L, C, H) => oklchToHex({ L, C, H });

// Tailwind palette (oklch) from the installed theme
const PALETTE = {};
for (const m of fs.readFileSync(path.join(ROOT, 'node_modules/tailwindcss/theme.css'), 'utf8')
  .matchAll(/--color-([a-z]+-\d+|white|black):\s*([^;]+);/g)) {
  const v = m[2].trim();
  const o = v.match(/oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)/);
  const family = m[1].split('-')[0];
  if (o) PALETTE[m[1]] = { L: +o[1] / 100, C: +o[2], H: +o[3], a: 1, family };
  else if (v.startsWith('#')) { const rgb = hexToRgb(v); PALETTE[m[1]] = { ...rgbToOklch(rgb), a: rgb.a, family: m[1] === 'white' || m[1] === 'black' ? 'neutral' : family, white: m[1] === 'white' }; }
}

// ---------------------------------------------------------------- role mapping
// SHM brand blues (#246BDE, #1560D0, #1A56B7, blue-600 …) become the Bento accent
const isBrandBlue = (c) => c.H > 245 && c.H < 275 && c.C > 0.1 && c.L > 0.35 && c.L < 0.7;
// Clearly-blue light tints (#EEF4FD, #DCE7FA, #9CC0F5 …), not the faintly blue-grey neutrals (#E2E8F0, #F8FAFC)
const isBlueTint = (c, minC = 0.02) => c.H > 235 && c.H < 280 && c.L >= 0.75 && (c.C > minC || (c.C > 0.012 && c.L >= 0.95));
const NEUTRAL_FAMILIES = new Set(['slate', 'gray', 'zinc', 'neutral', 'stone']);
// Palette colours: decided by family. Hex literals: greyish when chroma is low, or very dark navy "ink".
const neutral = (c) => (c.family ? NEUTRAL_FAMILIES.has(c.family) : c.C < 0.045 || (c.L < 0.35 && c.C < 0.1));

function mapBg(c, ctx = {}) {
  if (isBrandBlue(c)) return c.L < 0.5 || ctx.hover ? S.accentHover : S.accent;
  if (isBlueTint(c) && !c.white && (!c.family || c.family === 'blue' || c.family === 'sky' || c.family === 'indigo')) {
    if (c.L >= 0.94) return ctx.hover ? S.accentTint2 : S.accentTint;
    if (c.L >= 0.85) return S.accentTint2;
    return S.accentLine;
  }
  if (neutral(c)) {
    if (c.white) return null;                               // white tiles stay white
    if (c.L >= 0.95) return ctx.hover ? S.fill2 : S.fill;  // slate-50, #F8FAFC: soft grey wells
    if (c.L >= 0.9) return ctx.hover ? S.fill3 : S.fill2;
    if (c.L >= 0.8) return S.fill3;
    if (c.L < 0.32 && c.L >= 0.18) return S.dark;           // navy/slate-900 buttons & tooltips -> graphite
    return null;
  }
  return null;                                              // green/amber/rose tints & solids already suit a light theme
}
function mapText(c) {
  if (isBrandBlue(c)) return c.L < 0.5 ? S.accentHover : S.accentText;
  if (neutral(c)) {
    if (c.white) return null;
    if (c.L < 0.32) return S.ink;
    if (c.L < 0.5) return S.ink2;
    if (c.L < 0.66) return S.muted;
    if (c.L < 0.8) return S.faint;
    return null;
  }
  return null;
}
function mapBorder(c) {
  if (isBrandBlue(c)) return S.accent;
  if (isBlueTint(c, 0.025) && (!c.family || c.family === 'blue' || c.family === 'sky')) return S.accentLine;
  if (neutral(c)) {
    if (c.white) return null;
    if (c.L >= 0.85) return S.line;
    if (c.L >= 0.65) return S.line2;
    return null;
  }
  return null;
}
const ROLE_OF = {
  'background-color': mapBg, '--tw-gradient-from': mapBg, '--tw-gradient-via': mapBg, '--tw-gradient-to': mapBg,
  color: mapText, fill: mapText, stroke: mapText, 'caret-color': mapText, 'text-decoration-color': mapText,
  'border-color': mapBorder, 'border-top-color': mapBorder, 'border-right-color': mapBorder, 'border-bottom-color': mapBorder,
  'border-left-color': mapBorder, 'border-inline-color': mapBorder, 'border-block-color': mapBorder,
  'outline-color': mapBorder, '--tw-ring-color': mapBorder, 'accent-color': mapText,
};

// Resolve a declaration value to { colour, rebuild(newHex) } or null
function resolve(value) {
  let m = value.match(/^var\(--color-([a-z]+-\d+|white|black)\)$/);
  if (m && PALETTE[m[1]]) return { c: PALETTE[m[1]], name: m[1], build: (hex) => hex };
  m = value.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    const rgb = hexToRgb(value);
    if (rgb.a < 1) return null;               // translucent literals (white/10 …): keep
    const c = rgbToOklch(rgb);
    if (/^#f{3}(f{3})?$/i.test(value)) c.white = true;
    return { c, name: value, build: (hex) => hex };
  }
  m = value.match(/^color-mix\(in oklab,\s*var\(--color-([a-z]+-\d+|white|black)\)\s*([\d.]+%),\s*transparent\)$/);
  // Faint white/black washes (white/10 on the dark sidebar …) already work on dark: keep them.
  if (m && (m[1] === 'white' || m[1] === 'black') && parseFloat(m[2]) < 60) return null;
  if (m && PALETTE[m[1]]) return { c: PALETTE[m[1]], name: m[1], build: (hex) => `color-mix(in oklab,${hex} ${m[2]},transparent)` };
  return null;
}

// ---------------------------------------------------------------- tiny CSS walker
function parse(css) {
  const out = []; let i = 0;
  function block(stack) {
    while (i < css.length) {
      const close = css.indexOf('}', i), open = css.indexOf('{', i);
      if (close !== -1 && (open === -1 || close < open)) { i = close + 1; return; }
      if (open === -1) { i = css.length; return; }
      const semi = css.indexOf(';', i); // statement at-rules (@layer a,b; @import …;) have no block
      if (css[i] === '@' && semi !== -1 && semi < open) { i = semi + 1; continue; }
      const prelude = css.slice(i, open).trim(); i = open + 1;
      if (prelude.startsWith('@')) {
        if (/^@(media|supports|layer|container)/.test(prelude)) block([...stack, prelude]);
        else skip();                            // @keyframes, @font-face, @property …
      } else {
        const end = css.indexOf('}', i);
        out.push({ stack, sel: prelude, body: css.slice(i, end) });
        i = end + 1;
      }
    }
  }
  function skip() { let d = 1; while (i < css.length && d) { if (css[i] === '{') d++; else if (css[i] === '}') d--; i++; } }
  block([]);
  return out;
}
function splitDecls(body) {
  const ds = []; let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { ds.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) ds.push(cur);
  return ds.map((d) => { const k = d.indexOf(':'); return [d.slice(0, k).trim(), d.slice(k + 1).trim()]; });
}
function splitSelectors(sel) { // split on top-level commas
  const parts = []; let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(' || ch === '[') depth++; if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

// ---------------------------------------------------------------- generate
const distDir = path.join(ROOT, 'dist', 'assets');
const cssFiles = fs.readdirSync(distDir).filter((f) => f.endsWith('.css')).map((f) => path.join(distDir, f));
if (!cssFiles.length) { console.error('No built CSS found — run `npm run build` first.'); process.exit(1); }

const emitted = new Map(); // key: wrappers + selector -> decl string
let mapped = 0;
for (const file of cssFiles) {
  for (const rule of parse(fs.readFileSync(file, 'utf8'))) {
    if (rule.sel.includes(SCOPE) || rule.sel.includes('body:has(.shm-shell)')) continue; // our own output
    // only utility classes (escaped Tailwind classes) — not base/preflight or hand-written component CSS
    if (!/^[.:]/.test(rule.sel) || !rule.stack.some((s) => s.startsWith('@layer utilities'))) continue;
    const decls = [];
    for (const [prop, value] of splitDecls(rule.body)) {
      const fn = ROLE_OF[prop]; if (!fn) continue;
      const r = resolve(value); if (!r) continue;
      if (r.name === 'white' && prop !== 'background-color' && !prop.startsWith('--tw-gradient')) continue; // white text/borders stay
      if (r.name === 'black') continue;
      const hex = fn(r.c, { hover: /:hover|:active/.test(rule.sel) }); if (!hex) continue;
      decls.push(`${prop}:${r.build(hex)}`);
    }
    if (!decls.length) continue;
    const sels = splitSelectors(rule.sel).map((s) => `${SCOPE} ${s}`).join(',');
    const wrappers = rule.stack.filter((s) => !s.startsWith('@layer'));
    const key = wrappers.join('|') + '§' + sels;
    emitted.set(key, decls.join(';'));
    mapped++;
  }
}

let css = `/* AUTO-GENERATED by scripts/gen-theme.mjs — do not edit by hand.
   Bento light theme: overrides for ${emitted.size} colour utilities used in the app. */
@layer utilities {
`;
for (const [key, decls] of emitted) {
  const [wrap, sels] = key.split('§');
  const wrappers = wrap ? wrap.split('|') : [];
  css += wrappers.map((w) => `${w}{`).join('') + `${sels}{${decls}}` + '}'.repeat(wrappers.length) + '\n';
}
css += '}\n';
fs.writeFileSync(OUT, css);
console.log(`theme-bento.css: ${emitted.size} overrides (${mapped} rules scanned with colours)`);
