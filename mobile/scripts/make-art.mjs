// Pictures of the bess music «bm» for tracks without a cover (same geometry as the app, lib/bmLogo.ts):
//   assets/art/logo.png    the mark alone on transparent, for small covers (lists, mini-player)
//   assets/art/cover.png   the whole black square, for the lock screen and the Dynamic Island
// Run from mobile/: NODE_PATH=$(npm root -g) node --experimental-strip-types scripts/make-art.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { BM_BOX, BM_WHITE, bmMarkup } from '../src/lib/bmLogo.ts';

const tile = (size, bg) => {
  const w = size * 0.46; // as DotMask draws it
  const s = w / BM_BOX.w;
  const x = (size - w) / 2 - BM_BOX.x * s + w * 0.03;
  const y = (size - BM_BOX.h * s) / 2 - BM_BOX.y * s;
  const back = bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${back}<g transform="translate(${x} ${y}) scale(${s})">${bmMarkup(BM_WHITE)}</g></svg>`;
};

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const shot = async (svg, size, path) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path, omitBackground: true });
  await page.close();
};
mkdirSync('assets/art', { recursive: true });
await shot(tile(384), 384, 'assets/art/logo.png');
await shot(tile(800, '#0A0A0A'), 800, 'assets/art/cover.png');
await browser.close();
