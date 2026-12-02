#!/usr/bin/env node
/*
 * One time setup helper.
 *
 *   node scripts/setup.mjs                      Adds a "key" to manifest.json (if missing) and prints the extension ID.
 *   node scripts/setup.mjs --client-id <ID>     Also writes your Google OAuth client ID (Web application type) into src/config.js.
 *   node scripts/setup.mjs --new-key            Replaces the key (the extension ID will change).
 *
 * The "key" keeps the extension ID the same on every computer, which Google OAuth needs.
 * The matching private key is only needed to publish to the Chrome Web Store. It is saved
 * OUTSIDE the extension folder (~/.config/vocabtube/ by default, or $VOCABTUBE_KEY_DIR),
 * because Chrome warns about, and would ship, any key file left inside the extension.
 */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The key keeps its folder from before the extension became LingoLens. A new key would change the
// extension ID, and Google sign in only works for the ID the OAuth client was made for.
const keyDir = process.env.VOCABTUBE_KEY_DIR || join(homedir(), '.config', 'vocabtube');
const manifestPath = join(root, 'manifest.json');
const configPath = join(root, 'src', 'config.js');
const configSource = (id) => `/*
 * Google OAuth client ID of type "Web application", with this authorized redirect URI:
 *   https://<extension-id>.chromiumapp.org/
 * Set it with: node scripts/setup.mjs --client-id <id>   (see README.md, "Setup")
 */
export const GOOGLE_CLIENT_ID = '${id}';
`;
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
let changed = false;
let der;

if (manifest.key && !args.includes('--new-key')) {
  der = Buffer.from(manifest.key, 'base64');
} else {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  der = publicKey.export({ type: 'spki', format: 'der' });
  if (keyDir.startsWith(root)) {
    console.error('Please choose a key folder outside the extension folder (VOCABTUBE_KEY_DIR).');
    process.exit(1);
  }
  const keyPath = join(keyDir, 'vocabtube.pem');
  if (existsSync(keyPath)) {
    console.error(`${keyPath} already exists. Move it away first if you really want a new key.`);
    process.exit(1);
  }
  mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  // Put "key" right after "version" so the manifest stays readable.
  const ordered = {};
  for (const [k, v] of Object.entries(manifest)) {
    if (k === 'key') continue;
    ordered[k] = v;
    if (k === 'version') ordered.key = der.toString('base64');
  }
  Object.keys(manifest).forEach((k) => delete manifest[k]);
  Object.assign(manifest, ordered);
  changed = true;
  console.log(`Generated a new extension key. The private key is saved at ${keyPath} (outside the extension folder).`);
}

if (manifest.oauth2) {
  // Older versions used chrome.identity.getAuthToken with an oauth2 block. It is no longer used.
  delete manifest.oauth2;
  changed = true;
}

const clientId = argValue('--client-id');
if (clientId) {
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    console.error('The client ID should look like 1234567890-abc.apps.googleusercontent.com');
    process.exit(1);
  }
  writeFileSync(configPath, configSource(clientId));
  console.log('Saved the OAuth client ID to src/config.js.');
}

if (changed) writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const extensionId = createHash('sha256')
  .update(der)
  .digest('hex')
  .slice(0, 32)
  .split('')
  .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
  .join('');

console.log(`\nExtension ID:  ${extensionId}`);
console.log(`Redirect URI:  https://${extensionId}.chromiumapp.org/`);
if (readFileSync(configPath, 'utf8').includes("'YOUR_")) {
  console.log('\nNext: in Google Cloud Console create an OAuth client of type "Web application",');
  console.log('add the Redirect URI above under "Authorized redirect URIs", then run:');
  console.log('  node scripts/setup.mjs --client-id <your-client-id>');
}
