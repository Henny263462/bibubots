// Generates desktop icons from ../../assets/icon.svg with sharp (installed at the repo root).
// Output (apps/desktop/build/): icon.png (1024), icon.ico (16–256), tray*.png, trayTemplate*.png (macOS), badge*.png.
// Run: node apps/desktop/scripts/icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, "..");
const repoRoot = join(appRoot, "..", "..");
const require = createRequire(join(repoRoot, "package.json"));
const sharp = require("sharp");

const out = join(appRoot, "build");
mkdirSync(out, { recursive: true });

const source = readFileSync(join(repoRoot, "assets", "icon.svg"));

/** The Bibu figure (body r=300 at 512, two eyes) scaled around the center of a 1024 box. */
const figure = (scale, body, eyes) => `
  <g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
    <circle cx="512" cy="512" r="300" fill="${body}"/>
    <rect x="552" y="372" width="84" height="84" rx="22" fill="${eyes}" transform="rotate(-8 594 414)"/>
    <rect x="672" y="360" width="84" height="84" rx="22" fill="${eyes}" transform="rotate(-8 714 402)"/>
  </g>`;
const svg = (inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${inner}</svg>`);

// Tray (Windows/Linux): ink figure on a white disc so it stays visible on dark taskbars.
const tray = svg(`<circle cx="512" cy="512" r="512" fill="#FFFFFF"/>${figure(1.5, "#17131F", "#FFFFFF")}`);
// macOS template: black body with the eyes cut out (system tints it).
const template = svg(`
  <defs><mask id="m"><rect width="1024" height="1024" fill="white"/>${figure(1.68, "white", "black")}</mask></defs>
  <circle cx="512" cy="512" r="${300 * 1.68}" fill="#000000" mask="url(#m)"/>`);
// Windows taskbar overlay badge: red dot with a white ring.
const badge = svg(`<circle cx="512" cy="512" r="512" fill="#FFFFFF"/><circle cx="512" cy="512" r="390" fill="#E5484D"/>`);

const png = (input, size) => sharp(input, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

/** ICO container with embedded PNG images (supported since Windows Vista). */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, data } of images) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2); // palette
    e.writeUInt8(0, 3); // reserved
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bpp
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

const files = {
  "icon.png": await png(source, 1024),
  "icon.ico": ico(await Promise.all([16, 24, 32, 48, 64, 128, 256].map(async (size) => ({ size, data: await png(source, size) })))),
  "tray.png": await png(tray, 16),
  "tray@2x.png": await png(tray, 32),
  "trayTemplate.png": await png(template, 16),
  "trayTemplate@2x.png": await png(template, 32),
  "badge.png": await png(badge, 16),
  "badge@2x.png": await png(badge, 32),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(out, name), data);
console.log(`icons: wrote ${Object.keys(files).length} files to ${out}`);
