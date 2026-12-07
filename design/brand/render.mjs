// Renders the logo SVGs and the app icons from marks.mjs.
// Run from the repository root: node design/brand/render.mjs
// Needs Playwright with Chromium (only to turn SVG into PNG).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colors, markSvg, themes } from './marks.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const out = (p, data) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), data);
};

// Vector files for print, the web and partners.
const svgs = {
  'design/brand/wasly-mark.svg': markSvg({ wheel: colors.ink, hub: colors.olive, speed: colors.olive }),
  'design/brand/wasly-mark-white.svg': markSvg({ wheel: colors.volt, hub: colors.white, speed: colors.volt }),
  'design/brand/wasly-icon.svg': markSvg({ size: 1024, scale: 0.78, ...themes.seller }),
  'design/brand/wasly-driver-icon.svg': markSvg({ size: 1024, scale: 0.78, ...themes.driver }),
  'apps/admin/src/app/icon.svg': markSvg({ size: 64, scale: 0.86, ...themes.seller }),
  'apps/track/src/app/icon.svg': markSvg({ size: 64, scale: 0.86, ...themes.seller }),
};
for (const [p, svg] of Object.entries(svgs)) out(p, svg);

const browser = await chromium.launch();
const page = await browser.newPage();
async function png(path, svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg style="display:block;width:${size}px;height:${size}px" `)}</body></html>`);
  out(path, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
}

for (const app of ['seller', 'driver']) {
  const t = themes[app];
  const dir = `apps/${app}/assets/images`;
  const { background, ...paint } = t;
  await png(`${dir}/icon.png`, markSvg({ size: 1024, scale: 0.78, ...t }), 1024);
  // Android adaptive icons: the launcher crops to the middle ~66%, so keep the mark small.
  await png(`${dir}/android-icon-foreground.png`, markSvg({ size: 512, scale: 0.5, ...paint }), 512);
  await png(`${dir}/android-icon-background.png`, markSvg({ size: 512, scale: 0, background, ...paint }).replace(/<g .*<\/g>/, ''), 512);
  await png(`${dir}/android-icon-monochrome.png`, markSvg({ size: 432, scale: 0.5, wheel: '#000', hub: '#000', speed: '#000' }), 432);
  await png(`${dir}/splash-icon.png`, markSvg({ size: 400, scale: 1, ...paint }), 400);
  await png(`${dir}/favicon.png`, markSvg({ size: 48, scale: 0.9, ...t }), 48);
}
await browser.close();
console.log('Rendered logo files and app icons.');
