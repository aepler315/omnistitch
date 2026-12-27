/** Draws the app icon, splash and favicon into assets/. Run: npm run icons */
import path from 'node:path';
import sharp from 'sharp';

const out = path.join(import.meta.dirname, '..', '..', 'assets');
const S = 1024;

// The mark: three slices of a page sewn side by side into a square.
function mark(size, { mono = false } = {}) {
  const x0 = (S - size) / 2;
  const w = size / 3;
  const r = size * 0.13;
  const cols = mono ? ['#fff', '#fff', '#fff'] : ['#FFFFFF', '#D6E4FF', '#FFFFFF'];
  const stitches = [1, 2].flatMap((c) =>
    [0.17, 0.39, 0.61, 0.83].map((y) => {
      const len = size * 0.17;
      const h = size * 0.05;
      return `<rect x="${x0 + c * w - len / 2}" y="${x0 + y * size - h / 2}" width="${len}" height="${h}" rx="${h / 2}" fill="${mono ? '#000' : '#1D4ED8'}"/>`;
    }),
  );
  const body = `<g clip-path="url(#sq)">${cols.map((c, i) => `<rect x="${x0 + i * w - 0.5}" y="${x0}" width="${w + 1}" height="${size}" fill="${c}"/>`).join('')}</g>${stitches.join('')}`;
  const defs = `<clipPath id="sq"><rect x="${x0}" y="${x0}" width="${size}" height="${size}" rx="${r}"/></clipPath>`;
  // Themed Android icons use only the alpha channel, so the stitches are cut out.
  return mono
    ? `<defs>${defs}<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${S}" height="${S}">${body}</mask></defs><rect width="${S}" height="${S}" fill="#fff" mask="url(#m)"/>`
    : `<defs>${defs}</defs>${body}`;
}

const background = `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4F86FF"/><stop offset="1" stop-color="#1D4ED8"/></linearGradient></defs><rect width="${S}" height="${S}" fill="url(#bg)"/>`;
const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${body}</svg>`);
const write = (name, body, size) => sharp(svg(body)).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(out, name));

const rounded = `<defs><clipPath id="app"><rect width="${S}" height="${S}" rx="230"/></clipPath></defs><g clip-path="url(#app)">${background}</g>`;
await sharp(svg(background + mark(560))).flatten({ background: '#1D4ED8' }).png({ compressionLevel: 9 }).toFile(path.join(out, 'icon.png'));
await write('android-icon-background.png', background, 512);
await write('android-icon-foreground.png', mark(440), 1024);
await write('android-icon-monochrome.png', mark(440, { mono: true }), 432);
await write('splash-icon.png', rounded + mark(560), 1024);
await write('favicon.png', rounded + mark(640), 48);
