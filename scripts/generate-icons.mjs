// Renders public/icons/icon.svg to the PNG sizes referenced by the web manifest.
// Run with: npm run icons
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = new URL('../public/icons/', import.meta.url);
const svg = await readFile(new URL('icon.svg', dir));

for (const size of [192, 512]) {
  const png = await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
  const target = new URL(`icon-${size}.png`, dir);
  await writeFile(target, png);
  console.log(`wrote ${fileURLToPath(target)}`);
}
