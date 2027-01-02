import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { discoverySummary } from '../../astro-public/analytics/discovery.js';
import { firstChoiceTree, mapVisits } from '../../astro-public/analytics/flowchart.js';
import { measuredLoads, measurements } from '../../astro-public/analytics/reviews.js';
import { periodFor } from '../../astro-public/analytics/period.js';

test('date presets include the last exported day across year and leap-day boundaries', () => {
  const select = (through, range) =>
    periodFor([{ month: '2023-12', from: '20231210', through }], new URLSearchParams({ range }));
  assert.equal(select('20240104', '7d').from, '20231229');
  assert.equal(select('20240301', '30d').from, '20240201');
  assert.equal(select('20240301', '7d').from, '20240224');
  assert.equal(select('20231211', '30d').from, '20231210');
  assert.equal(select('20240301', 'all').from, '20231210');
});

// Serve the static files and two tiny, overlapping monthly cohorts without contacting the live site.
async function openDashboard(t, query = '', additionalEvents = () => [], additionalJourneys = () => []) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1369, height: 930 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(6500);
  const base = 'https://cosmiccoding.com.au/analytics/';
  const root = new URL('../../astro-public/analytics/', import.meta.url);
  const months = new Map();
  const digest = (body) => createHash('sha256').update(body).digest('hex');
  const files = ['2026-12', '2027-01'].map((month) => {
    const path = '/reviews/gifted/';
    const journey = [
      { ms: 0, event: 'page_view', path: '/', home_tracked: true },
      { ms: 20, event: 'home_book_click', path: '/', home_book_title: 'Sovereign', book_volume: 6 },
      { ms: 22, event: 'quiz_start', question: 'd_start', doc: 2 },
      { ms: 23, event: 'flowchart_step', question: 'd_start', answer: 'Yes', step: 1, doc: 2 },
      { ms: 24, event: 'quiz_complete', book: 'gifted', doc: 2 },
      { ms: 25, event: 'quiz_result_click', book: 'gifted', doc: 2 },
      {
        ms: 26,
        event: 'review_discovery',
        book: 'gifted',
        discovery_source: 'flowchart_quiz',
        placement: 'cover',
        doc: 2,
      },
      { ms: 30, event: 'page_view', path, doc: 3, ...(month === '2027-01' && { review_words: 200 }) },
      { ms: 31, event: 'review_button_view', path, doc: 3, platform: 'amazon', position: 'summary' },
      { ms: 32, event: 'review_reading', path, doc: 3, active_seconds: 12 },
      { ms: 33, event: 'review_button_view', path, doc: 3, platform: 'amazon', position: 'after_review' },
      { ms: 40, doc: 3, event: 'review_outbound_click', path, book: 'gifted', platform: 'amazon', position: 'summary' },
      { ms: 50, event: 'page_view', path: '/artists/' },
      {
        ms: 65,
        event: 'artist_outbound_click',
        path: '/artists/',
        artist_id: 'test',
        artist_name: 'Test Artist',
        artist_platform: 'website',
      },
      ...additionalEvents(month),
    ];
    const day = month.replace('-', '') + '25';
    const flagged = month === '2027-01';
    const session = {
      day,
      browser_no: 7,
      device: 'mobile',
      channel: 'Direct',
      engaged: true,
      journey,
      raw_views: 5,
      score: flagged ? 3 : 0,
      reasons: flagged ? ['quiz_loops'] : [],
    };
    const rows = [
      session,
      ...additionalJourneys(month).map((ev, index) => ({ ...session, browser_no: 8 + index, journey: ev, raw_views: 0 })),
    ];
    const body = JSON.stringify(rows);
    months.set('data/' + month + '.json', body);
    return { month, from: day, through: day, sessions: rows.length, digest: digest(body) };
  });
  let damage = false;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    assert(url.href.startsWith(base));
    const file = url.pathname.slice('/analytics/'.length) || 'index.html';
    if (file === 'data/manifest.json') return route.fulfill({ json: { updated: '2027-01-26T10:00:00Z', files } });
    if (months.has(file))
      return route.fulfill({ body: damage ? '[]' : months.get(file), contentType: 'application/json' });
    return route.fulfill({
      body: await readFile(new URL(file, root)),
      contentType: { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' }[
        file.split('.').at(-1)
      ],
    });
  });
  await page.goto(base + query);
  await page.waitForSelector('#metrics b', { state: 'attached' });
  return {
    page,
    errors,
    damageExport: () => {
      damage = true;
    },
  };
}

