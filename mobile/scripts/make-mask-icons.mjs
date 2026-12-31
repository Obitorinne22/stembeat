// Renders the Hella Sound dot-mask logo to the app icons (and a variants sheet with --sheet) from the
// same geometry the app draws (src/lib/maskDots.ts). Run from mobile/:
//   node --experimental-strip-types scripts/make-icons.mjs [--sheet out.png]
// Needs Playwright's Chromium (preinstalled in the cloud sandbox).
import { createRequire } from 'node:module';
import { buildMaskDots, eqFill, LOGO_COLS, LOGO_ROWS, logoDots, MASK_PLATE, maskPlate } from '../src/lib/maskDots.ts';

const require = createRequire(import.meta.url);
const INK = '#0A0A0A';
const PAPER = '#EDEBE6';
const RED = '#E3262B';

/** The hand-drawn LED logo in a square tile; `face` = grid width as a share of the tile. */
export function gridSvg(size, v) {
  const face = v.face ?? 0.7;
  const pitch = (size * face) / LOGO_COLS;
  const x0 = (size - pitch * LOGO_COLS) / 2;
  const y0 = (size - pitch * LOGO_ROWS) / 2;
  const m = logoDots(pitch, x0, y0);
  const c = (d, fill) => `<circle cx="${d.x.toFixed(2)}" cy="${d.y.toFixed(2)}" r="${d.r.toFixed(2)}" fill="${fill}"/>`;
  const lv = v.levels ?? [2, 4, 3, 4, 2];
  const out = [];
  if (v.bg !== 'none') out.push(`<rect width="${size}" height="${size}" fill="${v.bg ?? INK}"/>`);
  m.paper.forEach((d) => out.push(c(d, v.fg ?? PAPER)));
  m.tabs.forEach((d) => out.push(c(d, v.tab ?? '#6d6b66')));
  m.red.forEach((d) => out.push(c(d, v.accent ?? RED)));
  m.eq.forEach((col, i) => col.forEach((d, k) => { if (k < lv[i] || v.hole !== 'none') out.push(c(d, k < lv[i] ? (v.accent ?? RED) : v.hole ?? '#262626')); }));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${out.join('')}</svg>`;
}

/** One square tile with the mask; `face` is the mask's face width as a share of the tile. */
export function logoSvg(size, v) {
  const face = v.face ?? 0.62;
  const s = (size * face) / 300;
  const faceH = 420 * s;
  const top = (size - faceH) / 2 + (v.cable ? size * 0.04 : 0);
  const pitch = v.unitsPerDot * s;
  const m = buildMaskDots({ width: size, height: size, scale: s, cx: size / 2, top, pitch, flat: v.flat, cable: v.cable });
  const bg = v.bg ?? INK;
  const fg = v.fg ?? PAPER;
  const c = (d, fill) => `<circle cx="${d.x.toFixed(2)}" cy="${d.y.toFixed(2)}" r="${d.r.toFixed(2)}" fill="${fill}"/>`;
  // Mouth (user, 2026-12-05): the face's own small lattice dots, paper like the rest of the mask when
  // silent (an icon is silent). `levels` (0..1 per band) lights them red bottom-first, as in the app.
  const lv = eqFill(m.eq, v.levels ?? [0, 0, 0, 0, 0]);
  const out = [];
  if (bg !== 'none') out.push(`<rect width="${size}" height="${size}" fill="${bg}"/>`);
  if (v.bgDots) {
    out.push(`<defs><pattern id="b" width="${m.p}" height="${m.p}" patternUnits="userSpaceOnUse"><circle cx="${m.p / 2}" cy="${m.p / 2}" r="${m.p * 0.17}" fill="${v.bgDots}"/></pattern></defs><rect width="${size}" height="${size}" fill="url(#b)"/>`);
  }
  if (v.plate) out.push(`<path d="${MASK_PLATE}" transform="${maskPlate(s, size / 2, top)}" fill="${v.plate}"/>`);
  m.dots.forEach((d) => out.push(c(d, fg)));
  m.jack.forEach((d) => out.push(c(d, fg)));
  m.jackTip.forEach((d) => out.push(c(d, v.accent ?? RED)));
  m.wave.forEach((d) => out.push(c(d, v.accent ?? RED)));
  m.eq.forEach((col, i) => col.forEach((d, k) => out.push(c(d, k < lv[i] ? (v.accent ?? RED) : fg))));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${out.join('')}</svg>`;
}

export const VARIANTS = {
  A: { name: 'Табло, чёрный', grid: true },
  B: { name: 'Табло, красный', grid: true, bg: RED, accent: INK, hole: '#b51d21', tab: '#8f1619' },
  C: { name: 'Полутон', unitsPerDot: 10, bgDots: '#2a2927' },
};
const draw = (size, v) => (v.grid ? gridSvg(size, v) : logoSvg(size, v));

async function render(pages, files) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  for (const [svg, size, file] of pages.map((p, i) => [...p, files[i]])) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await page.screenshot({ path: file, omitBackground: true });
    await page.close();
  }
  await browser.close();
}

const args = process.argv.slice(2);
const direct = import.meta.url.endsWith(process.argv[1]?.split('/').pop() ?? '-');
if (!direct) {
  // Imported for logoSvg (make-art.mjs): draw nothing.
} else if (args[0] === '--sheet') {
  // Variants side by side at 1024 (scaled), 180 and 60 points: how they read as a home-screen icon.
  const tiles = Object.entries(VARIANTS).map(([key, v]) => {
    const big = draw(300, v);
    const mid = draw(120, v);
    const small = draw(60, v);
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:14px;font:600 22px Oswald,Arial;color:#EDEBE6">
      <div style="border-radius:66px;overflow:hidden;width:300px;height:300px">${big}</div>
      <div style="display:flex;gap:18px;align-items:center"><div style="border-radius:27px;overflow:hidden;width:120px;height:120px">${mid}</div><div style="border-radius:14px;overflow:hidden;width:60px;height:60px">${small}</div></div>
      <div>${key} · ${v.name}</div></div>`;
  });
  const html = `<div style="display:flex;gap:40px;padding:40px;background:#161616">${tiles.join('')}</div>`;
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 600 }, deviceScaleFactor: 2 });
  await page.setContent(`<html><body style="margin:0;background:#161616">${html}</body></html>`);
  await page.screenshot({ path: args[1] ?? 'logo-variants.png', fullPage: true });
  await browser.close();
} else {
  const v = VARIANTS[process.env.LOGO ?? 'C'];
  const iconBg = v.bg ?? INK;
  await render(
    [
      [draw(1024, { ...v, face: 0.66 }), 1024],
      // The launch screens show the mask alone, as SplashOverlay does right after them.
      [draw(1024, { ...v, bg: 'none', bgDots: undefined, face: 0.42 }), 1024],
      // For the light theme: the same dots on a black face.
      [draw(1024, { ...v, bg: 'none', bgDots: undefined, plate: INK, face: 0.42 }), 1024],
      [draw(512, { ...v, bg: 'none', face: 0.46 }), 512],
      [`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${iconBg}"/></svg>`, 512],
      [draw(432, { ...v, bg: 'none', fg: '#fff', accent: '#fff', tab: '#fff', hole: 'none', face: 0.5 }), 432],
      [draw(48, { ...v, face: 0.8 }), 48],
    ],
    [
      'assets/icon.png',
      'assets/splash-icon.png',
      'assets/splash-icon-light.png',
      'assets/android-icon-foreground.png',
      'assets/android-icon-background.png',
      'assets/android-icon-monochrome.png',
      'assets/favicon.png',
    ],
  );
  console.log('icons written for variant', v.name);
}
