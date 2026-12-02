import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock } from './fake-google.mjs';

installChromeMock();
const { buildAuthUrl, buildPickerUrl, parsePickerRedirect, parseRedirect, getToken, isClientConfigured, AuthError, SCOPES } = await import('../src/lib/auth.js');

const REDIRECT = 'https://testextension.chromiumapp.org/';

test('buildAuthUrl asks Google for a token with the right scopes', () => {
  const url = new URL(buildAuthUrl({ interactive: true, state: 's1', redirectUri: REDIRECT, clientId: 'abc.apps.googleusercontent.com' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('response_type'), 'token');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT);
  assert.equal(url.searchParams.get('client_id'), 'abc.apps.googleusercontent.com');
  assert.equal(url.searchParams.get('scope'), SCOPES.join(' '));
  assert.equal(url.searchParams.get('prompt'), 'select_account');

  const silent = new URL(buildAuthUrl({ interactive: false, loginHint: 'me@example.com', state: 's2', redirectUri: REDIRECT, clientId: 'abc' }));
  assert.equal(silent.searchParams.get('prompt'), 'none');
  assert.equal(silent.searchParams.get('login_hint'), 'me@example.com');
});

test('parseRedirect reads the token and checks state and scopes', () => {
  const ok = parseRedirect(`${REDIRECT}#access_token=t1&expires_in=3599&state=s1&scope=email%20https://www.googleapis.com/auth/drive.file`, 's1', 1000);
  assert.deepEqual(ok, { accessToken: 't1', expiresAt: 1000 + 3599 * 1000 });

  assert.throws(() => parseRedirect(`${REDIRECT}#access_token=t1&state=other`, 's1'), (e) => e instanceof AuthError && e.detail === 'state_mismatch');
  assert.throws(() => parseRedirect(`${REDIRECT}#error=access_denied&state=s1`, 's1'), /cancelled/);
  assert.throws(() => parseRedirect(`${REDIRECT}#access_token=t1&state=s1&scope=email`, 's1'), (e) => e.detail === 'missing_scope');
});

test('only the drive.file scope is asked for, so Google does not require verification', () => {
  assert.ok(SCOPES.includes('https://www.googleapis.com/auth/drive.file'));
  assert.ok(!SCOPES.some((scope) => scope.endsWith('/auth/spreadsheets') || scope.endsWith('/auth/drive')));
});

test('the file picker address asks only for drive.file and shows spreadsheets', () => {
  const url = new URL(buildPickerUrl({ state: 's3', redirectUri: REDIRECT, loginHint: 'me@example.com', fileId: 'sheet123', clientId: 'abc' }));
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(url.searchParams.get('trigger_onepick'), 'true');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  assert.equal(url.searchParams.get('mimetypes'), 'application/vnd.google-apps.spreadsheet');
  assert.equal(url.searchParams.get('file_ids'), 'sheet123');
  assert.equal(url.searchParams.get('include_granted_scopes'), null, 'the picker allows no other scope');
  const any = new URL(buildPickerUrl({ state: 's4', redirectUri: REDIRECT, clientId: 'abc' }));
  assert.equal(any.searchParams.get('file_ids'), null);
});

test('the chosen sheet is read from the picker reply, in the query or the fragment', () => {
  assert.deepEqual(parsePickerRedirect(`${REDIRECT}?picked_file_ids=a1,b2&state=s5`, 's5'), { fileIds: ['a1', 'b2'] });
  assert.deepEqual(parsePickerRedirect(`${REDIRECT}#access_token=t&picked_file_ids=c3&state=s5`, 's5'), { fileIds: ['c3'] });
  assert.throws(() => parsePickerRedirect(`${REDIRECT}#error=access_denied&state=s5`, 's5'), /cancelled/);
  assert.throws(() => parsePickerRedirect(`${REDIRECT}#picked_file_ids=c3&state=other`, 's5'), (e) => e.detail === 'state_mismatch');
  assert.throws(() => parsePickerRedirect(`${REDIRECT}#access_token=t&state=s5`, 's5'), (e) => e.detail === 'nothing_picked');
});

test('getToken reuses a valid token without opening Google', async () => {
  const areas = installChromeMock();
  assert.equal(await getToken(false), 'test-token');
  assert.equal(areas.flows.length, 0);
});

test('getToken without a client ID explains the setup step', async () => {
  const areas = installChromeMock();
  areas.session.authToken.expiresAt = Date.now() - 1; // expired, so a new token is needed
  if (isClientConfigured()) return; // only meaningful before the client ID is set
  await assert.rejects(getToken(false), (e) => e instanceof AuthError && e.detail === 'no_client_id');
});

test('getToken refuses to open a window when not signed in and not interactive', async () => {
  installChromeMock({ signedIn: false });
  await assert.rejects(getToken(false), (e) => e instanceof AuthError);
});
