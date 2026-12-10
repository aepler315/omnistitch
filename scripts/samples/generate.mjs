// Usage: node scripts/samples/generate.mjs <outDir>
// Renders sample pages with system Chrome and writes <name>.png plus
// <name>.lines.json (ground-truth text line boxes in image pixels).
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { pages, widePages } from './pages.mjs';

const out = process.argv[2] ?? 'test/fixtures/screens';
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--font-render-hinting=none'] });

async function shoot(name, html, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  const lines = await page.evaluate((dpr) => {
    // Every rendered line fragment of every text node, merged per visual line.
    const rects = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.textContent.trim() || n.parentElement.closest('script,style')) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) rects.push({ x: r.left, y: r.top + scrollY, w: r.width, h: r.height, text: '' });
    }
    return rects.map((r) => ({ box: { x: Math.round(r.x * dpr), y: Math.round(r.y * dpr), width: Math.round(r.w * dpr), height: Math.round(r.h * dpr) } }));
  }, viewport.deviceScaleFactor);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  fs.writeFileSync(path.join(out, `${name}.lines.json`), JSON.stringify(lines));
  await page.close();
  console.log(name, lines.length, 'text fragments');
}

for (const [name, html] of Object.entries(pages)) await shoot(name, html(), { width: 390, height: 844, deviceScaleFactor: 3 });
await shoot('article-2x', pages.article(), { width: 390, height: 844, deviceScaleFactor: 2 });
for (const [name, html] of Object.entries(widePages)) await shoot(name, html(), { width: 1400, height: 520, deviceScaleFactor: 1 });
await browser.close();
