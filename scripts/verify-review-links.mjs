// Build with GA_MEASUREMENT_ID=G-TEST000000 npm run build, then run npm run preview.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseURL = process.env.PREVIEW_URL ?? 'http://localhost:4321';
const site = 'https://cosmiccoding.com.au';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL: site });
  // Serve the preview under both origins and stub every third-party request.
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (url.origin !== site || !['document', 'stylesheet'].includes(route.request().resourceType())) {
      return route.fulfill({ status: 204 });
    }
    const response = await page.request.get(new URL(url.pathname + url.search, baseURL).href);
    return route.fulfill({ response });
  });

  await page.goto(new URL('/reviews/book_of_the_dead/', baseURL).href);
  assert.equal(await page.evaluate(() => window.dataLayer), undefined, 'preview must not track');
  assert.ok((await page.content()).includes('review_outbound_click'), 'build with GA_MEASUREMENT_ID set');
  const events = (name) =>
    page.evaluate(
      (name) =>
        window.dataLayer.filter(([command, event]) => command === 'event' && event === name).map((args) => args[2]),
      name
    );

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/reviews/book_of_the_dead/');
    const [defaults, init, config] = await page.evaluate(() => window.dataLayer.slice(0, 3).map((args) => [...args]));
    assert.deepEqual(defaults, ['set', { send_page_view: false }]);
    assert.equal(init[0], 'js');
    const measurementId = config[1];
    assert.match(measurementId, /^G-[A-Z0-9]+$/);
    assert.deepEqual(config, ['config', measurementId, { send_page_view: false }]);
    assert.equal((await events('page_view')).length, 1);
    assert.equal((await events('review_end_view')).length, 0);
    assert.equal((await events('review_halfway')).length, 0);
    await page.evaluate(() => document.dispatchEvent(new Event('pointerdown')));
    assert.equal((await events('review_interaction')).length, 0);

    const summary = page.locator('[data-link-position="summary"]');
    const end = page.locator('[data-link-position="after_review"]');
    const links = (row) =>
      row
        .locator('a[data-book-platform]')
        .evaluateAll((anchors) => anchors.map((a) => [a.dataset.bookPlatform, a.href]));
    assert.deepEqual(await links(summary), await links(end));
    assert.equal(await end.locator('a').count(), 3);
    assert.ok((await end.boundingBox()).y < (await page.locator('#review-flowchart-title').boundingBox()).y);
    for (const box of await page
      .locator('a[data-book-platform]')
      .evaluateAll((anchors) => anchors.map((a) => a.getBoundingClientRect().toJSON()))) {
      assert.ok(box.width > 0 && box.left >= 0 && box.right <= width);
    }

    // Keep the page open to inspect clicks, including descendants of the anchor.
    await page.evaluate(() => {
      for (const type of ['click', 'auxclick']) document.addEventListener(type, (event) => event.preventDefault());
    });
    await summary.getByText('Flowchart').click();
    assert.equal((await events('review_any_click')).length, 0);
    await summary.getByText('Amazon').click();
    await end.getByText('Royal Road').click({ button: 'middle' });
    await end.getByText('Audible').click({ button: 'right' });
    await end.getByRole('link', { name: 'Audible' }).press('Enter');
    await summary.scrollIntoViewIfNeeded();
    await end.scrollIntoViewIfNeeded();
    const endViews = await events('review_end_view');
    assert.equal(endViews.length, 1);
    const halfway = await events('review_halfway');
    const interactions = await events('review_interaction');
    assert.equal(halfway.length, 1);
    assert.equal(interactions.length, 1);
    const clicks = await events('review_outbound_click');
    assert.deepEqual(await events('review_any_click'), [
      { send_to: measurementId, content_group: 'Book review', review_id: 'book_of_the_dead' },
    ]);
    for (const event of [...(await events('page_view')), ...halfway, ...interactions, ...endViews, ...clicks]) {
      assert.equal(event.send_to, measurementId);
      assert.equal(event.content_group, 'Book review');
      assert.equal(event.review_id, 'book_of_the_dead');
    }
    assert.deepEqual(
      clicks.map((c) => [c.book_platform, c.link_position, c.link_domain]),
      [
        ['amazon', 'summary', 'www.amazon.com'],
        ['royal_road', 'after_review', 'www.royalroad.com'],
        ['audible', 'after_review', 'www.audible.com'],
      ]
    );
  }

  // Exercise the foreground timer deterministically, including a user who opens a
  // link in another tab before reaching 15 seconds and then resumes reading.
  await page.clock.install();
  await page.goto('/reviews/book_of_the_dead/');
  const visibility = (hidden) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const click = (id) => page.evaluate((id) => {
    const link = document.getElementById(id);
    link.addEventListener('click', (event) => event.preventDefault(), { once: true });
    link.click();
  }, id);
  await page.clock.fastForward(6000);
  await click('review-summary-amazon');
  assert.equal((await events('review_any_click')).length, 1);
  await visibility(true);
  await page.clock.fastForward(60000);
  assert.equal((await events('review_engaged')).length, 0);
  assert.equal((await events('review_engaged_click')).length, 0);
  assert.equal((await events('review_engaged_any_click')).length, 0);
  await visibility(false);
  await page.clock.fastForward(8000);
  assert.equal((await events('review_engaged')).length, 0);
  await page.clock.fastForward(1500);
  assert.equal((await events('review_engaged')).length, 1);
  assert.equal((await events('review_engaged_click')).length, 1);
  await click('review-summary-amazon');
  await click('review-summary-audible');
  await visibility(true);
  await visibility(false);
  await page.clock.fastForward(30000);
  assert.equal((await events('review_engaged')).length, 1);
  assert.equal((await events('review_outbound_click')).length, 3);
  assert.equal((await events('review_any_click')).length, 1);
  assert.deepEqual(await events('review_engaged_any_click'), await events('review_any_click'));
  assert.deepEqual((await events('review_engaged_click')).map((e) => [e.review_id, e.link_id]), [
    ['book_of_the_dead', 'review-summary-amazon'],
    ['book_of_the_dead', 'review-summary-audible'],
  ]);

  // Engagement can also precede the first outbound click.
  await page.reload();
  await page.clock.fastForward(16000);
  assert.equal((await events('review_engaged')).length, 1);
  assert.equal((await events('review_engaged_any_click')).length, 0);
  await click('review-after_review-audible');
  await click('review-summary-amazon');
  assert.equal((await events('review_any_click')).length, 1);
  assert.deepEqual(await events('review_engaged_any_click'), await events('review_any_click'));
  assert.equal((await events('review_engaged_click')).length, 2);

  await page.goto('/');
  await page.keyboard.press('End');
  await page.clock.fastForward(20000);
  assert.equal((await events('review_engaged')).length, 0);
  assert.equal((await events('review_interaction')).length, 0);
  const [home] = await events('page_view');
  assert.equal(home.content_group, undefined);
  assert.equal(home.review_id, undefined);
  console.log('Review links and queued GA4 events passed on mobile and desktop.');
} finally {
  await browser.close();
}
