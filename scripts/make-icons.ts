/**
 * Draws the toolbar icons as PNG files without any image dependency.
 *   npm run icons
 * Writes the extension's toolbar icons and the website's icons and favicons.
 * The mark is a four-point "sparkle" (the shape most products use for their AI
 * buttons) with a strike through it, on a dark rounded square.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'static', 'icons');

type Rgba = [number, number, number, number];
const BG: Rgba = [24, 24, 27, 255];
const SPARK: Rgba = [244, 244, 245, 255];
const STRIKE: Rgba = [249, 115, 22, 255];
const CLEAR: Rgba = [0, 0, 0, 0];

/** Colour of the icon at (x, y), both in 0..1. */
function sample(x: number, y: number): Rgba {
  // Rounded square
  const r = 0.22;
  const dx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0);
  const dy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0);
  if (Math.hypot(dx, dy) > r) return CLEAR;

  // Strike: a band along the anti-diagonal, with a dark gap either side of it
  const along = (x - 0.5 - (y - 0.5)) / Math.SQRT2; // position along the bar
  const across = Math.abs((x - 0.5 + (y - 0.5)) / Math.SQRT2);
  if (Math.abs(along) < 0.4) {
    if (across < 0.055) return STRIKE;
    if (across < 0.115) return BG;
  }

  // Sparkle: an astroid, |x|^(2/3) + |y|^(2/3) <= R^(2/3), slightly fattened
  const sx = Math.abs(x - 0.5);
  const sy = Math.abs(y - 0.5);
  const R = 0.36;
  if (Math.pow(sx, 0.62) + Math.pow(sy, 0.62) <= Math.pow(R, 0.62)) return SPARK;
  return BG;
}

/** `fullBleed` fills the transparent corners, for icons that the system masks itself (Apple touch icons). */
function render(size: number, fullBleed = false): Buffer {
  const SS = 6; // supersampling per axis
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    const row = py * (size * 4 + 1);
    raw[row] = 0; // filter type: none
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const drawn = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size);
          const c = fullBleed && drawn[3] === 0 ? BG : drawn;
          const alpha = c[3] / 255;
          r += c[0] * alpha;
          g += c[1] * alpha;
          b += c[2] * alpha;
          a += alpha;
        }
      }
      const at = row + 1 + px * 4;
      raw[at] = a ? Math.round(r / a) : 0;
      raw[at + 1] = a ? Math.round(g / a) : 0;
      raw[at + 2] = a ? Math.round(b / a) : 0;
      raw[at + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return png(size, size, raw);
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function png(width: number, height: number, raw: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(path.join(outDir, `icon${size}.png`), render(size));
  console.log(`icon${size}.png`);
}

// The website (site/). Google shows favicons that are a multiple of 48 pixels.
const siteDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const siteIcons: [string, number, boolean][] = [
  ['favicon-48.png', 48, false],
  ['favicon-96.png', 96, false],
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['apple-touch-icon.png', 180, true],
];
for (const [name, size, fullBleed] of siteIcons) {
  writeFileSync(path.join(siteDir, name), render(size, fullBleed));
  console.log(`site/${name}`);
}
