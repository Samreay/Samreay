// Run against a production build served by npm run preview.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseURL = process.env.PREVIEW_URL ?? 'http://localhost:4321';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL });
  // Inspect the queued gtag commands without sending test traffic to Google.
  await page
    .context()
    .route('**/*', (route) =>
      new URL(route.request().url()).origin === new URL(baseURL).origin
        ? route.continue()
        : route.fulfill({ status: 204 })
    );
  const events = (name) =>
    page.evaluate(
      (name) =>
        window.dataLayer.filter(([command, event]) => command === 'event' && event === name).map((args) => args[2]),
      name
    );

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/reviews/book_of_the_dead/');
    const config = await page.evaluate(() => window.dataLayer.find(([command]) => command === 'config')[2]);
    assert.equal(config.content_group, 'Book review');
    assert.equal(config.review_id, 'book_of_the_dead');
    assert.equal(config.send_page_view, false);
    assert.equal((await events('page_view')).length, 1);
    assert.equal((await events('review_end_view')).length, 0);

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
    await summary.getByText('Amazon').click();
    await end.getByText('Royal Road').click({ button: 'middle' });
    await end.getByText('Audible').click({ button: 'right' });
    await end.getByRole('link', { name: 'Audible' }).press('Enter');
    await summary.scrollIntoViewIfNeeded();
    await end.scrollIntoViewIfNeeded();
    assert.equal((await events('review_end_view')).length, 1);
    const clicks = await events('review_outbound_click');
    assert.deepEqual(
      clicks.map((c) => [c.book_platform, c.link_position, c.link_domain]),
      [
        ['amazon', 'summary', 'www.amazon.com'],
        ['royal_road', 'after_review', 'www.royalroad.com'],
        ['audible', 'after_review', 'www.audible.com'],
      ]
    );
  }

  await page.goto('/');
  const config = await page.evaluate(() => window.dataLayer.find(([command]) => command === 'config')[2]);
  assert.equal(config.content_group, undefined);
  assert.equal(config.review_id, undefined);
  console.log('Review links and queued GA4 events passed on mobile and desktop.');
} finally {
  await browser.close();
}
