/*
 * In memory stand ins for chrome.* and the Google Sheets REST API, so the vocabulary
 * logic can be tested in Node without a browser or a real Google account.
 */

export function installChromeMock({ signedIn = true } = {}) {
  const areas = {
    sync: {},
    local: signedIn ? { authAccount: { email: 'learner@example.com', name: 'Learner', picture: '' } } : {},
    session: signedIn ? { authToken: { accessToken: 'test-token', expiresAt: Date.now() + 3600_000 } } : {},
  };
  const makeArea = (name) => ({
    async get(keys) {
      const list = typeof keys === 'string' ? [keys] : keys;
      return Object.fromEntries(list.filter((k) => k in areas[name]).map((k) => [k, structuredClone(areas[name][k])]));
    },
    async set(items) {
      Object.assign(areas[name], structuredClone(items));
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete areas[name][k];
    },
  });
  const flows = [];
  globalThis.chrome = {
    identity: {
      getRedirectURL: () => 'https://testextension.chromiumapp.org/',
      // Simulates Google: answers with a token for the same state, or an error set by the test.
      launchWebAuthFlow: async (details) => {
        flows.push(details);
        const state = new URL(details.url).searchParams.get('state');
        if (chrome.identity.nextError) throw new Error(chrome.identity.nextError);
        return `https://testextension.chromiumapp.org/#access_token=fresh-token-${flows.length}&token_type=Bearer&expires_in=3599&state=${state}`;
      },
    },
    storage: { sync: makeArea('sync'), local: makeArea('local'), session: makeArea('session') },
  };
  areas.flows = flows;
  return areas;
}

/**
 * The cached words as a page would read them: { sheetKey, loadedAt, entries } in the order of the
 * sheet's rows, or undefined when nothing is cached. storage is what installChromeMock returned.
 */
export function cachedWords(storage) {
  const { vocabMeta: meta, vocab: legacy } = storage.local;
  if (!meta) return legacy;
  const entries = Object.keys(storage.local)
    .filter((key) => key.startsWith('vocabBucket'))
    .flatMap((key) => storage.local[key]);
  const rowOf = (entry) => (entry.row > 0 ? entry.row : Infinity);
  return { sheetKey: meta.sheetKey, loadedAt: meta.loadedAt, entries: entries.sort((x, y) => rowOf(x) - rowOf(y)) };
}

function colIndex(letters) {
  return letters.split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

function parseRange(range) {
  const match = range.match(/^'((?:[^']|'')*)'(?:!(.+))?$/);
  if (!match) throw new Error(`Bad range ${range}`);
  const title = match[1].replace(/''/g, "'");
  if (!match[2]) return { title, r0: 0, c0: 0 };
  const cellMatch = match[2].match(/^([A-Z]+)(\d+)/);
  return { title, r0: Number(cellMatch[2]) - 1, c0: colIndex(cellMatch[1]) };
}

/** A fake spreadsheet. tabs: { [title]: string[][] } */
export function createFakeSheets({ id = 'sheet123', title = 'My Vocab', tabs = { Sheet1: [] } } = {}) {
  const sheets = Object.entries(tabs).map(([tabTitle, grid], index) => ({ sheetId: index * 100, title: tabTitle, index, grid }));
  const calls = [];
  const findTab = (tabTitle) => {
    const tab = sheets.find((s) => s.title === tabTitle);
    if (!tab) throw Object.assign(new Error('Unable to parse range'), { status: 400 });
    return tab;
  };
  const write = (tab, r0, c0, values) => {
    values.forEach((row, dr) => {
      const target = (tab.grid[r0 + dr] ||= []);
      row.forEach((value, dc) => (target[c0 + dc] = value));
    });
  };
  const read = (tab, r0, c0) => {
    const out = tab.grid.slice(r0).map((row) => {
      const cells = (row || []).slice(c0).map((v) => (v == null ? '' : String(v)));
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      return cells;
    });
    while (out.length && out[out.length - 1].length === 0) out.pop();
    return out;
  };

  async function fetchImpl(url, options = {}) {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    const { pathname } = new URL(url);
    calls.push({ method, pathname: decodeURIComponent(pathname), body });
    const json = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });

    try {
      const prefix = `/v4/spreadsheets/${id}`;
      if (pathname === prefix && method === 'GET') {
        return json(200, { spreadsheetId: id, properties: { title }, sheets: sheets.map(({ sheetId, title: t, index }) => ({ properties: { sheetId, title: t, index } })) });
      }
      if (pathname === `${prefix}:batchUpdate` && method === 'POST') {
        const replies = [];
        for (const request of body.requests) {
          if (request.addSheet) {
            const { title: added } = request.addSheet.properties;
            if (sheets.some((sheet) => sheet.title === added)) throw Object.assign(new Error('A sheet with this name already exists'), { status: 400 });
            const tab = { sheetId: 1000 + sheets.length, title: added, index: sheets.length, grid: [] };
            sheets.push(tab);
            replies.push({ addSheet: { properties: { sheetId: tab.sheetId, title: added, index: tab.index } } });
            continue;
          }
          const range = request.deleteDimension?.range;
          if (!range || range.dimension !== 'ROWS') throw Object.assign(new Error('Only deleting rows is supported by the fake'), { status: 400 });
          const tab = sheets.find((sheet) => sheet.sheetId === range.sheetId);
          if (!tab) throw Object.assign(new Error('No such tab'), { status: 400 });
          tab.grid.splice(range.startIndex, range.endIndex - range.startIndex);
          replies.push({});
        }
        return json(200, { replies });
      }
      if (pathname === `${prefix}/values:batchUpdate` && method === 'POST') {
        for (const item of body.data) {
          const { title: t, r0, c0 } = parseRange(item.range);
          write(findTab(t), r0, c0, item.values);
        }
        return json(200, {});
      }
      const valuesMatch = decodeURIComponent(pathname).match(new RegExp(`^${prefix}/values/(.+?)(:append)?$`));
      if (valuesMatch && method === 'GET') {
        const { title: t, r0, c0 } = parseRange(valuesMatch[1]);
        return json(200, { values: read(findTab(t), r0, c0) });
      }
      if (valuesMatch && valuesMatch[2] && method === 'POST') {
        const { title: t, r0, c0 } = parseRange(valuesMatch[1]);
        const tab = findTab(t);
        let row = r0;
        while (tab.grid[row] && tab.grid[row].some((v) => v !== '' && v != null)) row++;
        write(tab, row, c0, body.values);
        return json(200, { updates: { updatedRange: `'${t}'!A${row + 1}` } });
      }
      return json(404, { error: { message: `No fake route for ${method} ${pathname}` } });
    } catch (err) {
      return json(err.status || 500, { error: { message: err.message } });
    }
  }

  return { id, sheets, calls, fetch: fetchImpl, tab: (t) => sheets.find((s) => s.title === t).grid };
}
