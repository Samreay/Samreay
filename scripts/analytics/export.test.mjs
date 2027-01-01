import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publish } from './export.mjs';

const session = (day, events) => ({
  day,
  browser_no: '12',
  raw_views: String(events.filter((e) => e.event === 'page_view').length),
  reasons: '[]',
  score: '0',
  device: 'desktop',
  channel: 'Direct',
  engaged: 'true',
  events: String(events.length),
  journey: JSON.stringify(events),
});
const view = { ms: 0, event: 'page_view', path: '/', home_tracked: true };
async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'analytics-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('groups sessions by month, omits private or unknown fields and leaves unchanged files alone', async (t) => {
  const dir = await directory(t);
  const first = session('20261231', [
    { ...view, user_pseudo_id: 'private', destination: 'private', title: null },
    { ms: 10, event: 'home_book_click', home_book_title: 'Sovereign', book_volume: 6, path: '/' },
  ]);
  const second = session('20270101', [{ ...view, path: '/blogs/?secret=private' }]);
  const snapshot = () => readFile(join(dir, 'manifest.json'), 'utf8');
  await publish([first, second], dir);
  const original = await snapshot();
  assert.equal(JSON.parse(original).files[0].from, first.day);
  assert.deepEqual(
    JSON.parse(original).files.map((m) => m.month),
    ['2026-12', '2027-01']
  );
  for (const month of ['2026-12', '2027-01']) {
    const text = await readFile(join(dir, month + '.json'), 'utf8');
    assert(!text.includes('private'));
    const [row] = JSON.parse(text);
    assert.equal(row.browser_no, 12);
    if (month === '2026-12') {
      assert.deepEqual(row.journey[0], view);
      assert.equal(row.journey[1].home_book_title, 'Sovereign');
    }
  }
  await publish([first, second], dir);
  assert.equal(await snapshot(), original);
  await assert.rejects(publish([], dir));
  await assert.rejects(publish([first], dir));
  await assert.rejects(publish([first, { ...second, events: 2 }], dir));
  assert.equal(await snapshot(), original);
  await publish([first, first, second], dir);
  const updated = JSON.parse(await snapshot());
  assert.equal(updated.files[0].sessions, 2);
  assert.deepEqual(updated.files[1], JSON.parse(original).files[1]);
});

test('maps historical artist links without double counting or exporting raw destinations', async (t) => {
  const dir = await directory(t);
  const click = { event: 'click', path: '/artists/', ms: 10, destination: 'aamcconnell.com/' };
  const tagged = {
    event: 'artist_outbound_click',
    path: '/artists/',
    ms: 11,
    artist_name: 'Aaron McConnel',
    artist_id: 'aaron-mcconnel',
    artist_platform: 'website',
  };
  await publish(
    [
      session('20261221', [click, click, { ...click, destination: 'baconstrap.carbonmade.com/' }]),
      session('20261222', [click, tagged]),
    ],
    dir
  );
  const raw = await readFile(join(dir, '2026-12.json'), 'utf8');
  assert(!raw.includes('aamcconnell.com'));
  const [old, current] = JSON.parse(raw);
  assert.equal(old.events, 1);
  assert.equal(old.journey[0].legacy, true);
  assert.deepEqual(current.journey, [tagged]);
});

test('retains flagged sessions, discovery and quiz context without raw identifiers', async (t) => {
  const dir = await directory(t);
  const path = '/reviews/flowchart/';
  const events = [
    { event: 'page_view', map_tracking: 1 },
    { event: 'flowchart_map_pan' },
    { event: 'flowchart_map_stop', map_node: 'd_will_you_die' },
    { event: 'quiz_start', question: 'd_start', step: 1 },
    { event: 'flowchart_step', question: 'd_start', next_question: 'd_next', answer: 'Yes', step: 1 },
    { event: 'quiz_back', question: 'd_start', step: 1 },
    { event: 'quiz_restart', question: 'd_start', step: 1 },
    { event: 'quiz_complete', book: 'gifted', step: 1 },
    { event: 'quiz_result_click', book: 'gifted', placement: 'cover' },
    { event: 'review_discovery', book: 'gifted', discovery_source: 'flowchart_quiz', placement: 'cover' },
  ].map((e, ms) => ({ ...e, ms, path, doc: 1 }));
  const row = session(
    '20261221',
    events.map((e) => ({ ...e, batch_page_id: 1234567, secret: 'private' }))
  );
  await publish([{ ...row, score: '3', reasons: '["quiz_loops"]', raw_views: '12' }], dir);
  const [out] = JSON.parse(await readFile(join(dir, '2026-12.json'), 'utf8'));
  assert.deepEqual(out.journey, events);
  assert.equal(out.raw_views, 12);
  assert.equal(out.score, 3);
  assert.deepEqual(out.reasons, ['quiz_loops']);
});

test('exports review measurements without raw page identifiers or link URLs', async (t) => {
  const dir = await directory(t);
  const events = [
    { event: 'page_view', review_words: 580 },
    { event: 'review_button_view', book: 'gifted', platform: 'amazon', position: 'summary' },
    { event: 'review_reading', active_seconds: 15 },
  ].map((e, ms) => ({ ...e, doc: 2, ms, path: '/reviews/gifted/' }));
  await publish(
    [
      session(
        '20261222',
        events.map((e) => ({ ...e, batch_page_id: 123, link_url: 'private' }))
      ),
    ],
    dir
  );
  const [out] = JSON.parse(await readFile(join(dir, '2026-12.json'), 'utf8'));
  assert.deepEqual(out.journey, events);
});
