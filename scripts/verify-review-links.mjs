// Build with GA_MEASUREMENT_ID=G-TEST000000 npm run build, then run npm run preview.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseURL = process.env.PREVIEW_URL ?? 'http://localhost:4321';
const site = 'https://cosmiccoding.com.au';
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ baseURL: site });
  const page = await context.newPage();
  // Serve the preview under both origins and stub every third-party request.
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (url.origin !== site || !['document', 'stylesheet', 'script'].includes(route.request().resourceType())) {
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

  const owner = await context.newPage();
  const tagRequests = [];
  owner.on('request', (request) => {
    const { hostname } = new URL(request.url());
    if (/(^|\.)(googletagmanager\.com|google-analytics\.com)$/.test(hostname)) tagRequests.push(hostname);
  });
  await owner.clock.install();
  const assertOwnerOptOut = async () => {
    assert.equal(await owner.evaluate(() => window.dataLayer), undefined);
    assert.equal(await owner.evaluate(() => window.trackReviewEvent), undefined);
  };
  await owner.goto('/reviews/?sam=1');
  await owner.waitForFunction(() => localStorage.getItem('reviews-copy-buttons') === '1');
  await assertOwnerOptOut();

  await owner.goto('/reviews/flowchart/?path=d_haaaave_you_read_cradle');
  await owner.getByRole('button', { name: 'No', exact: true }).click();
  await owner.locator('.quiz-result__title').waitFor();
  await assertOwnerOptOut();

  await owner.evaluate(() => localStorage.removeItem('reviews-copy-buttons'));
  await owner.goto('/analytics/');
  await owner.waitForFunction(() => localStorage.getItem('sam') === '1');
  await owner.goto('/reviews/book_of_the_dead/');
  await owner.evaluate(() => document.addEventListener('click', (event) => event.preventDefault()));
  await owner.locator('[data-link-position="summary"]').getByText('Amazon').click();
  await owner.clock.fastForward(6000);
  await assertOwnerOptOut();
  assert.deepEqual(tagRequests, [], 'owner pages must never load the Google tag');

  // A tab opened before the owner flag was set must stop queuing analytics too.
  await owner.evaluate(() => localStorage.removeItem('sam'));
  await page.goto('/');
  assert.equal((await events('page_view')).length, 1);
  const disableKey = await page.evaluate(() => `ga-disable-${window.dataLayer.find(([command]) => command === 'config')[1]}`);
  await owner.evaluate(() => localStorage.setItem('sam', '1'));
  await page.waitForFunction((key) => window[key] === true, disableKey);
  await page.evaluate(() => window.trackReviewEvent('quiz_start', { question: 'd_start', step_number: 1 }));
  assert.deepEqual(await events('quiz_start'), []);
  await owner.evaluate(() => localStorage.removeItem('sam'));
  await owner.close();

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
    assert.ok((await events('page_view'))[0].review_words > 100);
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
    const exposures = await events('review_button_view');
    for (const params of clicks) {
      assert.deepEqual(exposures.filter((e) => e.link_id === params.link_id), [params]);
    }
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

  // Exercise hydrated islands under the production origin, without contacting GA.
  const stayOnPage = () => page.evaluate(() => {
    for (const type of ['click', 'auxclick']) {
      window.addEventListener(type, (event) => {
        if (event.target.closest('a')) event.preventDefault();
      });
    }
  });
  await page.goto('/reviews/flowchart/');
  await stayOnPage();
  const pane = page.locator('.svelte-flow__pane');
  await pane.waitFor();
  assert.equal((await events('page_view'))[0].map_tracking, 1);
  const drag = async (dx, dy) => {
    const { x, y, width, height } = await pane.boundingBox();
    const left = x + width * 0.4;
    const top = y + height * 0.48;
    await page.mouse.move(left, top);
    await page.mouse.down();
    await page.mouse.move(left + dx, top + dy, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(50);
  };
  await drag(8, 0);
  assert.deepEqual(await events('flowchart_map_pan'), []);
  // Follow the first edge with the destination offset from the viewport centre.
  await drag(310, -113);
  assert.equal((await events('flowchart_map_pan')).length, 1);
  await page.waitForFunction(() => window.dataLayer.some((args) => args[1] === 'flowchart_map_stop'), null, { timeout: 3000 });
  assert.deepEqual((await events('flowchart_map_stop')).map((e) => e.map_node), ['d_will_you_die']);
  await drag(-310, 113);
  assert.equal((await events('flowchart_map_pan')).length, 1);
  assert.deepEqual(await events('flowchart_step'), []);

  // Check the same discovery event used to count visits with a later map click.
  const card = page.locator('.book-node a[href="/reviews/cradle/"]');
  await card.press('Enter');
  const [discovery] = await events('review_discovery');
  assert.equal(discovery.review_id, 'cradle');
  assert.equal(discovery.discovery_source, 'flowchart_node');
  assert.equal(discovery.placement, 'map');

  for (const path of ['/blogs/book-magnets/', '/tutorials/union_operators/', '/artists/']) {
    await page.goto(path);
    const views = await events('page_view');
    assert.equal(views.length, 1);
    assert.equal(views[0].page_location, site + path);
    assert.ok(views[0].page_title);
  }
  await page.locator('astro-island:not([ssr]) #artist-content').waitFor();
  await stayOnPage();
  const artist = page.locator('[data-artist="aaron-mcconnel"]');
  const website = artist.locator('[data-artist-platform="website"]');
  await artist.locator('h2').click();
  await page.locator('a[href*="forms.gle"]').first().click();
  await website.click({ button: 'right' });
  assert.deepEqual(await events('artist_outbound_click'), []);
  await website.locator('h4').click();
  await page.locator('label[for="layout-alphabetical"]').click();
  await website.press('Enter');
  await page.locator('[data-artist="admira-wijaya"] [data-artist-platform="artstation"]').click({ button: 'middle' });
  const artistClicks = await events('artist_outbound_click');
  assert.equal(artistClicks.length, 3);
  assert.deepEqual(artistClicks[0], {
    send_to: discovery.send_to,
    artist_id: 'aaron-mcconnel',
    artist_name: 'Aaron McConnel',
    artist_platform: 'website',
    link_id: 'artist-aaron-mcconnel-website',
    link_domain: 'aamcconnell.com',
  });
  assert.deepEqual(artistClicks[1], artistClicks[0]);
  assert.equal(artistClicks[2].artist_name, 'Admira Wijaya');
  assert.equal(artistClicks[2].artist_platform, 'artstation');
  assert.deepEqual(await events('review_outbound_click'), []);

  await page.goto('/');
  await stayOnPage();
  const covers = page.locator('#books a[data-home-book]');
  const titles = ['Soul Relic', 'Scion of Storms', 'Sanctuary', 'Shieldsmith', 'Siegebreaker', 'Sovereign'];
  assert.equal(await covers.count(), titles.length);
  await covers.first().click({ button: 'right' });
  await covers.first().evaluate((link) => {
    link.addEventListener('click', (event) => event.preventDefault(), { once: true });
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  assert.deepEqual(await events('home_book_click'), []);
  await covers.first().click();
  await covers.nth(1).click({ button: 'middle' });
  for (let i = 2; i < titles.length; i++) await covers.nth(i).press('Enter');
  assert.deepEqual(await events('home_book_click'), titles.map((title, i) => ({
    send_to: discovery.send_to,
    home_book_title: title,
    book_volume: i + 1,
    link_id: `home-book-${i + 1}`,
    link_domain: 'mybook.to',
  })));
  assert.deepEqual(await events('review_outbound_click'), []);
  assert.deepEqual(await events('artist_outbound_click'), []);

  await page.goto('/reviews/?l=wide');
  await page.locator('astro-island:not([ssr]) #search-input').waitFor();
  await stayOnPage();
  assert.deepEqual(await events('review_filter'), []);
  await page.locator('.bookmark-btn').first().press('Enter');
  await page.getByTitle('Show reading list only').waitFor();
  assert.deepEqual(await events('review_discovery'), []);
  const count = () => page.locator('#all-card-wrapper [data-review-card]').count();
  const tag = page.locator('#tags .tag-cultivation');
  for (const action of ['include', 'exclude', 'remove']) {
    await tag.click();
    const filter = (await events('review_filter')).at(-1);
    assert.equal(filter.filter_type, 'tag_' + action);
    assert.equal(filter.filter_value, 'cultivation');
    assert.equal(filter.result_count, await count());
  }
  const search = page.locator('#search-input');
  await search.fill('private input');
  await search.fill('cradle');
  await search.blur();
  const filters = await events('review_filter');
  assert.equal(filters.length, 4);
  assert.equal(filters.at(-1).result_count, await count());
  assert.equal(filters.at(-1).filter_value, 'active');
  assert.doesNotMatch(JSON.stringify(filters), /private input|cradle/);
  const cradle = page.locator('#all-card-wrapper a[href="/reviews/cradle/"]');
  await cradle.click({ button: 'right' });
  await cradle.click({ button: 'middle' });
  const discoveries = await events('review_discovery');
  assert.equal(discoveries.length, 1);
  assert.equal(discoveries[0].review_id, 'cradle');
  assert.equal(discoveries[0].discovery_source, 'search');
  assert.equal(discoveries[0].placement, 'wide');

  await page.goto('/reviews/flowchart/?path=d_haaaave_you_read_cradle');
  await stayOnPage();
  const answer = page.getByRole('button', { name: 'No', exact: true });
  await answer.waitFor();
  assert.deepEqual(await events('flowchart_step'), []);
  assert.deepEqual(await events('quiz_start'), [], 'restoring a URL is not starting a quiz');
  await answer.click();
  const steps = await events('flowchart_step');
  assert.equal(steps.length, 1);
  assert.equal(steps[0].question, 'd_haaaave_you_read_cradle');
  assert.equal(steps[0].answer, 'No');
  assert.equal(steps[0].step_number, 1);
  await page.locator('.quiz-result__cover a').press('Enter');
  await page.locator('.quiz-result__actions a').click();
  assert.deepEqual((await events('review_discovery')).map(e => [e.review_id, e.discovery_source, e.placement]), [
    ['cradle', 'flowchart_quiz', 'cover'],
    ['cradle', 'flowchart_quiz', 'button'],
  ]);
  assert.deepEqual((await events('quiz_complete')).map(e => [e.review_id, e.step_number]), [['cradle', 1]]);
  assert.deepEqual((await events('quiz_result_click')).map(e => [e.review_id, e.placement]), [
    ['cradle', 'cover'], ['cradle', 'button'],
  ]);
  await page.locator('.quiz-result__btn--back').click();
  assert.equal((await events('quiz_back'))[0].question, steps[0].question);
  await answer.click();
  await page.locator('.quiz-result__btn--secondary').click();
  assert.equal((await events('quiz_restart'))[0].question, 'd_start');
  await page.locator('.quiz-hud__exit').click();
  await page.locator('[aria-label^="Start Here"]').press('Enter');
  assert.equal((await events('quiz_start')).length, 1);
  await page.locator('.quiz-hud__choice').first().click();
  assert.ok((await events('flowchart_step')).at(-1).next_question);
  assert.deepEqual(await events('flowchart_map_pan'), []);
  assert.equal((await events('page_view')).length, 1);
  await page.goto('/reviews/book_of_the_dead/');
  await page.locator('.branch-decision').first().click();
  await page.locator('.quiz-hud').waitFor();
  assert.equal((await events('quiz_start')).length, 1);
  assert.equal(new URL(page.url()).searchParams.has('start'), false);
  await page.reload();
  await page.locator('.quiz-hud').waitFor();
  assert.deepEqual(await events('quiz_start'), []);
  await page.goto('/reviews/flowchart/?book=b_cradle');
  await stayOnPage();
  await page.locator('.book-node a[href="/reviews/cradle/"]').press('Enter');
  assert.equal((await events('review_discovery'))[0].discovery_source, 'flowchart_node');
  assert.deepEqual(await events('flowchart_step'), []);
  const mapSearch = page.getByLabel('Search the flowchart');
  await mapSearch.fill('private nonmatching query');
  await mapSearch.blur();
  const [mapFilter] = await events('review_filter');
  assert.equal(mapFilter.filter_type, 'flowchart_search');
  assert.equal(mapFilter.filter_value, 'active');
  assert.equal(mapFilter.result_count, 0);
  assert.deepEqual(await events('flowchart_map_pan'), []);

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
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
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

  // Use native intersection observations with the virtual clock. Wait for the
  // observer to process each geometry change before moving time forward.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 2000)));
  await page.reload();
  const observe = (selector, align = false) => page.evaluate(async ({ selector, align }) => {
    const target = document.querySelector(selector);
    if (align) target.scrollIntoView({ block: 'center', behavior: 'instant' });
    return new Promise((resolve) => {
      const observer = new IntersectionObserver(([entry]) => {
        observer.disconnect();
        resolve(entry.intersectionRatio);
      });
      observer.observe(target);
    });
  }, { selector, align });
  const summaryButton = '#review-summary-amazon';
  assert.ok(await observe(summaryButton, true) >= 0.5);
  await page.clock.fastForward(550);
  await visibility(true);
  await page.clock.fastForward(5000);
  await visibility(false);
  await observe(summaryButton);
  await page.clock.fastForward(550);
  assert.deepEqual(await events('review_button_view'), []);
  await page.clock.fastForward(600);
  const seen = await events('review_button_view');
  assert.equal(seen.length, 3);
  assert.ok(seen.every((e) => e.link_position === 'summary'));
  await click('review-summary-amazon');
  await click('review-summary-amazon');
  assert.deepEqual(await events('review_button_view'), seen);
  const seconds = async () => (await events('review_reading')).reduce((sum, e) => sum + e.review_active_seconds, 0);
  const prose = '[data-review-body]';
  assert.ok(await observe(prose, true) > 0);
  await page.keyboard.press('Shift');
  const start = await seconds();
  await page.clock.fastForward(65000);
  assert.equal(await seconds() - start, 30);
  await page.keyboard.press('Shift');
  await page.clock.fastForward(4000);
  await click('review-after_review-amazon');
  assert.equal(await seconds() - start, 34);
  await visibility(true);
  const paused = await seconds();
  await page.clock.fastForward(60000);
  await visibility(false);
  await observe(prose);
  await page.clock.fastForward(3000);
  await visibility(true);
  assert.equal(await seconds() - paused, 3);
  await visibility(false);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  assert.equal(await observe(prose), 0);
  const finished = await seconds();
  await page.clock.fastForward(60000);
  assert.equal(await seconds(), finished);

  // Less than half a button on screen does not qualify, even for several seconds.
  const lower = '#review-after_review-audible';
  const reveal = (fraction) => page.locator(lower).evaluate((link, amount) => {
    const rect = link.getBoundingClientRect();
    window.scrollBy({ top: rect.top + rect.height * amount - innerHeight, behavior: 'instant' });
  }, fraction);
  await reveal(0.35);
  const partial = await observe(lower);
  assert.ok(partial > 0 && partial < 0.5);
  await page.clock.fastForward(2000);
  const lowerViews = async () => (await events('review_button_view')).filter((e) => '#' + e.link_id === lower);
  assert.equal((await lowerViews()).length, 0);
  await reveal(0.65);
  assert.ok(await observe(lower) > 0.5);
  await page.clock.fastForward(1100);
  assert.equal((await lowerViews()).length, 1);

  await page.clock.resume();
  await page.goto('/');
  await page.keyboard.press('End');
  await page.clock.fastForward(20000);
  assert.equal((await events('review_engaged')).length, 0);
  assert.equal((await events('review_interaction')).length, 0);
  const [home] = await events('page_view');
  assert.equal(home.content_group, undefined);
  assert.equal(home.review_id, undefined);
  assert.equal(home.review_words, undefined);
  assert.deepEqual(await events('review_reading'), []);
  assert.deepEqual(await events('review_button_view'), []);
  await stayOnPage();
  await page.locator('[data-discovery-source="home"] a').first().press('Enter');
  assert.equal((await events('review_discovery'))[0].discovery_source, 'home');
  await context.unrouteAll({ behavior: 'wait' });
  console.log('Review links and queued GA4 events passed on mobile and desktop.');
} finally {
  await browser.close();
}
