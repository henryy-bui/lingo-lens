import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/common.js';

const { placeSaveButton, SAVE_BUTTON_SIZE: SIZE } = globalThis.LV;
const box = (left, top, width, height = 20) => ({ left, top, width, height, right: left + width, bottom: top + height });
const screen = { width: 1280, height: 800 };

test('the save button sits just under the line, a little right of the mouse', () => {
  const lines = [box(100, 200, 400), box(100, 224, 180)];
  // Released on the first line: the button goes under that line, not under the whole selection.
  assert.deepEqual(placeSaveButton({ lines, point: { x: 300, y: 210 }, ...screen }), { left: 308, top: 226 });
  // Released past the end of the last line: it stays next to the words.
  assert.deepEqual(placeSaveButton({ lines, point: { x: 900, y: 240 }, ...screen }), { left: 288, top: 250 });
  // No mouse (a selection made with the keyboard): the end of the last line.
  assert.deepEqual(placeSaveButton({ lines, ...screen }), { left: 288, top: 250 });
});

test('the save button stays on screen', () => {
  // At the bottom of the screen it goes above the line.
  const low = placeSaveButton({ lines: [box(100, 770, 80)], point: { x: 140, y: 780 }, ...screen });
  assert.deepEqual(low, { left: 148, top: 770 - SIZE - 6 });
  // At the right edge it moves left, and under a toolbar it moves down.
  const edge = placeSaveButton({ lines: [box(1200, 10, 78)], point: { x: 1275, y: 20 }, ...screen, minTop: 60 });
  assert.deepEqual(edge, { left: 1280 - SIZE - 8, top: 60 });
  // Empty boxes are ignored, and with none at all the button still gets a place on screen.
  assert.deepEqual(placeSaveButton({ lines: [box(0, 0, 0, 0), box(50, 100, 60)], ...screen }), { left: 118, top: 126 });
  const none = placeSaveButton({ lines: [], ...screen });
  assert.ok(none.left > 0 && none.top > 0);
});
