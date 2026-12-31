// Renders the bess music «bm» logo (src/lib/bmLogo.ts) to every app icon and splash image. Run from mobile/:
//   NODE_PATH=$(npm root -g) node --experimental-strip-types scripts/make-icons.mjs
// Needs Playwright's Chromium (preinstalled in the cloud sandbox). The old mask icons: make-mask-icons.mjs.
import { createRequire } from 'node:module';
import { BM_BOX, BM_CORAL, BM_INK, BM_WHITE, bmMarkup } from '../src/lib/bmLogo.ts';

const require = createRequire(import.meta.url);

/** A square tile of `size` px with the monogram `share` of its width wide, centred. */
function tile(size, { bg = 'none', rx = 0, b = BM_WHITE, m = BM_CORAL, share = 0.6 } = {}) {
  const w = size * share;
  const s = w / BM_BOX.w;
  const h = BM_BOX.h * s;
  const x = (size - w) / 2 - BM_BOX.x * s;
  const y = (size - h) / 2 - BM_BOX.y * s;
  const back = bg === 'none' ? '' : `<rect width="${size}" height="${size}" rx="${rx}" fill="${bg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${back}<g transform="translate(${x} ${y}) scale(${s})">${bmMarkup(b, m)}</g></svg>`;
}

/** The app icon as the user drew it: viewBox 100, mark at translate(15.28 22) scale(0.56). */
function appIcon(size, rx = 0) {
  const k = size / 100;
  const back = `<rect width="${size}" height="${size}" rx="${rx * k}" fill="${BM_INK}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${back}<g transform="scale(${k}) translate(15.28 22) scale(0.56)">${bmMarkup(BM_WHITE)}</g></svg>`;
}

const jobs = [
  // iOS: a full square, no rounding (the system rounds it).
  ['assets/icon.png', 1024, appIcon(1024)],
  // Native launch screens: the mark alone at half the width, as SplashOverlay starts.
  ['assets/splash-icon.png', 1024, tile(1024, { b: BM_WHITE, share: 0.5 })],
  ['assets/splash-icon-light.png', 1024, tile(1024, { b: BM_INK, share: 0.5 })],
  // Android adaptive icon: the mark inside the 66/108 safe circle, on the icon's ink.
  ['assets/android-icon-foreground.png', 512, tile(512, { b: BM_WHITE, share: 0.44 })],
  ['assets/android-icon-background.png', 512, `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${BM_INK}"/></svg>`],
  // Themed (monochrome) icon: one colour, the system tints it.
  ['assets/android-icon-monochrome.png', 432, tile(432, { b: '#FFFFFF', m: '#FFFFFF', share: 0.5 })],
  ['assets/favicon.png', 48, appIcon(48, 22)],
  // The logo at the top of the sign-in e-mails (72 pt, 2x).
  ['../supabase/templates/logo.png', 144, appIcon(144, 22)],
];

const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, svg] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
console.log('bess music icons written:', jobs.length);
