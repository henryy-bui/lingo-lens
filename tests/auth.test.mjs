import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock } from './fake-google.mjs';

installChromeMock();
const { buildAuthUrl, parseRedirect, getToken, isClientConfigured, AuthError, SCOPES } = await import('../src/lib/auth.js');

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
  const ok = parseRedirect(`${REDIRECT}#access_token=t1&expires_in=3599&state=s1&scope=email%20https://www.googleapis.com/auth/spreadsheets`, 's1', 1000);
  assert.deepEqual(ok, { accessToken: 't1', expiresAt: 1000 + 3599 * 1000 });

  assert.throws(() => parseRedirect(`${REDIRECT}#access_token=t1&state=other`, 's1'), (e) => e instanceof AuthError && e.detail === 'state_mismatch');
  assert.throws(() => parseRedirect(`${REDIRECT}#error=access_denied&state=s1`, 's1'), /cancelled/);
  assert.throws(() => parseRedirect(`${REDIRECT}#access_token=t1&state=s1&scope=email`, 's1'), (e) => e.detail === 'missing_scope');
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
