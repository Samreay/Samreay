import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

// Serve the static files and two tiny, overlapping monthly cohorts without contacting the live site.
test('the unlisted report loads the latest month, replays exits and deduplicates browsers across months', async (t) => {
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
      { ms: 30, event: 'page_view', path },
      { ms: 40, event: 'review_outbound_click', path, book: 'gifted', platform: 'amazon', position: 'summary' },
      { ms: 50, event: 'page_view', path: '/artists/' },
      {
        ms: 65,
        event: 'artist_outbound_click',
        path: '/artists/',
        artist_id: 'test',
        artist_name: 'Test Artist',
        artist_platform: 'website',
      },
    ];
    const day = month.replace('-', '') + '25';
    const body = JSON.stringify([{ day, browser_no: 7, device: 'mobile', channel: 'Direct', engaged: true, journey }]);
    months.set('data/' + month + '.json', body);
    return { month, through: day, sessions: 1, digest: digest(body) };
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
  await page.goto(base);
  await page.waitForSelector('#metrics b');
  assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
  assert.equal(await page.locator('#range').inputValue(), '2027-01');
  assert.equal(await page.locator('#hits').textContent(), '3 outbound clicks');
  await page.click('#animate');
  await page.click('#stop');
  await page.click('#ctrTab');
  await page.waitForSelector('#ctr table');
  await page.selectOption('#range', 'all');
  await page.waitForURL('**/?month=all#ctr');
  await page.waitForSelector('#ctr table');
  assert.deepEqual(await page.locator('#ctr .stats b').allTextContents(), ['1', '1', '100%']);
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
  assert.deepEqual(errors, []);
  damage = true;
  await page.reload();
  await page.waitForSelector('#loading a');
  assert.equal(await page.locator('#metrics').isVisible(), false);
});
