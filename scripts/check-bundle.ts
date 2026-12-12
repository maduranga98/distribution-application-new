/**
 * Bundle budget: what a first-time visitor downloads for the first screen must
 * stay under 400 KB gzipped. That is the entry chunk, the app chunk it loads
 * with import() (see src/main.tsx), the chunks those import statically
 * (React, Firebase) and the stylesheet. Every screen, the spreadsheet library
 * and the PDF libraries are lazy chunks that load only when used and are not
 * counted.
 *
 *   npm run build && npm run check:bundle
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = 'dist';
const BUDGET_BYTES = 400 * 1024;

type Chunk = {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
};
const manifest = JSON.parse(readFileSync(join(DIST, '.vite', 'manifest.json'), 'utf8')) as Record<
  string,
  Chunk
>;

const entry = Object.values(manifest).find((chunk) => chunk.isEntry);
if (!entry) {
  console.error('No entry chunk in the manifest. Run "npm run build" first.');
  process.exit(1);
}

const files = new Set<string>();
const seen = new Set<string>();

function add(key: string): void {
  if (seen.has(key)) return;
  seen.add(key);
  const chunk = manifest[key];
  if (!chunk) return;
  files.add(chunk.file);
  for (const css of chunk.css ?? []) files.add(css);
  for (const next of chunk.imports ?? []) add(next);
}

const entryKey = Object.keys(manifest).find((key) => manifest[key] === entry);
if (entryKey) {
  add(entryKey);
  // Dynamic imports made directly by the entry (the app itself) load at once.
  for (const next of entry.dynamicImports ?? []) add(next);
}

let total = 0;
for (const file of [...files].sort()) {
  const gzipped = gzipSync(readFileSync(join(DIST, file))).length;
  total += gzipped;
  console.log(`${(gzipped / 1024).toFixed(1).padStart(8)} KB  ${file}`);
}
console.log(
  `${(total / 1024).toFixed(1).padStart(8)} KB  initial route, gzipped (budget ${BUDGET_BYTES / 1024} KB)`,
);
if (total > BUDGET_BYTES) {
  console.error('Over budget. Lazy-load the heavy import that crept into the first screen.');
  process.exit(1);
}
