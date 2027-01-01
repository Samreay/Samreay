import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const project = 'cosmic-coding-analytics';
const location = 'australia-southeast1';
const artists = JSON.parse(await readFile(new URL('./artists.json', import.meta.url), 'utf8'));

async function query() {
  const token = process.env.BIGQUERY_TOKEN;
  assert(token, 'Expected a short-lived BigQuery access token');
  const sql = await readFile(new URL('./sessions.sql', import.meta.url), 'utf8');
  const endpoint = `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries`;
  async function request(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(90000),
    });
    const result = await response.json();
    if (!response.ok) throw Error(`BigQuery ${response.status}: ${result.error?.message}`);
    return result;
  }

  let page = await request(endpoint, {
    method: 'POST',
    body: JSON.stringify({
      query: sql,
      location,
      useLegacySql: false,
      maximumBytesBilled: '1073741824',
      timeoutMs: 30000,
    }),
  });
  const job = page.jobReference.jobId;
  const rows = [];
  let fields;
  while (true) {
    if (page.jobComplete) {
      fields ??= page.schema.fields.map((f) => f.name);
      for (const row of page.rows ?? []) {
        rows.push(Object.fromEntries(row.f.map(({ v }, i) => [fields[i], v])));
      }
      if (!page.pageToken) break;
    } else await wait(1500);
    const params = new URLSearchParams({ location, timeoutMs: '30000' });
    if (page.pageToken) params.set('pageToken', page.pageToken);
    page = await request(`${endpoint}/${encodeURIComponent(job)}?${params}`);
  }
  assert.equal(rows.length, Number(page.totalRows), 'Incomplete query result');
  console.log('BigQuery processed', page.totalBytesProcessed, 'bytes');
  return rows;
}

// Only the fields used by the public visualisation can cross this boundary.
const columns = {
  page_view: ['title', 'home_tracked', 'review_words', 'map_tracking'],
  flowchart_map_pan: [],
  flowchart_map_stop: ['map_node'],
  flowchart_step: ['question', 'answer', 'step', 'next_question'],
  quiz_start: ['question', 'step'],
  quiz_restart: ['question', 'step'],
  quiz_back: ['question', 'step'],
  quiz_complete: ['book', 'step'],
  quiz_result_click: ['book', 'placement'],
  review_discovery: ['book', 'discovery_source', 'placement'],
  review_outbound_click: ['book', 'platform', 'position'],
  review_button_view: ['book', 'platform', 'position'],
  review_reading: ['active_seconds'],
  review_engaged_click: ['book', 'platform', 'position'],
  artist_outbound_click: ['artist_id', 'artist_name', 'artist_platform'],
  home_book_click: ['home_book_title', 'book_volume'],
  review_engaged: [],
  review_interaction: [],
  review_halfway: [],
  review_end_view: [],
};

function publicSession(row) {
  const { day, device, channel } = row;
  const browser_no = Number(row.browser_no);
  assert(/^20\d{6}$/.test(day) && Number.isSafeInteger(browser_no) && browser_no > 0);
  assert(typeof device === 'string' && typeof channel === 'string' && /^(true|false)$/i.test(row.engaged));
  const events = typeof row.journey === 'string' ? JSON.parse(row.journey) : row.journey;
  assert(events.length > 0 && events.length === Number(row.events), 'Incomplete session');
  const tagged = events.some((e) => e.event === 'artist_outbound_click'),
    seen = new Set(),
    journey = [];
  for (const e of events) {
    assert(typeof e.event === 'string' && Number.isFinite(e.ms) && e.ms >= 0);
    const path = /^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/i.test(e.path) ? e.path : '/unknown/';
    // Old Artist Corner events contain URLs. Resolve those locally and never export the URLs.
    if (!tagged && e.event === 'click' && /^\/artists\/?$/.test(path) && e.destination) {
      const key = e.destination.replace(/^www\./, '').replace(/\/+$/, '');
      if (!Object.hasOwn(artists, key) || !artists[key] || seen.has(e.ms + '|' + key)) continue;
      seen.add(e.ms + '|' + key);
      const [artist_id, artist_name, artist_platform] = artists[key];
      journey.push({
        ms: e.ms,
        event: 'artist_outbound_click',
        path,
        artist_id,
        artist_name,
        artist_platform,
        legacy: true,
      });
      continue;
    }
    if (!Object.hasOwn(columns, e.event)) continue;
    const item = { ms: e.ms, event: e.event, path };
    if (Number.isSafeInteger(e.doc) && e.doc > 0) item.doc = e.doc;
    for (const k of columns[e.event]) {
      if (e[k] == null) continue;
      assert(['number', 'string', 'boolean'].includes(typeof e[k]));
      item[k] = e[k];
    }
    journey.push(item);
  }
  // Retain sessions without a mapped action in the session denominator.
  if (!journey.length) journey.push({ ms: 0, event: 'session_start' });
  const score = Number(row.score);
  const reasons = JSON.parse(row.reasons);
  const raw_views = Number(row.raw_views);
  assert(Number.isSafeInteger(score) && score >= 0);
  assert(Array.isArray(reasons) && reasons.every((key) => /^[a-z_]+$/.test(key)));
  assert(Number.isSafeInteger(raw_views) && raw_views >= journey.filter((e) => e.event === 'page_view').length);
  return {
    score,
    reasons,
    raw_views,
    day,
    browser_no,
    device,
    channel,
    engaged: String(row.engaged).toLowerCase() === 'true',
    events: journey.length,
    journey,
  };
}

export async function publish(rows, dir) {
  assert(rows.length, 'No sessions returned');
  const months = new Map();
  for (const row of rows) {
    const session = publicSession(row);
    const month = session.day.slice(0, 4) + '-' + session.day.slice(4, 6);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(session);
  }
  const output = new Map(),
    files = [];
  for (const month of [...months.keys()].sort()) {
    const sessions = months.get(month);
    const body = '[\n' + sessions.map((s) => JSON.stringify(s)).join(',\n') + '\n]\n';
    const digest = createHash('sha256').update(body).digest('hex');
    output.set(month + '.json', body);
    files.push({ month, sessions: sessions.length, from: sessions[0].day, through: sessions.at(-1).day, digest });
  }
  const index = resolve(dir, 'manifest.json');
  const previous = await readFile(index, 'utf8')
    .then(JSON.parse)
    .catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  for (const prior of previous?.files ?? []) {
    const next = files.find((f) => f.month === prior.month);
    assert(next && next.through >= prior.through, 'Missing previously published dates');
    if (next.digest === prior.digest) continue;
    const published = JSON.parse(await readFile(resolve(dir, prior.month + '.json'), 'utf8'));
    const days = new Set(months.get(prior.month).map((row) => row.day));
    assert(
      published.every((row) => days.has(row.day)),
      'Missing previously published dates'
    );
  }
  if (JSON.stringify(previous?.files) === JSON.stringify(files)) {
    console.log('No changes in GA4 data.');
    return;
  }
  await mkdir(dir, { recursive: true });
  for (const [name, content] of output) await writeFile(resolve(dir, name), content);
  await writeFile(index, JSON.stringify({ updated: new Date().toISOString(), files }, null, 2) + '\n');
  console.log(`Prepared ${rows.length} sessions across ${files.length} months through ${files.at(-1).through}`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await publish(await query(), resolve('astro-public/analytics/data'));
}
