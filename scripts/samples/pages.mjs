// Synthetic but realistic pages rendered by headless Chrome into tall
// screenshots. Each page stresses a different part of cut detection.
const lorem = (n, seed = 1) => {
  const words = 'the quick brown fox jumps over lazy dogs while models read long screenshots carefully and every line of text must stay whole so nothing gets cut in half during slicing packing stitching resizing compression providers limits tokens images pixels'.split(' ');
  let s = seed, out = [];
  for (let i = 0; i < n; i++) { s = (s * 9301 + 49297) % 233280; out.push(words[s % words.length]); }
  const t = out.join(' ');
  return t[0].toUpperCase() + t.slice(1) + '.';
};
// A "photo": procedural canvas so pages need no network.
const photo = (h, hue) => `<canvas class="photo" data-hue="${hue}" style="width:100%;height:${h}px;display:block;border-radius:12px"></canvas>`;
const photoScript = `<script>
for (const c of document.querySelectorAll('canvas.photo')) {
  const r = c.getBoundingClientRect(); c.width = r.width * devicePixelRatio; c.height = r.height * devicePixelRatio;
  const g = c.getContext('2d'); const hue = +c.dataset.hue;
  const grd = g.createLinearGradient(0, 0, c.width, c.height);
  grd.addColorStop(0, 'hsl(' + hue + ',60%,55%)'); grd.addColorStop(1, 'hsl(' + (hue + 60) + ',50%,25%)');
  g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
  let s = hue + 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) { g.fillStyle = 'hsla(' + (hue + rnd() * 90) + ',70%,' + (30 + rnd() * 50) + '%,0.35)'; g.beginPath(); g.arc(rnd() * c.width, rnd() * c.height, 4 + rnd() * c.width / 10, 0, 7); g.fill(); }
}
</script>`;
const base = (body, css = '') => `<!doctype html><html><head><meta name=viewport content="width=device-width"><style>
*{box-sizing:border-box} body{margin:0;font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.45;color:#1d1d1f;background:#fff}
${css}</style></head><body>${body}${photoScript}</body></html>`;

