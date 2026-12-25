// Pictures of our logo for tracks without a cover, from the same geometry as the app draws:
//   assets/art/logo.png    the mask alone, for small covers (lists, mini-player)
//   assets/art/cover.png   the whole black square, for the lock screen and the Dynamic Island
// Run from mobile/: node --experimental-strip-types scripts/make-art.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { logoSvg } from './make-icons.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const shot = async (svg, size, path) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path, omitBackground: true });
  await page.close();
};
mkdirSync('assets/art', { recursive: true });
await shot(logoSvg(384, { unitsPerDot: 14, bg: 'none', face: 0.62 }), 384, 'assets/art/logo.png');
await shot(logoSvg(800, { unitsPerDot: 10, bgDots: '#45443f', face: 0.6 }), 800, 'assets/art/cover.png');
await browser.close();
