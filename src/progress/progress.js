/*
 * The progress page: streak, words saved per week, reviews per day, the reviews coming up, words
 * by CEFR level and where the words came from. Everything is read from the copy of the sheet and
 * the review history that LingoLens keeps in this browser, so the page works offline. The history
 * also holds the answers given on the learner's other computers (src/lib/progress-sync.js).
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/vocab-cache.js';
import '../shared/cefr-data.js';
import '../shared/levels.js';
import { h, send } from '../ui/dom.js';
import { countToday, isLeech, queueOptions, todayStr } from '../shared/srs.js';
import { RETENTION_MIN, activeDays, forecast, retention, reviewsPerDay, statusCounts, streaks, topSources, wordsByLevel, wordsPerWeek, LEVEL_ORDER } from '../shared/progress.js';

const $ = (id) => document.getElementById(id);
const plural = (n, word, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(day) {
  const [y, m, d] = day.split('-').map(Number);
  return { date: new Date(y, m - 1, d), m, d };
}
const shortDate = (day) => `${parts(day).d} ${MONTHS[parts(day).m - 1]}`;
const weekdayDate = (day) => `${WEEKDAYS[parts(day).date.getDay()]} ${shortDate(day)}`;

/** Clean ticks for the y axis (1, 2 or 5 times a power of ten), with the top above the tallest column so its label fits. */
function niceTicks(max) {
  if (max <= 0) return [0, 1];
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((f) => f * power).find((s) => s >= rough && s >= 1) || Math.max(1, power * 10);
  const ticks = [];
  for (let v = 0; ticks.length < 2 || ticks[ticks.length - 1] <= max; v += step) ticks.push(v);
  return ticks;
}

/* ---------- tooltip ---------- */

const tooltip = $('tooltip');
function showTip(target, value, label) {
  tooltip.replaceChildren(h('strong', null, value), label);
  const rect = target.getBoundingClientRect();
  tooltip.style.left = `${Math.min(Math.max(rect.left + rect.width / 2, 80), innerWidth - 80)}px`;
  tooltip.style.top = `${rect.top + rect.height - (target.querySelector('.bar')?.offsetHeight || 0)}px`;
  tooltip.hidden = false;
}
const hideTip = () => (tooltip.hidden = true);
window.addEventListener('scroll', hideTip, { passive: true });

/* ---------- charts ---------- */

function tableView(headers, rows) {
  return h(
    'details',
    { class: 'table-view' },
    h('summary', null, 'Show as a table'),
    h('table', null, h('thead', null, h('tr', null, headers.map((text) => h('th', null, text)))), h('tbody', null, rows.map((row) => h('tr', null, row.map((cell, i) => h('td', { class: i ? 'num' : null }, cell))))))
  );
}

/**
 * A single series column chart. rows: [{ label, value, tip }]. Only every `labelEvery`th x label is
 * shown. The last column carries its value on its cap; the tooltip and the table carry the rest.
 */
function columnChart(rows, { labelEvery = 1, valueName, capLast = true } = {}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const yAxis = h('div', { class: 'y-axis', 'aria-hidden': 'true' }, ticks.map((t) => h('span', { style: `bottom: ${(t / top) * 100}%` }, t.toLocaleString())));
  const plot = h('div', { class: 'plot' }, ticks.slice(1).map((t) => h('div', { class: 'gridline', style: `bottom: ${(t / top) * 100}%` })));
  const columns = h('div', { class: 'columns' });
  rows.forEach((row, i) => {
    const height = (row.value / top) * 100;
    const text = `${plural(row.value, valueName.one, valueName.many)}`;
    const slot = h('div', { class: 'slot', tabindex: '0', role: 'img', 'aria-label': `${row.tip}: ${text}` }, row.value > 0 ? h('div', { class: 'bar', style: `height: ${height}%` }) : null);
    if (capLast && i === rows.length - 1 && row.value > 0) slot.append(h('span', { class: 'cap', style: `bottom: ${height}%` }, row.value.toLocaleString()));
    const show = () => showTip(slot, text, row.tip);
    slot.addEventListener('pointerenter', show);
    slot.addEventListener('focus', show);
    slot.addEventListener('pointerleave', hideTip);
    slot.addEventListener('blur', hideTip);
    columns.append(slot);
  });
  plot.append(columns);
  const xAxis = h('div', { class: 'x-axis', 'aria-hidden': 'true' }, rows.map((row, i) => h('span', null, i % labelEvery === 0 || i === rows.length - 1 ? row.label : '')));
  return h('div', { class: 'chart' }, yAxis, plot, xAxis);
}

function horizontalBars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return h(
    'div',
    { class: 'hbars' },
    rows.map((row) => [
      h('div', { class: 'hbar-label', title: row.label }, row.label),
      h('div', { class: 'hbar-track' }, h('div', { class: 'hbar', style: `width: calc((100% - 48px) * ${row.count / max})` }), h('span', { class: 'hbar-value' }, row.count.toLocaleString())),
    ])
  );
}

const WORDS = { one: 'word', many: 'words' };
const REVIEWS = { one: 'review', many: 'reviews' };

/* ---------- the page ---------- */