test('outbound orbits follow their icons through zoom, pan and resize', async (t) => {
  const { page, errors } = await openDashboard(t, '?quality=all');
  async function checkOrbits() {
    const offsets = await page.locator('#map .node canvas').evaluateAll((surfaces) =>
      surfaces.map((surface) => {
        const icon = surface.closest('.node').querySelector('.body').getBoundingClientRect();
        const rect = surface.getBoundingClientRect();
        const ctx = surface.getContext('2d');
        const pixels = ctx.getImageData(0, 0, surface.width, surface.height);
        if (!pixels.data.some((value) => value > 0)) throw new Error('Orbit is blank');
        const { e, f } = ctx.getTransform();
        const x = rect.x + (e * rect.width) / surface.width;
        const y = rect.y + (f * rect.height) / surface.height;
        return Math.hypot(x - icon.x - icon.width / 2, y - icon.y - icon.height / 2);
      })
    );
    assert.equal(offsets.length, 3);
    for (const offset of offsets) assert.ok(offset < 0.5, 'Orbit offset in pixels: ' + offset);
  }
  await checkOrbits();
  await page.click('#plus');
  await checkOrbits();
  const map = await page.locator('#map').boundingBox();
  await page.mouse.move(map.x + 30, map.y + 30);
  await page.mouse.wheel(0, -420);
  await page.waitForFunction(() => document.querySelector('#scale').textContent !== '140%');
  await checkOrbits();
  await page.mouse.down();
  await page.mouse.move(map.x + 110, map.y + 50);
  await page.mouse.up();
  await checkOrbits();
  await page.click('#minus');
  await checkOrbits();
  await page.selectOption('#layout', 'groups');
  await page.setViewportSize({ width: 1075, height: 815 });
  await page.click('#fit');
  await checkOrbits();
  await page.click('#stop');
  assert.equal(await page.locator('#map .node canvas').count(), 0);
  assert.deepEqual(errors, []);
});

test('replay particles start in their entry node colour and blend into their outbound platform', async (t) => {
  const path = '/reviews/gifted/';
  const journey = [
    { ms: 0, event: 'page_view', path: '/reviews/flowchart/' },
    { ms: 1, event: 'page_view', path },
    { ms: 2, event: 'review_outbound_click', path, book: 'gifted', platform: 'amazon' },
  ];
  const { page, errors } = await openDashboard(t, '?range=all', () => [], (month) =>
    month === '2026-12' ? [journey] : []
  );
  await page.selectOption('#session', '2');
  await page.click('#animate');
  await page.click('#animate');

  const coloursAt = (position) =>
    page.locator('#progress').evaluate((range, value) => {
      range.value = value;
      range.dispatchEvent(new Event('input'));
      const canvas = document.querySelector('#fireflies');
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let purple = false;
      let orange = false;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 20) continue;
        const [red, green, blue] = pixels.subarray(i, i + 3);
        purple ||= blue - red > 20 && red - green > 12;
        orange ||= red - blue > 35;
      }
      return { purple, orange };
    }, position);

  assert.deepEqual(await coloursAt(120), { purple: true, orange: false });
  assert.equal((await coloursAt(885)).orange, true);
  assert.equal(await page.locator('#hits').textContent(), '0 outbound clicks');
  await page.selectOption('#multiplier', '10');
  assert.deepEqual(await coloursAt(120), { purple: true, orange: false });
  assert.deepEqual(errors, []);
});

