// Renders icon.html headlessly and writes the app icons:
//   tools/icon/icon-1024.png   1024×1024 opaque RGB PNG (App Store / Xcode AppIcon)
//   public/apple-touch-icon.png 180×180,  public/favicon.png 64×64 (resized with sips)
// Needs the dev server: npx vite --port 5413 --strictPort.  node tools/icon/shoot.ts [query]
// Exploring: node tools/icon/shoot.ts --variants <outDir> "bg=sun&mood=idle" "bg=sky&mood=proud" ...
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const base = 'http://localhost:5413/icon.html';

/** Minimal PNG encoder: 8-bit RGB, no alpha channel (App Store icons must not have one). */
function pngRGB(w: number, h: number, rgb: Uint8Array): Buffer {
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  headless: true,
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 1024, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('page error:', e));
  if (process.argv[2] === '--variants') {
    const outDir = process.argv[3];
    mkdirSync(outDir, { recursive: true });
    let i = 0;
    for (const q of process.argv.slice(4)) {
      await page.goto(`${base}?${q}`, { waitUntil: 'networkidle0' });
      await page.waitForFunction('window.__ready === true');
      const el = (await page.$('#c'))!;
      await el.screenshot({ path: join(outDir, `v${i++}.png`) as `${string}.png` });
    }
  } else {
    await page.goto(`${base}${process.argv[2] ? '?' + process.argv[2] : ''}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction('window.__ready === true');
    const b64 = (await page.evaluate(`(() => {
      const c = document.getElementById('c');
      const d = c.getContext('2d').getImageData(0, 0, 1024, 1024).data;
      const rgb = new Uint8Array(1024 * 1024 * 3);
      for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
      let s = '';
      for (let i = 0; i < rgb.length; i += 0x8000) s += String.fromCharCode.apply(null, rgb.subarray(i, i + 0x8000));
      return btoa(s);
    })()`)) as string;
    const rgb = new Uint8Array(Buffer.from(b64, 'base64'));
    const icon = join(here, 'icon-1024.png');
    writeFileSync(icon, pngRGB(1024, 1024, rgb));
    mkdirSync(join(root, 'public'), { recursive: true });
    const touch = join(root, 'public', 'apple-touch-icon.png');
    const fav = join(root, 'public', 'favicon.png');
    execFileSync('sips', ['-z', '180', '180', icon, '--out', touch], { stdio: 'ignore' });
    execFileSync('sips', ['-z', '64', '64', icon, '--out', fav], { stdio: 'ignore' });
    console.log(icon);
    console.log(touch);
    console.log(fav);
  }
} finally {
  await browser.close();
}
