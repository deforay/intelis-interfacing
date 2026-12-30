// Fails when a page uses an icon that src/icons.scss does not define.
//
// WHY: a missing icon is not an error anywhere. The page shows an empty space.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const styles = readFileSync(path.join(root, 'src/icons.scss'), 'utf8');
const defined = new Set([...styles.matchAll(/^\s*["']?([a-z][a-z-]*)["']?:\s*["']\\/gm)].map(match => match[1]));
assert.ok(defined.size > 0, 'src/icons.scss defines no icons');

const used = new Map();
for (const file of readdirSync(path.join(root, 'src/app'), { recursive: true })) {
  if (!/\.(html|ts)$/.test(file) || file.endsWith('.spec.ts')) continue;
  for (const [, name] of readFileSync(path.join(root, 'src/app', file), 'utf8').matchAll(/\bph-([a-z-]+)/g)) {
    used.set(name, file);
  }
}

const missing = [...used].filter(([name]) => !defined.has(name)).map(([name, file]) => `${name} (${file})`);
assert.deepEqual(missing, [], 'Add these icons to src/icons.scss');
const unused = [...defined].filter(name => !used.has(name));
assert.deepEqual(unused, [], 'Remove these icons from src/icons.scss, nothing uses them');

console.log(`icons: all ${used.size} icons are defined.`);