test('traffic map draws frequent review routes and keeps hidden transitions inspectable', async (t) => {
  const home = { ms: 0, event: 'page_view', path: '/' };
  const review = (book, ms) => ({ ms, event: 'page_view', path: '/reviews/' + book + '/' });
  const click = (book, platform, ms) => ({ ms, event: 'review_outbound_click', book, platform });
  const { page, errors } = await openDashboard(t, '?quality=all&range=all', () => [], (month) => [
    [review('gifted', 0), review('cradle', 1), click('cradle', 'audible', 2)],
    ...(month === '2026-12'
      ? [
          [review('cradle', 0), review('shadow_slave', 1), click('shadow_slave', 'Patreon', 2)],
          ...Array.from({ length: 500 }, () => [home]),
        ]
      : []),
  ]);
  const wire = (name) => page.locator(`#map .edge[aria-label^="${name}"]`);
  const find = page.getByLabel('Find a node');
  assert.equal(await wire('Gifted → Cradle, 2').count(), 1);
  assert.equal(await wire('Cradle → Shadow Slave').count(), 0);
  assert.equal(await wire('Gifted → Amazon').count(), 0);
  assert.equal(await wire('Cradle → Audible').count(), 0);
  assert.equal(await find.locator('option[value="oPatreon"]').count(), 0);
  assert.deepEqual(await page.locator('#metrics .stat b').nth(3).textContent(), '9');
  assert.equal(await page.locator('#hits').textContent(), '8 outbound clicks');
  await find.selectOption('b/reviews/cradle');
  const rare = page.locator('#info .connection').filter({ hasText: 'Shadow Slave' });
  await rare.click();
  assert.equal(await page.locator('#info h2').textContent(), 'Cradle → Shadow Slave');
  await find.selectOption('oAmazon');
  await page.locator('#info .connection').filter({ hasText: 'Gifted' }).click();
  assert.equal(await page.locator('#info h2').textContent(), 'Gifted → Amazon');

  await page.locator('#session').selectOption('2');
  await page.locator('#animate').click();
  await page.locator('#animate').click();
  const scrub = (value) => page.locator('#progress').evaluate((range, position) => {
    range.value = position;
    range.dispatchEvent(new Event('input'));
  }, value);
  await scrub(760);
  assert.match(await page.locator('#playing').textContent(), /Cradle → Audible/);
  assert.equal(await page.locator('#hits').textContent(), '0 outbound clicks');
  assert.equal(await page.locator('#fireflies').evaluate((canvas) => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((value) => value > 0);
  }), true);
  await scrub(1000);
  assert.equal(await page.locator('#hits').textContent(), '1 outbound click');

  await page.locator('#stop').click();
  const platform = (name) => page.locator(`#map .node[data-kind="out"][aria-label^="${name},"] .body`);
  const amazon = await platform('Amazon').boundingBox();
  const audible = await platform('Audible').boundingBox();
  const board = await page.locator('#map').boundingBox();
  await page.mouse.move(amazon.x + amazon.width / 2, amazon.y + amazon.height / 2);
  await page.mouse.down();
  await page.mouse.move(board.x + board.width * 0.6, audible.y + audible.height / 2);
  await page.mouse.up();
  await page.locator('#physics').click();
  await page.locator('#pull').fill('0');
  await page.waitForFunction(() => !document.querySelector('#map').classList.contains('relaxing'));
  const settledAmazon = await platform('Amazon').boundingBox();
  const settledAudible = await platform('Audible').boundingBox();
  for (const outlet of [settledAmazon, settledAudible]) {
    assert.ok(outlet.x + outlet.width / 2 >= board.x + board.width * 0.8);
  }
  assert.ok(Math.abs(settledAmazon.y - settledAudible.y) > 100);
  assert.deepEqual(errors, []);
});

test('the shared reporting period updates the dashboard and deduplicates browsers across months', async (t) => {
  const { page, errors, damageExport } = await openDashboard(t, '?quality=all');
  assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
  const choose = async (preset) => {
    await page.click('#range');
    await page.click('[data-range="' + preset + '"]');
    await page.waitForFunction((value) => new URL(location.href).searchParams.get('range') === value, preset);
  };
  const custom = async (from, to) => {
    await page.click('#range');
    await page.fill('#dateFrom', from);
    await page.fill('#dateTo', to);
    await page.click('#periodPicker [type=submit]');
  };
  assert.equal(await page.locator('#rangeLabel').textContent(), 'Last 30 days');
  assert.equal(await page.locator('#stamp').textContent(), '27 Dec 2026 – 25 Jan 2027');
  assert.equal(await page.locator('#hits').textContent(), '3 outbound clicks');
  await page.click('#animate');
  await page.click('#stop');
  await page.click('#ctrTab');
  await page.waitForSelector('#ctr table');
  await choose('all');
  await page.waitForURL('**/?quality=all&range=all#ctr');
  await page.waitForSelector('#ctr table');
  assert.deepEqual(await page.locator('#ctr .stats b').allTextContents(), ['1', '1', '100%']);
  await page.click('#discoveryTab');
  assert.deepEqual(await page.locator('#sourceRows tr > *').allTextContents(), [
    'Flowchart quiz',
    '100.0%',
    '1',
    '1',
    '2',
    '2',
  ]);
  assert.deepEqual(await page.locator('#quizFunnel b').allTextContents(), ['2', '2', '2', '2']);
  await page.click('#byPlacement');
  assert.match(await page.locator('#sourceRows th').innerText(), /cover/);
  await page.click('#homeTab');
  assert.deepEqual(await page.locator('#homeRows tr:last-child td').allTextContents(), ['1', '2', '2', '100.0%']);
  await page.click('#artistsTab');
  assert.equal(await page.locator('#artistTotal td:last-child').textContent(), '2');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#mapTab');
  assert.deepEqual((await page.locator('#metrics b').allTextContents()).slice(0, 4), ['2', '1', '6', '6']);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight
    ),
    true
  );
  await choose('7d');
  assert.equal(await page.locator('#stamp').textContent(), '19 Jan 2027 – 25 Jan 2027');
  assert.equal(await page.locator('#hits').textContent(), '3 outbound clicks');
  await page.click('#artistsTab');
  await custom('2027-01-24', '2027-01-03');
  assert.equal(await page.locator('#dateTo').evaluate((field) => field.validity.customError), true);
  await page.click('#periodPicker .subtle');
  assert.equal(await page.locator('#artistTotal td:last-child').textContent(), '1');
  await custom('2026-12-25', '2027-01-25');
  assert.equal(await page.locator('#artistTotal td:last-child').textContent(), '2');
  await page.click('#homeTab');
  await custom('2026-12-25', '2026-12-25');
  assert.equal(await page.locator('#stamp').textContent(), '25 Dec 2026');
  assert.deepEqual(await page.locator('#homeRows tr:last-child td').allTextContents(), ['1', '1', '1', '100.0%']);
  await page.reload();
  await page.waitForSelector('#homeRows tr');
  assert.equal(await page.locator('#rangeLabel').textContent(), 'Custom range');
  await custom('2026-12-26', '2027-01-24');
  await page.waitForSelector('#noSessions');
  assert.deepEqual(await page.locator('#ctr .stats b').allTextContents(), ['0', '0', '—']);
  await page.click('#mapTab');
  assert.equal(await page.locator('#metrics b').first().textContent(), '0');
  await choose('30d');
  assert.equal(await page.locator('#metrics b').first().textContent(), '1');
  assert.deepEqual(errors, []);
  damageExport();
  await page.reload();
  await page.waitForSelector('#loading a');
  assert.equal(await page.locator('#metrics').isVisible(), false);
});

