// Pictures for tracks without a cover, from the same logo geometry and colours as the app draws:
//   assets/art/logo.png        the mask alone, for small covers (lists, mini-player)
//   assets/art/<colour>.png    the whole square, for the lock screen and the Dynamic Island
// Run from mobile/: node --experimental-strip-types scripts/make-art.mjs [--sheet out.png]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { ART_COLORS } from '../src/lib/artColor.ts';
import { logoSvg } from './make-icons.mjs';

const require = createRequire(import.meta.url);
const art = (size, c) => logoSvg(size, { unitsPerDot: 10, bg: c.base, bgDots: c.dot, face: 0.6 });

const { chromium } = require('playwright');
const browser = await chromium.launch();
const shot = async (html, w, h, path) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
  await page.screenshot({ path, omitBackground: true });
  await page.close();
};
if (process.argv[2] === '--sheet') {
  const names = ['Бордовый', 'Тёмно-зелёный', 'Тёмно-синий', 'Кофейный', 'Фиолетовый', 'Петроль', 'Сливовый', 'Оливковый'];
  const tiles = ART_COLORS.map((c, i) => `<div style="font:600 24px Inter,Arial;color:#EDEBE6;text-align:center"><div style="border-radius:44px;overflow:hidden;width:400px;height:400px;margin-bottom:16px">${art(400, c).replaceAll('"b"', `"b${i}"`).replaceAll('#b)', `#b${i})`)}</div>${names[i]}</div>`);
  await shot(`<div style="background:#0A0A0A;padding:48px;display:grid;grid-template-columns:repeat(4,400px);gap:40px">${tiles.join('')}</div>`, 1816, 1040, process.argv[3] ?? 'art.png');
} else {
  mkdirSync('assets/art', { recursive: true });
  await shot(logoSvg(384, { unitsPerDot: 14, bg: 'none', face: 0.62 }), 384, 384, 'assets/art/logo.png');
  for (const c of ART_COLORS) await shot(art(800, c), 800, 800, `assets/art/${c.id}.png`);
}
await browser.close();
