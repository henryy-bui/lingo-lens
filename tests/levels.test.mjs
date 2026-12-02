import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/common.js';
import '../src/shared/cefr-data.js';
import '../src/shared/levels.js';

const { levelOf, levelMarks, describeLevel } = globalThis.LVLevels;

test('listed words have their CEFR level, and their forms share it', () => {
  assert.equal(levelOf('house'), 'A1');
  assert.equal(levelOf('abandon'), 'B1');
  assert.equal(levelOf('abandoned'), 'B1', 'a form takes the easier level of its base word, not the B2 adjective');
  assert.ok(['A1', 'A2'].includes(levelOf('trying')), 'the C2 adjective "trying" is nearly always a form of the verb "try"');
  assert.equal(levelOf('ran'), 'A1', 'irregular forms come from the word forms in common.js');
  assert.equal(levelOf('abandons'), 'B1');
  assert.equal(levelOf('Abandoning'), 'B1');
  assert.equal(levelOf('aberrations'), 'C2');
  assert.equal(levelOf("company's"), levelOf('company'));
  assert.equal(levelOf('zzzz'), '');
});

test('marks cover the chosen level and harder, and skip names in a sentence', () => {
  const text = 'They decided to abandon the aberration near Abandon Street.';
  const marks = levelMarks(text, 'B1').map((m) => [text.slice(m.start, m.end), m.level]);
  assert.deepEqual(marks, [
    ['decided', levelOf('decide')],
    ['abandon', 'B1'],
    ['aberration', 'C2'],
  ].filter(([, level]) => ['B1', 'B2', 'C1', 'C2'].includes(level)));
  assert.deepEqual(levelMarks(text, 'C2').map((m) => text.slice(m.start, m.end)), ['aberration']);
  assert.deepEqual(levelMarks(text, ''), []);
});

test('a capital letter at the start of a sentence is not a name', () => {
  const text = 'Aberrations happen. Aberrations are rare.';
  assert.equal(levelMarks(text, 'C1').length, 2);
});

test('levels have a plain description for tooltips', () => {
  assert.equal(describeLevel('C1'), 'C1 word (advanced)');
  assert.equal(describeLevel('X'), '');
});
