/*
 * Google sign in with chrome.identity.launchWebAuthFlow (OAuth 2.0 implicit flow).
 *
 * Why not chrome.identity.getAuthToken: it depends on the account signed in to Chrome, and
 * when Chrome is not signed in Google now rejects it with "Custom URI scheme is not supported
 * on Chrome apps". launchWebAuthFlow opens a normal Google sign in window instead, and also
 * works in Edge and Brave.
 *
 * Access tokens last about an hour. They are kept in chrome.storage.session (memory only) and
 * renewed silently with prompt=none while the browser still has a Google session.
 *
 * Scope: drive.file, which only reaches the files LingoLens creates and the files the learner
 * chooses for it in Google's file picker. Google does not treat it as a sensitive scope, so the
 * extension can be published without Google's OAuth verification. An existing sheet is chosen
 * with the picker that Google adds to the sign in window (trigger_onepick, see pickSpreadsheet).
 */
import { GOOGLE_CLIENT_ID } from '../config.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const SCOPES = ['openid', 'email', 'profile', DRIVE_FILE_SCOPE];
const SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';

const TOKEN_KEY = 'authToken'; // chrome.storage.session: { accessToken, expiresAt }
const ACCOUNT_KEY = 'authAccount'; // chrome.storage.local: { email, name, picture }
const EXPIRY_MARGIN_MS = 60_000;
const SILENT_TIMEOUT_MS = 10_000;

const SIGN_IN_AGAIN = 'Please sign in with Google from the LingoLens popup.';

export class AuthError extends Error {
  constructor(message, detail = '') {
    super(message);
    this.name = 'AuthError';
    this.code = 'AUTH';
    this.detail = detail;
  }
}

export class ApiError extends Error {
  constructor(status, message, reason = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.reason = reason;
  }
}

export const isClientConfigured = () => !!GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.startsWith('YOUR_');

export function buildAuthUrl({ interactive, loginHint, state, redirectUri, clientId = GOOGLE_CLIENT_ID }) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'token',
    redirect_uri: redirectUri,
    scope: SCOPES.join(' '),
    include_granted_scopes: 'true',
    state,
    prompt: interactive ? 'select_account' : 'none',
  });
  if (loginHint) params.set('login_hint', loginHint);
  return `${AUTH_URL}?${params}`;
}

function describeOAuthError(code) {
  if (code === 'access_denied') return 'Google sign in was cancelled.';
  if (['interaction_required', 'login_required', 'consent_required', 'account_selection_required'].includes(code)) return SIGN_IN_AGAIN;
  return `Google sign in failed (${code}). Please try again.`;
}

/** Reads the token from the redirect URL Google sends back, for example https://<id>.chromiumapp.org/#access_token=... */
export function parseRedirect(responseUrl, expectedState, now = Date.now()) {
  const url = new URL(responseUrl);
  const params = new URLSearchParams(url.hash.slice(1) || url.search.slice(1));
  const error = params.get('error');
  if (error) throw new AuthError(describeOAuthError(error), error);
  if (params.get('state') !== expectedState) throw new AuthError('Google sign in could not be verified. Please try again.', 'state_mismatch');
  const accessToken = params.get('access_token');
  if (!accessToken) throw new AuthError('Google did not return an access token. Please try again.', 'no_token');
  const granted = params.get('scope');
  if (granted && !granted.split(' ').includes(DRIVE_FILE_SCOPE)) {
    throw new AuthError('LingoLens needs permission to use the Google Sheets it creates or that you choose for it. Please sign in again and allow it.', 'missing_scope');
  }
  return { accessToken, expiresAt: now + (Number(params.get('expires_in')) || 3600) * 1000 };
}

async function runFlow(interactive, loginHint) {
  if (!isClientConfigured()) {
    throw new AuthError('The Google OAuth client ID is not set up yet. Please follow the setup steps in README.md.', 'no_client_id');
  }
  const state = crypto.randomUUID();
  const url = buildAuthUrl({ interactive, loginHint, state, redirectUri: chrome.identity.getRedirectURL() });
  let responseUrl;
  try {
    responseUrl = await chrome.identity.launchWebAuthFlow(
      interactive
        ? { url, interactive: true }
        : { url, interactive: false, abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: SILENT_TIMEOUT_MS }
    );
  } catch (err) {
    const raw = err?.message || String(err);
    const cancelled = interactive && /did not approve|cancel|closed/i.test(raw);
    throw new AuthError(cancelled ? 'Google sign in was cancelled.' : SIGN_IN_AGAIN, raw);
  }
  if (!responseUrl) throw new AuthError(SIGN_IN_AGAIN, 'empty_response');
  const token = parseRedirect(responseUrl, state);
  await chrome.storage.session.set({ [TOKEN_KEY]: token });
  return token.accessToken;
}

/**
 * The address of Google's file picker for choosing a spreadsheet. Google shows the picker inside
 * the consent window when trigger_onepick is set, and allows only the drive.file scope with it.
 * fileId narrows the picker to one file, to give LingoLens access to a sheet the learner pasted.
 */
export function buildPickerUrl({ state, redirectUri, loginHint, fileId, clientId = GOOGLE_CLIENT_ID }) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'token',
    redirect_uri: redirectUri,
    scope: DRIVE_FILE_SCOPE,
    state,
    prompt: 'consent',
    trigger_onepick: 'true',
    mimetypes: SPREADSHEET_MIME,
  });
  if (fileId) params.set('file_ids', fileId);
  if (loginHint) params.set('login_hint', loginHint);
  return `${AUTH_URL}?${params}`;
}

