/*
 * A small driver for Chrome's DevTools protocol over --remote-debugging-pipe, for the browser tests.
 * It loads the extension with Extensions.loadUnpacked, opens pages, runs code in them, sends keys and
 * mouse clicks, and takes screenshots. No npm packages are needed.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

/** The Chrome to use: CHROME_PATH, or the first one found. Empty when there is none. */
export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const name of CANDIDATES) {
    const found = spawnSync(name, ['--version'], { encoding: 'utf8' });
    if (found.status === 0) return name;
  }
  return '';
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts headless Chrome. With extensionPath, loads that unpacked extension and returns its id.
 * Returns { extId, open(url), send(method, params), close() }.
 */
export async function launch({ extensionPath = '', width = 1280, height = 800, args = [] } = {}) {
  const chromePath = findChrome();
  if (!chromePath) throw new Error('Chrome was not found. Set CHROME_PATH to run the browser tests.');
  const profile = mkdtempSync(join(tmpdir(), 'lingolens-e2e-'));
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--no-sandbox',
      `--window-size=${width},${height}`,
      ...args,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] }
  );
  chrome.stderr.on('data', () => {});
  const toChrome = chrome.stdio[3];
  const fromChrome = chrome.stdio[4];

  let lastId = 0;
  const pending = new Map();
  const listeners = new Set();
  let buffer = '';
  fromChrome.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id && pending.has(message.id)) {
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message} ${message.error.data || ''}`.trim()));
        else resolve(message.result);
      } else if (message.method) {
        for (const listener of listeners) listener(message);
      }
    }
  });

  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++lastId;
      pending.set(id, { resolve, reject });
      toChrome.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });

  const extId = extensionPath ? (await send('Extensions.loadUnpacked', { path: extensionPath })).id : '';

  /** Opens a new tab at url and returns a page handle. */
  async function open(url, { quiet = true } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const logs = [];
    const onEvent = (message) => {
      if (message.sessionId !== sessionId) return;
      let line = '';
      if (message.method === 'Runtime.consoleAPICalled') {
        line = `console.${message.params.type}: ${message.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`;
      } else if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        line = `exception: ${details.exception?.description || details.text}`;
      } else if (message.method === 'Log.entryAdded') {
        line = `log.${message.params.entry.level}: ${message.params.entry.text} ${message.params.entry.url || ''}`.trim();
      }
      if (!line) return;
      logs.push(line);
      if (!quiet) console.log(`  ${line}`);
    };
    listeners.add(onEvent);
    await call('Runtime.enable');
    await call('Log.enable');
    await call('Page.enable');
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url });

    const page = {
      targetId,
      logs,
      call,
      /** Errors and exceptions logged by the page so far. */
      errors: () => logs.filter((line) => /^(exception|console\.error|log\.error)/.test(line)),
      async eval(expression) {
        const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
      },
      async waitFor(expression, timeout = 15000) {
        const started = Date.now();
        let lastError = null;
        while (Date.now() - started < timeout) {
          try {
            const value = await page.eval(expression);
            if (value) return value;
          } catch (err) {
            lastError = err;
          }
          await sleep(100);
        }
        throw new Error(`Timed out waiting for ${expression}${lastError ? ` (${lastError.message})` : ''}`);
      },
      /** Navigates and waits until the new document has loaded. */
      async goto(target) {
        await page.eval('window.__lingolensOld = true').catch(() => {});
        await call('Page.navigate', { url: target });
        await page.waitFor('!window.__lingolensOld && document.readyState === "complete"');
      },
      async reload() {
        await page.eval('window.__lingolensOld = true');
        await call('Page.reload');
        await page.waitFor('!window.__lingolensOld && document.readyState === "complete"');
      },
      /** Makes the page see a computer with a dark (or light) theme. */
      async prefersDark(on = true) {
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] });
      },
      async screenshot(file) {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(file, Buffer.from(data, 'base64'));
      },
      async key(key, { code = key, modifiers = 0, text } = {}) {
        const keyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key] || 0;
        const base = { key, code, modifiers, windowsVirtualKeyCode: keyCode };
        await call('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, text });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      },
      async click(x, y, clickCount = 1) {
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        for (let i = 1; i <= clickCount; i++) {
          await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: i });
          await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: i });
        }
      },
      async hover(x, y) {
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      },
      /** Presses the left button at one point, moves to the other in a few steps, and lets go. */
      async drag([x1, y1], [x2, y2], steps = 5) {
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 });
        for (let i = 1; i <= steps; i++) {
          const x = x1 + ((x2 - x1) * i) / steps;
          const y = y1 + ((y2 - y1) * i) / steps;
          await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
        }
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 });
      },
      async close() {
        listeners.delete(onEvent);
        await send('Target.closeTarget', { targetId }).catch(() => {});
      },
    };
    return page;
  }

  /** The URL of the page a tab ended up on (follows redirects). */
  async function targets() {
    const { targetInfos } = await send('Target.getTargets');
    return targetInfos;
  }

  return {
    extId,
    open,
    send,
    targets,
    async close() {
      chrome.kill('SIGKILL');
      await sleep(200);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}
