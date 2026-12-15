/*
 * Thin wrapper around the Google Sheets API v4.
 */
import { googleFetch } from './auth.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

/** Accepts a full Google Sheets link (or a bare spreadsheet ID) and returns { spreadsheetId, gid }. */
export function parseSheetUrl(input) {
  const text = String(input ?? '').trim();
  if (!text) return null;
  let spreadsheetId = null;
  const match = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (match) spreadsheetId = match[1];
  else if (/^[a-zA-Z0-9_-]{25,}$/.test(text)) spreadsheetId = text;
  if (!spreadsheetId) return null;
  const gidMatch = text.match(/[#?&]gid=(\d+)/);
  return { spreadsheetId, gid: gidMatch ? Number(gidMatch[1]) : null };
}

/** Quotes a tab name for A1 notation, for example My Tab becomes 'My Tab'. */
export function quoteSheet(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

/** 0 becomes A, 25 becomes Z, 26 becomes AA. */
export function colLetter(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function getSpreadsheet(spreadsheetId) {
  const fields = 'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,index)';
  return googleFetch(`${API}/${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent(fields)}`);
}

export async function getValues(spreadsheetId, range) {
  const data = await googleFetch(
    `${API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?majorDimension=ROWS`
  );
  return data?.values || [];
}

/** data: [{ range, values: [[...]] }] */
export function batchUpdateValues(spreadsheetId, data) {
  return googleFetch(`${API}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: 'POST',
    body: { valueInputOption: 'RAW', data },
  });
}

/** Appends one row. RAW input keeps text such as "=SUM" from being treated as a formula. */
export function appendRow(spreadsheetId, range, row) {
  return appendRows(spreadsheetId, range, [row]);
}

/** Appends several rows in one request. */
export function appendRows(spreadsheetId, range, rows) {
  const query = 'valueInputOption=RAW&insertDataOption=OVERWRITE';
  return googleFetch(
    `${API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?${query}`,
    { method: 'POST', body: { majorDimension: 'ROWS', values: rows } }
  );
}

/**
 * Deletes whole rows of a tab. rowIndexes: zero based indexes of the rows (0 is the header row).
 * They are deleted from the bottom up in one request, so the indexes stay right.
 */
export function deleteRows(spreadsheetId, sheetId, rowIndexes) {
  const requests = [...new Set(rowIndexes)]
    .sort((a, b) => b - a)
    .map((index) => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: index, endIndex: index + 1 } } }));
  return googleFetch(`${API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { method: 'POST', body: { requests } });
}

/** Adds an empty tab at the end of the spreadsheet, with a fixed first row. Returns its sheetId. */
export async function addTab(spreadsheetId, title, columnCount) {
  const data = await googleFetch(`${API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    body: { requests: [{ addSheet: { properties: { title, gridProperties: { rowCount: 1000, columnCount, frozenRowCount: 1 } } } }] },
  });
  return data?.replies?.[0]?.addSheet?.properties?.sheetId ?? null;
}

export function createSpreadsheet({ title, tabTitle, headers, columnWidths = [] }) {
  return googleFetch(API, {
    method: 'POST',
    body: {
      properties: { title },
      sheets: [
        {
          properties: { title: tabTitle, gridProperties: { frozenRowCount: 1 } },
          data: [
            {
              startRow: 0,
              startColumn: 0,
              rowData: [
                {
                  values: headers.map((header) => ({
                    userEnteredValue: { stringValue: header },
                    userEnteredFormat: { textFormat: { bold: true } },
                  })),
                },
              ],
              columnMetadata: columnWidths.map((pixelSize) => ({ pixelSize })),
            },
          ],
        },
      ],
    },
  });
}