/** Reads the chosen file ids from the picker's redirect. Google may put them in the query or the fragment. */
export function parsePickerRedirect(responseUrl, expectedState) {
  const url = new URL(responseUrl);
  const params = new URLSearchParams(url.search.slice(1));
  for (const [name, value] of new URLSearchParams(url.hash.slice(1))) params.set(name, value);
  const error = params.get('error');
  if (error === 'access_denied') throw new AuthError('Choosing a sheet was cancelled.', error);
  if (error) throw new AuthError(`Google could not open the file picker (${error}). Please try again.`, error);
  if (params.get('state') !== expectedState) throw new AuthError('Google could not verify the chosen sheet. Please try again.', 'state_mismatch');
  const fileIds = (params.get('picked_file_ids') || '').split(',').map((id) => id.trim()).filter(Boolean);
  if (!fileIds.length) throw new AuthError('No sheet was chosen. Please try again and pick your vocabulary sheet.', 'nothing_picked');
  return { fileIds };
}

/**
 * Opens Google's file picker so the learner can choose a spreadsheet, which gives LingoLens
 * access to it. Returns the spreadsheet id. The token in the reply is not kept: access is
 * granted to LingoLens for this account, so the usual sign in token reaches the file too.
 */
export async function pickSpreadsheet({ fileId = '' } = {}) {
  if (!isClientConfigured()) {
    throw new AuthError('The Google OAuth client ID is not set up yet. Please follow the setup steps in README.md.', 'no_client_id');
  }
  const state = crypto.randomUUID();
  const loginHint = (await getAccount())?.email || '';
  const url = buildPickerUrl({ state, redirectUri: chrome.identity.getRedirectURL(), loginHint, fileId });
  let responseUrl;
  try {
    responseUrl = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  } catch (err) {
    const raw = err?.message || String(err);
    throw new AuthError(/did not approve|cancel|closed/i.test(raw) ? 'Choosing a sheet was cancelled.' : 'Google could not open the file picker. Please try again.', raw);
  }
  if (!responseUrl) throw new AuthError('Google could not open the file picker. Please try again.', 'empty_response');
  return parsePickerRedirect(responseUrl, state).fileIds[0];
}

export async function getAccount() {
  const { [ACCOUNT_KEY]: account } = await chrome.storage.local.get(ACCOUNT_KEY);
  return account || null;
}

export async function isSignedIn() {
  return !!(await getAccount());
}

const inflight = { true: null, false: null };

/** Returns a valid access token. With interactive=false it never opens a window. */
export async function getToken(interactive = false) {
  const { [TOKEN_KEY]: cached } = await chrome.storage.session.get(TOKEN_KEY);
  if (cached?.accessToken && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return cached.accessToken;

  const slot = String(!!interactive);
  if (!inflight[slot]) {
    inflight[slot] = (async () => {
      const account = await getAccount();
      if (account?.email) {
        try {
          return await runFlow(false, account.email);
        } catch (err) {
          if (!interactive) throw err;
        }
      } else if (!interactive) {
        throw new AuthError(SIGN_IN_AGAIN, 'not_signed_in');
      }
      return runFlow(true, account?.email);
    })().finally(() => {
      inflight[slot] = null;
    });
  }
  return inflight[slot];
}

async function clearToken() {
  await chrome.storage.session.remove(TOKEN_KEY);
}

/**
 * fetch() for Google APIs: adds the bearer token, renews it once if it expired, and throws ApiError on failure.
 * Returns the Response. allow lists the statuses that are answers and not failures, such as 308 for an upload that goes on.
 */
export async function googleRequest(url, { method = 'GET', headers = {}, body, interactive = false, allow = [] } = {}) {
  const run = (accessToken) => fetch(url, { method, headers: { Authorization: `Bearer ${accessToken}`, ...headers }, body });

  let res = await run(await getToken(interactive));
  if (res.status === 401) {
    await clearToken();
    res = await run(await getToken(interactive));
  }

  if (!res.ok && !allow.includes(res.status)) {
    let message = `Google API request failed (${res.status}).`;
    let reason = '';
    try {
      const data = await res.json();
      message = data?.error?.message || message;
      reason = data?.error?.details?.find((d) => d?.reason)?.reason || data?.error?.errors?.find((d) => d?.reason)?.reason || data?.error?.status || '';
    } catch {
      /* response had no JSON body */
    }
    throw new ApiError(res.status, message, reason);
  }
  return res;
}

/** googleRequest for the APIs that send and answer JSON. Returns the answer, or null when there is none. */
export async function googleFetch(url, { method = 'GET', body, interactive = false } = {}) {
  const res = await googleRequest(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    interactive,
  });
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function fetchProfile() {
  const data = await googleFetch(USERINFO_URL);
  return { email: data?.email || '', name: data?.name || data?.email || '', picture: data?.picture || '' };
}

/** Opens the Google sign in window (with an account chooser) and remembers the account. */
export async function signIn() {
  await clearToken();
  await runFlow(true);
  const account = await fetchProfile();
  await chrome.storage.local.set({ [ACCOUNT_KEY]: account });
  return account;
}

export async function signOut() {
  const { [TOKEN_KEY]: cached } = await chrome.storage.session.get(TOKEN_KEY);
  if (cached?.accessToken) {
    try {
      await fetch(REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `token=${encodeURIComponent(cached.accessToken)}`,
      });
    } catch {
      /* revoking is best effort */
    }
  }
  await clearToken();
  await chrome.storage.local.remove([ACCOUNT_KEY, 'profile']);
}
