// Renders the PWA icons from the site's bolt logo (public/icon.svg). Run once; the PNGs are committed.
//   node scripts/make-icons.mjs        (uses `sharp`, which Next.js already installs)
import sharp from "sharp";
import fs from "node:fs";

const BG = "#0a0e13";
const BOLT = "#ffd23f";
const bolt = (scale, offset) => `<path transform="translate(${offset} ${offset}) scale(${scale})" d="M36 6 14 36h14l-4 22 22-30H32l4-22Z" fill="${BOLT}"/>`;
const any = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${BG}"/>${bolt(1, 0)}</svg>`;
// maskable: full-bleed square, bolt inside the central 60% safe zone
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${BG}"/>${bolt(0.62, 12.2)}</svg>`;

for (const [name, svg, size] of [["icon-192.png", any, 192], ["icon-512.png", any, 512], ["icon-maskable-512.png", maskable, 512]]) {
  await sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toFile(`public/${name}`);
  console.log(name, fs.statSync(`public/${name}`).size, "bytes");
}