test('traffic map separates quiz answers and inferred stops on shared routes', async (t) => {
  const { page, errors } = await openDashboard(t, '?quality=all&range=all', (month) => {
    const path = '/reviews/flowchart/';
    const manual = month === '2027-01';
    const steps = ['d_will_you_die', 'd_system_apocalypse_or_isekai'];
    return [
      { ms: 100, event: 'page_view', path, doc: 5, map_tracking: 1 },
      { ms: 120, event: 'flowchart_map_pan', path, doc: 5 },
      ...steps.map((id, i) => ({
        ms: 150 + i, doc: 5, path,
        ...(manual
          ? { event: 'flowchart_map_stop', map_node: id }
          : { event: 'flowchart_step', question: id, answer: 'Yes', step: i + 1 }),
      })),
      { ms: 200, event: 'flowchart_map_stop', map_node: 'b_dcc', path, doc: 5 },
      { ms: 250, event: 'page_view', path: '/reviews/dungeon_crawler_carl/', doc: 6 },
    ];
  });
  assert.match(await page.locator('#mapVisits').textContent(), /2 of 2 .*0 followed/);
  const mode = page.getByLabel('Flowchart navigation');
  const question = page.locator('#map .node[aria-label^="Will you die"]');
  const route = page.locator('#map .edge[aria-label^="Will you die"]');
  const card = page.locator('#map .node[aria-label*="Dungeon Crawler Carl (map card)"]');
  const review = page.locator('#map .node[data-kind="book"][aria-label^="Dungeon Crawler Carl"]');
  const hover = async (locator) => {
    await locator.dispatchEvent('pointermove', { pointerType: 'mouse', clientX: 150, clientY: 150 });
    return page.locator('#tip').innerText();
  };
  assert.equal(await mode.inputValue(), 'combined');
  assert.equal(await card.count(), 1);
  assert.equal(await review.getAttribute('aria-label'), 'Dungeon Crawler Carl, 2');
  assert.match(await hover(question), /1 quiz answer · 1 inferred stop/);
  assert.equal(await route.count(), 2);
  const wires = await route.locator('.wire').evaluateAll((paths) =>
    paths.map((p) => ({ line: getComputedStyle(p).strokeDasharray, path: p.getAttribute('d') }))
  );
  assert.equal(wires[0].line, 'none');
  assert.notEqual(wires[1].line, 'none');
  assert.notEqual(wires[0].path, wires[1].path);
  assert.match(await hover(route.last()), /1 recorded · 1 inferred/);
  await page.selectOption('#find', 'qd_will_you_die');
  assert.match(await page.locator('#info').innerText(), /1 quiz answer · 1 inferred stop/);
  await mode.selectOption('quiz');
  assert.equal(await page.locator('#map .inferred').count(), 0);
  assert.equal(await card.count(), 0);
  assert.match(await hover(question), /1 quiz answer · 0 inferred stops/);
  await mode.selectOption('manual');
  assert.equal(await route.count(), 1);
  assert.equal(await route.locator('.wire').evaluate((p) => p.closest('.edge').classList.contains('inferred')), true);
  assert.match(await hover(question), /0 quiz answers · 1 inferred stop/);
  assert.equal(await review.count(), 1);
  await page.selectOption('#layout', 'groups');
  await page.locator('[data-fold="quiz"]').press('Enter');
  assert.match(await hover(page.locator('#map .node[data-kind="quiz"]')), /0 quiz answers · 4 inferred stops/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#filters');
  await page.click('#reset');
  assert.equal(await mode.inputValue(), 'combined');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
});

test('map conversions require a later map click on the same tracked load', () => {
  const load = { event: 'page_view', doc: 1, path: '/reviews/flowchart/', map_tracking: 1 };
  const pan = { event: 'flowchart_map_pan', doc: 1, path: '/reviews/flowchart' };
  const click = { ...pan, event: 'review_discovery', discovery_source: 'flowchart_node', placement: 'map' };
  const sessions = [
    { ev: [load, pan, pan, { ...load, doc: 2 }, click, click] },
    { ev: [load, click, pan, { ...click, doc: 2 }, { ...click, placement: 'list' }, { ...click, discovery_source: 'flowchart_quiz' }] },
    { ev: [load, click] },
    { ev: [{ ...load, map_tracking: undefined }, pan, click] },
    { ev: [load, pan, click].map((event) => ({ ...event, doc: undefined })) },
  ];
  assert.deepEqual(mapVisits(sessions), { visits: 4, dragged: 2, clicked: 1 });
});

test('the flowchart Sankey opens fitted across the viewport and respects zoom, pan and filters', async (t) => {
  const { page, errors } = await openDashboard(t, '?quality=all&range=all#flowchart', (month) => {
    const january = month === '2027-01';
    const map = { doc: 4, path: '/reviews/flowchart/' };
    return [
      { ...map, ms: 70, event: 'page_view', map_tracking: 1 },
      { ...map, ms: 80, event: 'flowchart_map_pan' },
      ...(january ? [] : [{ ...map, ms: 90, event: 'review_discovery', discovery_source: 'flowchart_node', placement: 'map', book: 'gifted' }]),
      {
        ms: 100,
        event: 'flowchart_step',
        doc: 4,
        question: 'd_will_you_die',
        answer: january ? 'No, I will survive (Numbers not required)' : 'Instant death (I want numbers)',
        step: 2,
      },
      ...(january
        ? []
        : [
            {
              ms: 120,
              event: 'flowchart_step',
              doc: 4,
              question: 'd_system_apocalypse_or_isekai',
              answer: 'System apocalypse',
              step: 3,
            },
            {
              ms: 140,
              event: 'flowchart_step',
              doc: 4,
              question: 'd_deliver_pain_via_weapons_or_ma',
              answer: 'Magic',
              step: 4,
            },
            { ms: 160, event: 'flowchart_step', doc: 4, question: 'd_opness', answer: 'From day one', step: 5 },
          ]),
    ];
  });
  assert.deepEqual(
    await page.locator('[role=tab]').evaluateAll((tabs) => tabs.slice(0, 3).map((tab) => tab.id)),
    ['mapTab', 'flowchartTab', 'ctrTab']
  );
  assert.equal(await page.locator('#choiceCount').textContent(), '1 browser answered the opening question');
  assert.match(await page.locator('#mapVisits').textContent(), /2 of 2 .*1 followed.*50\.0%/);
  const board = page.locator('#choiceBoard');
  const checkViewport = async () => {
    const sizes = await board.evaluate((svg) => ({
      board: svg.getBoundingClientRect().width,
      width: innerWidth,
      height: innerHeight,
      bottom: svg.closest('#flowchart').getBoundingClientRect().bottom,
    }));
    assert.equal(sizes.board, sizes.width);
    assert.ok(Math.abs(sizes.bottom - sizes.height) <= 1);
  };
  await checkViewport();
  const branches = board.locator('.choice-label strong');
  assert.deepEqual((await branches.allTextContents()).slice(1), [
    'Instant death (I want numbers)',
    'System apocalypse',
    'Magic',
    'From day one',
    'No next answer recorded',
  ]);
  const world = page.locator('#choiceWorld');
  await page.waitForFunction(() => document.querySelector('#choiceWorld').hasAttribute('transform'));
  const readScale = async () => parseInt(await page.locator('#choiceScale').textContent(), 10);
  const initialFit = await readScale();
  const fittedTransform = await world.getAttribute('transform');
  assert.equal(await page.locator('#choiceMinus').isDisabled(), true);
  const ribbon = board.locator('.choice-ribbon').nth(1);
  const ribbonBox = await ribbon.boundingBox();
  await ribbon.hover({ position: { x: ribbonBox.width - 4, y: ribbonBox.height / 2 } });
  const tooltip = await page.locator('#choiceTip').innerText();
  assert.match(tooltip, /System apocalypse/);
  assert.match(tooltip, /100\.0% of opening group/);
  assert.match(tooltip, /100\.0% of previous group/);
  await page.click('#choicePlus');
  assert.ok((await readScale()) > initialFit);
  const zoomed = await readScale();
  const beforePan = await world.getAttribute('transform');
  await board.press('ArrowRight');
  assert.notEqual(await world.getAttribute('transform'), beforePan);
  assert.equal(await readScale(), zoomed);

  const { x, y } = await board.boundingBox();
  const beforeDrag = await world.getAttribute('transform');
  await page.mouse.move(x + 25, y + 20);
  await page.mouse.down();
  await page.mouse.move(x + 85, y + 42, { steps: 3 });
  await page.mouse.up();
  assert.notEqual(await world.getAttribute('transform'), beforeDrag);
  await page.mouse.wheel(0, -180);
  await page.waitForFunction((zoom) => parseInt(document.querySelector('#choiceScale').textContent, 10) > zoom, zoomed);
  await page.click('#choiceFit');
  assert.equal(await world.getAttribute('transform'), fittedTransform);
  await page.click('#choiceStart');
  assert.ok((await readScale()) > initialFit);
  await page.click('#ctrTab');
  await page.click('#flowchartTab');
  await page.waitForFunction(
    (transform) => document.querySelector('#choiceWorld').getAttribute('transform') === transform,
    fittedTransform
  );

  await page.click('#range');
  await page.click('[data-range="7d"]');
  await page.waitForURL('**/?quality=all&range=7d#flowchart');
  assert.match(await page.locator('#mapVisits').textContent(), /1 of 1 .*0 followed/);
  await page.setViewportSize({ width: 390, height: 844 });
  await checkViewport();
  assert.deepEqual((await branches.allTextContents()).slice(1), [
    'No, I will survive (Numbers not required)',
    'No next answer recorded',
  ]);
  const stop = board.locator('.choice-ribbon.stopped');
  assert.equal(await stop.count(), 1);
  assert.equal(await stop.getAttribute('fill'), '#8e98b3');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.selectOption('#qualityFilter', 'human');
  assert.equal(await page.locator('#choiceEmpty').isVisible(), true);
  await page.selectOption('#qualityFilter', 'flagged');
  assert.equal(await page.locator('#choiceCount').textContent(), '1 browser answered the opening question');
  assert.equal(await board.isVisible(), true);
  assert.deepEqual(errors, []);
});

test('the Sankey switch recolours existing ribbons and continuing paths keep their vertical position', async (t) => {
  const path = (steps) =>
    steps.map(([question, answer], i) => ({
      ms: i * 30,
      event: 'flowchart_step',
      doc: 1,
      question,
      answer,
      step: i + 2,
    }));
  const short = path([['d_will_you_die', 'No, I will survive (Numbers not required)']]);
  const long = path([
    ['d_will_you_die', 'Instant death (I want numbers)'],
    ['d_system_apocalypse_or_isekai', 'System apocalypse'],
    ['d_deliver_pain_via_weapons_or_ma', 'Magic'],
    ['d_opness', 'From day one'],
  ]);
  const { page, errors } = await openDashboard(t, '?range=all#flowchart', undefined, (month) =>
    month === '2026-12' ? [short, short, short, long, long] : []
  );
  const board = page.locator('#choiceBoard');
  const split = page.getByRole('button', { name: 'Split share' });
  const overall = page.getByRole('button', { name: 'Overall share' });
  assert.equal(await split.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#choiceLegend').innerText(), /Share at each split/);

  async function ribbonFor(answer) {
    const item = await board.getByText(answer, { exact: true }).evaluate((label) =>
      label.closest('[data-choice-item]').dataset.choiceItem
    );
    return board.locator(`path[data-choice-item="${item}"]`);
  }
  const numbers = await ribbonFor('Instant death (I want numbers)');
  const apocalypse = await ribbonFor('System apocalypse');
  const magic = await ribbonFor('Magic');
  const [numbersFill, splitFill] = await Promise.all([numbers.getAttribute('fill'), apocalypse.getAttribute('fill')]);
  assert.notEqual(splitFill, numbersFill);
  const longLane = await Promise.all([apocalypse.getAttribute('d'), magic.getAttribute('d')]);
  for (const d of longLane) {
    const [start, curve] = d.split('C');
    assert.ok(Math.abs(Number(start.trim().split(' ').at(-1)) - Number(curve.trim().split(/\s+/)[5])) < 0.01);
  }
  const world = page.locator('#choiceWorld');
  await page.waitForFunction(() => document.querySelector('#choiceWorld').hasAttribute('transform'));
  const transform = await world.getAttribute('transform');
  await overall.click();
  assert.equal(await overall.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#choiceLegend').innerText(), /Share of opening group/);
  assert.equal(await apocalypse.getAttribute('fill'), numbersFill);
  assert.equal(await apocalypse.getAttribute('d'), longLane[0]);
  assert.equal(await world.getAttribute('transform'), transform);
  await split.click();
  assert.equal(await apocalypse.getAttribute('fill'), splitFill);
  assert.deepEqual(errors, []);
});

test('first-choice counts survive repeats, backtracking, restarts and separate documents', () => {
  const root = 'd_will_you_die';
  const step = (question, answer, depth, doc = 1) => ({ event: 'flowchart_step', question, answer, step: depth, doc });
  const yes = step(root, 'Yes', 2);
  const no = step(root, 'No', 2);
  const next = step('numbers', 'LitRPG', 3);
  const tree = firstChoiceTree(
    [
      {
        browser: 1,
        ev: [step('d_start', 'Continue', 1), yes, { ...next, doc: 2 }, next, { event: 'quiz_back', doc: 1 }, no],
      },
      { browser: 1, ev: [no] },
      { browser: 2, ev: [yes, { event: 'quiz_restart', doc: 1 }, no, next] },
      { browser: 3, ev: [yes, { ...next, doc: 2 }] },
      { browser: 4, ev: [no] },
      { browser: 5, ev: [step('d_start', 'Continue', 1), next] },
    ],
    [
      [root, 'Yes', null, 'numbers'],
      [root, 'No', 'cultivation', 'b_cultivation'],
      ['numbers', 'LitRPG', 'a', 'b_a'],
    ]
  );
  assert.equal(tree.total, 4);
  const [numbers, cultivation] = [...tree.choices.values()];
  assert.equal(numbers.count, 3);
  assert.equal(numbers.next.total, 3);
  assert.equal([...numbers.next.choices.values()][0].count, 1);
  assert.equal(cultivation.count, 1);
  assert.equal(cultivation.book, 'cultivation');
  assert.equal(cultivation.next, null);
});

test('traffic quality follows the date range across all tabs without renumbering replays', async (t) => {
  const { page, errors } = await openDashboard(t);
  // Only the flagged January session falls inside the default 30 days.
  assert.equal(await page.locator('#qualityFilter').inputValue(), 'human');
  assert.equal(await page.locator('#metrics b').first().textContent(), '0');
  await page.click('#range');
  await page.click('[data-range="all"]');
  await page.waitForURL('**/?range=all');
  assert.equal(await page.locator('#metrics b').first().textContent(), '1');
  assert.match(await page.locator('#session option').last().textContent(), /#1 ·/);
  await page.selectOption('#qualityFilter', 'flagged');
  assert.equal(await page.locator('#metrics b').first().textContent(), '1');
  assert.match(await page.locator('#session option').last().textContent(), /#2 · Flagged/);
  await page.click('#discoveryTab');
  await page.click('#discovery summary');
  assert.match(await page.locator('#qualityRows').innerText(), /Repeated quiz traversal/);
  await page.reload();
  await page.waitForSelector('#sourceRows');
  assert.equal(await page.locator('#qualityFilter').inputValue(), 'flagged');
  await page.selectOption('#qualityFilter', 'human');
  assert.equal(new URL(page.url()).searchParams.has('quality'), false);
  assert.equal(await page.locator('#qualityRows').textContent(), 'No flagged sessions in this selection.');
  await page.click('#range');
  await page.click('[data-range="7d"]');
  await page.waitForSelector('#noSessions');
  assert.equal(await page.locator('#quizFunnel').isVisible(), false);
  await page.click('#artistsTab');
  assert.equal(await page.locator('#artistTotal td:last-child').textContent(), '0');
  await page.click('#homeTab');
  assert.equal(await page.locator('#homeTotal td').first().textContent(), '—');
  await page.click('#ctrTab');
  assert.equal(await page.locator('#ctr .stats b').first().textContent(), '0');
  await page.click('#mapTab');
  assert.equal(await page.locator('#metrics b').first().textContent(), '0');
  await page.selectOption('#qualityFilter', 'all');
  assert.equal(new URL(page.url()).searchParams.get('quality'), 'all');
  await page.reload();
  await page.waitForSelector('#metrics b');
  assert.equal(await page.locator('#qualityFilter').inputValue(), 'all');
  assert.equal(await page.locator('#metrics b').first().textContent(), '1');
  assert.deepEqual(errors, []);
});

test('attribution matches the loaded book and document, expires and stays in-session', () => {
  const link = { ms: 1, event: 'review_discovery', discovery_source: 'related_reviews', book: 'a' };
  const view = { ms: 4, event: 'page_view', path: '/reviews/a/', doc: 2 };
  const click = { ms: 8, event: 'review_outbound_click', book: 'a', doc: 2 };
  const session = (ev) => ({ browser: 42, channel: 'Organic Search', ev });
  const result = discoverySummary([
    session([
      link,
      { ...view, ms: 2, path: '/reviews/b/', doc: 1 },
      view,
      { ...view, ms: 5, doc: 3 },
      click,
      click,
      { ...click, doc: 4 },
    ]),
    session([link]),
    session([view, { ...click, doc: 3 }]),
    session([{ ...view, ms: 0, path: '/' }, link, { ...view, ms: 120002 }]),
  ]);
  const src = (key) => result.sources.find((r) => r.key === key);
  assert.equal(src('related_reviews').views, 1);
  assert.equal(src('related_reviews').clickers.size, 1);
  assert.equal(src('related_reviews').clicks, 2);
  assert.equal(src('Unattributed').views, 2);
  assert.equal(src('Landing · Organic Search').views, 2);
  assert.equal(result.unmatched, 2);
});

test('quiz funnel separates attempts, backtracking, abandoned questions and restored tabs', () => {
  const start = { event: 'quiz_start', question: 'a', doc: 1 };
  const answer = { event: 'flowchart_step', question: 'a', doc: 1 };
  const result = { event: 'quiz_complete', book: 'book', doc: 1 };
  const click = { event: 'quiz_result_click', book: 'book', doc: 1 };
  const report = discoverySummary([
    {
      ev: [
        start,
        answer,
        result,
        click,
        click,
        { ...start, event: 'quiz_back' },
        answer,
        result,
        { ...start, event: 'quiz_restart' },
        { ...answer, next_question: 'b' },
        { ...answer, doc: 2 },
        { ...result, doc: 2 },
        { ...click, doc: 2 },
      ],
    },
  ]);
  assert.deepEqual(report.quiz, {
    starts: 2,
    answered: 2,
    completed: 1,
    clicked: 1,
    backs: 1,
    restarts: 1,
    steps: 1,
    answers: 4,
  });
  assert.deepEqual(report.books, [{ book: 'book', shown: 2, clicked: 1 }]);
  assert.deepEqual(report.questions[0], { id: 'b', shown: 1, answered: 0, stops: 1 });
});

test('reading time matches a load, includes zeroes and stops at the first click for pre-click averages', () => {
  const path = '/reviews/gifted/';
  const view = { event: 'page_view', path, review_words: 100 };
  const read = { event: 'review_reading', path, active_seconds: 15 };
  const seen = { event: 'review_button_view', path, platform: 'amazon', position: 'summary' };
  const click = { ...seen, event: 'review_outbound_click' };
  const loads = [
    ...measuredLoads([
      { ...view, doc: 1 },
      { ...view, doc: 2 },
      { ...view, doc: 3, review_words: undefined },
      { ...read, doc: 3 },
      { ...click, doc: 3, position: 'after_review' },
      { ...seen, doc: 2 },
      { ...read, doc: 1 },
      { ...click, doc: 2 },
      { ...read, doc: 1, path: '/reviews/other/' },
      { ...click, doc: 1 },
      { ...read, doc: 1 },
      { ...click, doc: 1 },
      { event: 'review_engaged', path, doc: 1 },
    ]),
  ].map((load) => ({ ...load, browser: 1 }));
  assert.equal(loads.length, 2);
  assert.equal(loads[0].engaged, true);
  assert.equal(loads[1].engaged, false);
  const totals = measurements(loads);
  assert.equal(totals.average, 15);
  assert.equal(totals.median, 15);
  assert.equal(totals.per100, 15);
  assert.equal(totals.beforeClick, 7.5);
  assert.equal(totals.clickedLoads, 2);
  assert.equal(totals.exposure.get('amazon').summary.clicked.size, 1);
  assert.equal(totals.exposure.get('amazon').after_review, undefined);
  const combined = measurements([
    ...loads,
    { ...loads[1], browser: 2, buttons: [seen, { ...seen, platform: 'audible' }] },
  ]);
  assert.equal(combined.exposure.get('').summary.seen.size, 2);
  assert.equal(combined.exposure.get('audible').summary.clicked.size, 0);
});

test('exposure and active time respect platform, audience and traffic filters', async (t) => {
  const { page, errors } = await openDashboard(t, '?quality=all&range=all#ctr');
  const root = page.locator('#ctr');
  await root.locator('#mode').selectOption('exposure');
  await root.locator('#platform').selectOption('amazon');
  assert.deepEqual(await root.locator('.fraction').allTextContents(), ['1/1', '0/1']);
  assert.match(await root.locator('#measurement').innerText(), /Top 100%.*Below 0%/s);
  await root.locator('#mode').selectOption('reading');
  assert.deepEqual((await root.locator('tbody td').allTextContents()).slice(3), ['1', '12s', '12s', '6s', '1', '12s']);
  await root.locator('#audience').selectOption('engaged');
  assert.match(await root.locator('#measurement').textContent(), /No measured loads/);
  await root.locator('#audience').selectOption('all');
  await page.selectOption('#qualityFilter', 'human');
  assert.match(await root.locator('#measurement').textContent(), /No measured loads/);
  assert.deepEqual(await root.locator('.stats b').allTextContents(), ['1', '1', '100%']);
  assert.deepEqual(errors, []);
});