async function render() {
  const [vocab, { reviewHistory = {}, reviewLog, progressSync }, { settings }] = await Promise.all([globalThis.LVVocab.read(), chrome.storage.local.get(['reviewHistory', 'reviewLog', 'progressSync']), chrome.storage.sync.get('settings')]);
  const entries = vocab?.entries || [];
  const today = todayStr();

  $('notice').hidden = !!vocab;
  if (!vocab) $('notice').textContent = 'Sign in and choose your vocabulary sheet in the LingoLens popup to see your progress here.';

  // Summary
  const streak = streaks(activeDays(entries, reviewHistory), today);
  $('streak').textContent = plural(streak.current, 'day');
  $('streak-note').textContent = streak.current && !streak.practisedToday ? 'Review, practise or save a word today to keep it going' : `Best: ${plural(streak.best, 'day')}`;
  const counts = statusCounts(entries);
  $('total').textContent = counts.total.toLocaleString();
  $('total-note').textContent = `${counts.learning.toLocaleString()} learning, ${counts.known.toLocaleString()} known, ${counts.fresh.toLocaleString()} new`;
  const days = reviewsPerDay(reviewHistory, today, 30);
  const lastWeek = days.slice(-7).reduce((n, d) => n + d.reviewed, 0);
  const previousWeek = days.slice(-14, -7).reduce((n, d) => n + d.reviewed, 0);
  $('week-reviews').textContent = lastWeek.toLocaleString();
  $('week-note').textContent = `${previousWeek.toLocaleString()} in the 7 days before`;
  const upcoming = forecast(entries, today, 7);
  // The same numbers as the popup and the toolbar: new words already started today are not counted again.
  const current = { ...globalThis.LV.DEFAULT_SETTINGS, ...(settings || {}) };
  const newLeft = countToday(entries, queueOptions(current, reviewLog?.date === today ? reviewLog : null, today)).fresh;
  $('due-today').textContent = upcoming[0].count.toLocaleString();
  $('due-note').textContent = newLeft ? `Plus ${plural(newLeft, 'new word')}` : counts.fresh ? 'No more new words today' : 'No new words waiting';

  // How well learned words are remembered, and the words that keep being forgotten
  const kept = retention(reviewHistory, today, 30);
  const hard = entries.filter(isLeech).length;
  $('retention').textContent = kept.rate == null ? 'No data yet' : `${kept.rate}%`;
  $('retention').classList.toggle('quiet', kept.rate == null);
  const keptNote = kept.rate == null ? `After ${RETENTION_MIN} reviews of learned words` : `${kept.remembered.toLocaleString()} of ${plural(kept.tested, 'review')} in 30 days`;
  $('retention-note').replaceChildren(keptNote, ...(hard ? ['. ', h('a', { href: '../words/words.html?status=hard' }, plural(hard, 'hard word'))] : []));

  // Words saved per week
  const weeks = wordsPerWeek(entries, today, 12);
  $('chart-weeks').replaceChildren(
    columnChart(
      weeks.map((w) => ({ label: shortDate(w.week), value: w.count, tip: `Week of ${shortDate(w.week)}` })),
      { labelEvery: 3, valueName: WORDS }
    ),
    tableView(['Week of', 'Words saved'], weeks.map((w) => [shortDate(w.week), w.count.toLocaleString()]))
  );

  // Reviews per day
  $('chart-reviews').replaceChildren(
    columnChart(
      days.map((d) => ({ label: shortDate(d.day), value: d.reviewed, tip: weekdayDate(d.day) })),
      { labelEvery: 7, valueName: REVIEWS }
    ),
    tableView(['Day', 'Reviews', 'New words started'], days.map((d) => [weekdayDate(d.day), d.reviewed.toLocaleString(), d.fresh.toLocaleString()]))
  );

  const syncedAt = current.syncProgress && progressSync?.syncedAt ? new Date(progressSync.syncedAt) : null;
  $('sync-note').textContent = syncedAt ? `They include your other computers, as of ${syncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${todayStr(syncedAt) === today ? '' : ` on ${shortDate(todayStr(syncedAt))}`}.` : '';

  // Coming up
  $('chart-forecast').replaceChildren(
    columnChart(
      upcoming.map((d, i) => ({ label: i === 0 ? 'Today' : WEEKDAYS[parts(d.day).date.getDay()], value: d.count, tip: i === 0 ? `Today, ${shortDate(d.day)}` : weekdayDate(d.day) })),
      { valueName: WORDS, capLast: false }
    ),
    tableView(['Day', 'Words due'], upcoming.map((d, i) => [i === 0 ? 'Today' : weekdayDate(d.day), d.count.toLocaleString()]))
  );

  // By level
  const levels = wordsByLevel(entries, (word) => globalThis.LVLevels.levelOf(word));
  const levelRows = [...LEVEL_ORDER, 'other'].map((level) => ({ label: level === 'other' ? 'Other' : level, value: levels[level], tip: level === 'other' ? 'Phrases and other words' : `${level} words` }));
  $('chart-levels').replaceChildren(
    columnChart(levelRows, { valueName: WORDS, capLast: false }),
    tableView(['Level', 'Words'], levelRows.map((r) => [r.label, r.value.toLocaleString()]))
  );

  // Sources
  const sources = topSources(entries, 8);
  $('chart-sources').replaceChildren(sources.length ? horizontalBars(sources) : h('p', { class: 'empty' }, 'Your saved words will show where they came from here.'));
}

$('start-review').addEventListener('click', () => send('OPEN_REVIEW').catch(() => {}));
chrome.storage.onChanged.addListener((changes, area) => {
  if (globalThis.LVVocab.touches(changes, area) || (area === 'local' && (changes.reviewHistory || changes.progressSync)) || (area === 'sync' && changes.settings)) render();
});
render();
// Answers given on other computers come from the sheet. The page is drawn again when they change the history.
send('SYNC_PROGRESS', { maxAgeMs: 60_000 }).catch(() => {});