export const pages = {
  // 1. Chat transcript: alternating coloured bubbles, timestamps, avatars.
  chat: () => base(
    Array.from({ length: 34 }, (_, i) => {
      const me = i % 3 === 1;
      const n = 6 + ((i * 7) % 30);
      return `${i % 6 === 0 ? `<div class="ts">Today ${9 + (i / 6 | 0)}:${(i * 7 % 60).toString().padStart(2, '0')}</div>` : ''}
      <div class="row ${me ? 'me' : ''}"><div class="av"></div><div class="bubble">${lorem(n, i + 3)}${i % 9 === 4 ? photo(160, i * 20) : ''}</div></div>`;
    }).join(''),
    `body{background:#f2f2f7;padding:12px 10px} .ts{text-align:center;color:#8e8e93;font-size:12px;margin:14px 0 6px}
    .row{display:flex;gap:8px;margin:6px 0;align-items:flex-end} .row.me{flex-direction:row-reverse}
    .av{width:28px;height:28px;border-radius:50%;background:#c7c7cc;flex:none}
    .bubble{max-width:75%;padding:8px 12px;border-radius:18px;background:#fff} .me .bubble{background:#0a84ff;color:#fff}`),

  // 2. Article: headings, paragraphs, figures, code block, quote.
  article: () => base(`<header class="bar">Example News</header><article>
    <h1>${lorem(8, 2)}</h1><p class="by">By A. Writer · 6 min read</p>${photo(220, 200)}
    ${Array.from({ length: 12 }, (_, i) => `${i % 4 === 2 ? `<h2>${lorem(5, i + 40)}</h2>` : ''}<p>${lorem(40 + (i * 13) % 50, i + 10)}</p>
    ${i === 5 ? `<pre>const tiles = slice(image, { maxAspect: 2 });\nfor (const t of tiles) {\n  await upload(t);\n}</pre>` : ''}
    ${i === 7 ? `<blockquote>${lorem(24, 77)}</blockquote>` : ''}${i === 9 ? photo(180, 30) + '<p class="cap">' + lorem(10, 5) + '</p>' : ''}`).join('')}
    </article>`,
    `.bar{position:relative;background:#111;color:#fff;font-weight:700;padding:14px 16px} article{padding:0 18px 30px}
    h1{font-size:28px;line-height:1.15;margin:18px 0 6px} h2{font-size:21px;margin:22px 0 4px} .by{color:#6e6e73;font-size:13px}
    pre{background:#f5f5f7;border:1px solid #d2d2d7;border-radius:8px;padding:10px;font-size:13px;line-height:1.35;white-space:pre-wrap}
    blockquote{border-left:4px solid #0a84ff;margin:12px 0;padding:2px 0 2px 12px;color:#3a3a3c;font-style:italic} .cap{font-size:12px;color:#6e6e73;margin-top:4px}`),

  // 3. Settings: grouped cards with borders running down long sections.
  settings: () => base(Array.from({ length: 7 }, (_, g) => `<div class="hdr">${lorem(2, g + 90).toUpperCase()}</div><div class="card">
    ${Array.from({ length: 4 + (g % 4) }, (_, i) => `<div class="item"><span class="ic" style="background:hsl(${(g * 50 + i * 20) % 360},70%,55%)"></span><div><div>${lorem(3, g * 10 + i)}</div><div class="sub">${lorem(9, g * 7 + i)}</div></div><span class="chev">›</span></div>`).join('')}
    </div>`).join(''),
    `body{background:#f2f2f7;padding:8px 16px 30px} .hdr{color:#6e6e73;font-size:12px;margin:22px 4px 6px}
    .card{background:#fff;border:1.5px solid #c6c6c8;border-radius:12px;overflow:hidden}
    .item{display:flex;align-items:center;gap:12px;padding:10px 12px;border-bottom:1px solid #e5e5ea} .item:last-child{border-bottom:0}
    .ic{width:28px;height:28px;border-radius:7px;flex:none} .sub{font-size:13px;color:#8e8e93} .chev{margin-left:auto;color:#c7c7cc;font-size:22px}`),

  // 4. Dense text: tight leading, dark mode, small font.
  dense: () => base(`<div class="wrap">${Array.from({ length: 18 }, (_, i) => `<p>${lorem(70 + (i * 17) % 40, i + 200)}</p>`).join('')}</div>`,
    `body{background:#1c1c1e;color:#e5e5ea;font-size:14px;line-height:1.12} .wrap{padding:10px 14px} p{margin:0 0 6px}`),

  // 5. Text over pictures: no blank rows inside hero/cards; pixel analysis alone can't protect this text.
  overlay: () => base(Array.from({ length: 6 }, (_, i) => `<section class="hero" style="background:linear-gradient(${90 + i * 30}deg,hsl(${i * 55},70%,45%),hsl(${i * 55 + 80},70%,30%))">
    <h2>${lorem(6, i + 300)}</h2>${Array.from({ length: 5 }, (_, k) => `<p>${lorem(26, i * 10 + k)}</p>`).join('')}</section>`).join(''),
    `body{background:#000} .hero{color:#fff;padding:18px 16px} .hero p{margin:0;line-height:1.3} h2{margin:0 0 8px;font-size:22px}`),
};

// A wide landscape page (desktop dashboard), for horizontal slicing.
export const widePages = {
  timeline: () => base(`<div class="tl">${Array.from({ length: 14 }, (_, i) => `<div class="col"><h3>Week ${i + 1}</h3>${Array.from({ length: 4 }, (_, k) => `<p>${lorem(10, i * 5 + k)}</p>`).join('')}</div>`).join('')}</div>`,
    `body{background:#fafafa} .tl{display:flex;gap:28px;padding:16px;width:max-content} .col{width:220px} h3{margin:0 0 6px} p{font-size:13px;margin:0 0 6px}`),
};
