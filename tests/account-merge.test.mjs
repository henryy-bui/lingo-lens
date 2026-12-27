import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GONE_DAYS, joinRecords, makeState, noteChanges, readState, signature } from '../src/shared/account-merge.js';

const DAY = 24 * 60 * 60 * 1000;
const records = (object) => new Map(Object.entries(object));

/** One computer: what it stores and what it saw last. sync() joins it with the file in Drive and returns the new file. */
function computer(stored = {}) {
  const me = { stored: { ...stored }, seen: {}, ready: false };
  me.sync = (remote, now) => {
    const local = records(me.stored);
    const noted = noteChanges(me.seen, local, now, { first: !me.ready });
    const joined = joinRecords(noted.seen, local, readState(makeState(remote)), now);
    for (const { name, value, gone } of joined.apply) gone ? delete me.stored[name] : (me.stored[name] = value);
    Object.assign(me, { seen: joined.seen, ready: true, sent: joined.send, changed: noted.changed });
    return joined.items;
  };
  return me;
}

test('the fingerprint of a value does not depend on the order of its names', () => {
  assert.equal(signature({ a: 1, b: [1, { x: 1, y: 2 }] }), signature({ b: [1, { y: 2, x: 1 }], a: 1 }));
  assert.notEqual(signature({ a: 1 }), signature({ a: 2 }));
  assert.notEqual(signature('1'), signature(1));
  assert.equal(signature({ a: 1, b: undefined }), signature({ a: 1 }));
});

test('a damaged file, or one from something else, holds no records', () => {
  assert.deepEqual(readState(null), {});
  assert.deepEqual(readState({ format: 'other', version: 1, items: { a: { at: 1, value: 1 } } }), {});
  assert.deepEqual(readState(makeState({ a: { at: 5, value: 'x' }, b: { at: 0, value: 'x' }, c: { at: 6, gone: true }, d: null })), { a: { at: 5, value: 'x' }, c: { at: 6, gone: true } });
});

test('what one computer has reaches the other, and the change made last is kept', () => {
  const desk = computer({ 'book:1': { title: 'Emma', page: 1 } });
  const lap = computer();
  let drive = desk.sync({}, 1000);
  assert.deepEqual(drive, { 'book:1': { at: 1000, value: { title: 'Emma', page: 1 } } });
  drive = lap.sync(drive, 2000);
  assert.deepEqual(lap.stored, desk.stored);
  assert.equal(lap.sent, false, 'nothing new to write');

  lap.stored['book:1'] = { title: 'Emma', page: 40 };
  drive = lap.sync(drive, 3000);
  desk.stored['book:1'] = { title: 'Emma', page: 7 }; // changed before it heard of page 40, but later
  drive = desk.sync(drive, 4000);
  drive = lap.sync(drive, 5000);
  assert.equal(lap.stored['book:1'].page, 7);
  assert.equal(desk.stored['book:1'].page, 7);

  desk.sync(drive, 6000);
  assert.equal(desk.changed, false);
  assert.equal(desk.sent, false, 'a sync without changes writes nothing');
});

test('what a new computer had before its first sync gives way to the account, and joins it when the account has none', () => {
  const desk = computer({ 'set:voice': 'en-GB' });
  let drive = desk.sync({}, 1000);
  const lap = computer({ 'set:voice': 'en-US', 'text:9': 'only here' });
  drive = lap.sync(drive, 2000);
  assert.equal(lap.stored['set:voice'], 'en-GB', 'the setting of the account is kept, although this computer synced later');
  assert.deepEqual(drive['text:9'], { at: 2000, value: 'only here' });
  desk.sync(drive, 3000);
  assert.equal(desk.stored['text:9'], 'only here');
});

test('a removed record is removed everywhere, and comes back when it is added again later', () => {
  const desk = computer({ 'book:1': 'a' });
  const lap = computer();
  let drive = lap.sync(desk.sync({}, 1000), 2000);
  drive = lap.sync(drive, 2500); // the sync that follows every change, in which the laptop sees the book
  delete lap.stored['book:1'];
  drive = lap.sync(drive, 3000);
  assert.deepEqual(drive['book:1'], { at: 3000, gone: true });
  drive = desk.sync(drive, 4000);
  assert.equal('book:1' in desk.stored, false);

  desk.stored['book:1'] = 'a'; // Undo
  drive = desk.sync(drive, 5000);
  lap.sync(drive, 6000);
  assert.equal(lap.stored['book:1'], 'a');
});

test('a change beats a removal made earlier, and a removal beats a change made earlier', () => {
  const desk = computer({ 'book:1': 'a' });
  const lap = computer();
  let drive = lap.sync(desk.sync({}, 1000), 2000);
  drive = lap.sync(drive, 2500);
  delete lap.stored['book:1'];
  const fromLap = lap.sync(drive, 3000);
  desk.stored['book:1'] = 'b';
  drive = desk.sync(fromLap, 4000);
  assert.equal(desk.stored['book:1'], 'b');
  drive = lap.sync(drive, 5000);
  assert.equal(lap.stored['book:1'], 'b');

  drive = lap.sync(drive, 5500);
  lap.stored['book:1'] = 'c';
  const older = lap.sync(drive, 6000);
  delete desk.stored['book:1'];
  drive = desk.sync(drive, 7000); // has not heard of "c" yet
  drive = desk.sync({ ...older, ...drive }, 7500);
  assert.equal('book:1' in desk.stored, false);
  lap.sync(drive, 8000);
  assert.equal('book:1' in lap.stored, false);
});

test('a record that was lost before this computer saw it comes back, and is not removed everywhere', () => {
  const desk = computer({ 'book:1': 'a' });
  const lap = computer();
  let drive = desk.sync({}, 1000);
  drive = lap.sync(drive, 2000);
  delete lap.stored['book:1']; // a page wrote its older list over the new one, in the same moment
  drive = lap.sync(drive, 3000);
  assert.equal(lap.stored['book:1'], 'a');
  assert.deepEqual(drive['book:1'], { at: 1000, value: 'a' });

  drive = lap.sync(drive, 4000); // now it was seen here
  delete lap.stored['book:1'];
  drive = lap.sync(drive, 5000);
  assert.deepEqual(drive['book:1'], { at: 5000, gone: true }, 'removed by the learner');
});

test('two computers that changed a record in the same moment agree on one', () => {
  const desk = computer({ 'one:x': 'desk' });
  const lap = computer({ 'one:x': 'lap' });
  const fromDesk = desk.sync({}, 1000);
  const fromLap = lap.sync({}, 1000);
  desk.sync(fromLap, 2000);
  lap.sync(fromDesk, 2000);
  assert.equal(desk.stored['one:x'], lap.stored['one:x']);
});

test('a removal is forgotten after half a year', () => {
  const desk = computer({ 'book:1': 'a', 'book:2': 'b' });
  let drive = desk.sync({}, 1000);
  delete desk.stored['book:1'];
  drive = desk.sync(drive, 2000);
  drive = desk.sync(drive, 2000 + (GONE_DAYS + 1) * DAY);
  assert.deepEqual(Object.keys(drive), ['book:2']);
  assert.equal(desk.sent, true);
  assert.deepEqual(Object.keys(desk.seen), ['book:2']);
});
