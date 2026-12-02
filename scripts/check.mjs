/*
 * Quick checks that run in CI before the tests:
 *  1. Every JavaScript file parses (node --check).
 *  2. manifest.json is valid and every file it names exists.
 *  3. The text learners read uses no long dashes (en and em dashes), as the writing style asks.
 *
 *   node scripts/check.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

// 1. Syntax
const scripts = ['src', 'tests', 'scripts'].flatMap((dir) => walk(join(root, dir))).filter((file) => ['.js', '.mjs'].includes(extname(file)));
for (const file of scripts) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) problems.push(`${relative(root, file)} does not parse:\n${result.stderr.trim()}`);
}

// 2. Manifest
let manifest = null;
try {
  manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
} catch (err) {
  problems.push(`manifest.json is not valid JSON: ${err.message}`);
}
if (manifest) {
  const named = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    manifest.side_panel?.default_path,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
  ].filter(Boolean);
  for (const file of named) if (!existsSync(join(root, file))) problems.push(`manifest.json names ${file}, which does not exist`);
}

// 3. Long dashes in text that learners read
const DASHES = /[–—]/;
const textFiles = [
  ...walk(join(root, 'src')).filter((file) => ['.js', '.html', '.css', '.json'].includes(extname(file)) && !file.endsWith('cefr-data.js')),
  ...walk(join(root, 'docs')).filter((file) => ['.md', '.html'].includes(extname(file))),
  join(root, 'README.md'),
].filter(existsSync);
for (const file of textFiles) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (DASHES.test(line)) problems.push(`${relative(root, file)}:${i + 1} uses a long dash: ${line.trim().slice(0, 80)}`);
    });
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Checked ${scripts.length} scripts, the manifest and ${textFiles.length} text files.`);
