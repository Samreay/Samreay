# Review click-through in GA4

## Deployment

The Pages workflow reads the `GA_MEASUREMENT_ID` repository variable on pushes to
`master`. Set it under **Settings → Secrets and variables → Actions → Variables**.
After changing it, publish a new build. The ID is visible in published HTML.
Leave the variable unset on forks to omit analytics. The browser also checks the
origin against `site` in `astro.config.mjs` before loading the tag.

On a browser you use to manage the site, open `/reviews/?sam=1` to enable the
saved reviews helper and opt that browser out of analytics across the site. The
site skips the Google tag on the first `?sam=1` visit and on subsequent pages
when `reviews-copy-buttons=1` or `sam=1` is stored in local storage for the site.

For a local check, run `GA_MEASUREMENT_ID=G-TEST000000 npm run build` and
`npm run preview`, then `node scripts/verify-review-links.mjs` in another terminal.
The test serves local files under the production origin and intercepts third-party requests.

## What percentage of review visitors click a book link?

In [Explore → Free form](https://support.google.com/analytics/answer/9327972), use a date range starting after deployment.

| Setting | Value |
| --- | --- |
| Rows | Page path and screen class |
| Columns | Event name |
| Values | Total users |
| Filter | Hostname exactly matches `cosmiccoding.com.au` |
| Filter | Content group exactly matches `Book review` |

Filter **Event name** using the regular expression `^(page_view|review_outbound_click)$`.
Keep the hostname filter for historical reports because other sites have used the old tag.

Divide the **Total users** for `review_outbound_click` by the **Total users** for `page_view` in the same row. For example, 12 people clicking out of 200 visitors gives 6%, even if they clicked 20 times. Use the column totals for the overall percentage. Adding rows can count the same person across multiple reviews.

The summary and the **Find the book** section both count. Links in the review text, the flowchart and related books are excluded. Ignore GA4’s automatic `click` event for this calculation.

## How many click after reaching the end?

Create a [closed funnel](https://support.google.com/analytics/answer/9327974) with `review_end_view` indirectly followed by `review_outbound_click`. Filter the entire funnel to one page path, such as `/reviews/book_of_the_dead/`, so a click on a different review cannot complete it. The completion rate gives the percentage. To include everyone who opened the review, change the first step to `page_view`.

The end event fires once per page load when any part of the lower row enters the viewport. Someone scrolling past can trigger it. Use the individual button measurements below for exposure. Analytics blockers and leaving before the tag loads can also affect counts.

## Which buttons work best?

Filter a separate table to `review_outbound_click`. Use **Link domain** for the destination or **Link ID** for a specific button, such as `review-summary-amazon` or `review-after_review-royal_road`. Compare **Total users** to **Event count** to see repeat clicks.

For separate breakdowns by platform and placement, register `book_platform` and `link_position` as [event-scoped custom dimensions](https://support.google.com/analytics/answer/14240153) in Admin → Custom definitions. The position is either `summary` or `after_review`. The review slug is also sent as `review_id`. The main percentage uses built-in dimensions and works without these custom definitions.

## Button exposure and active time

In [Review CTR](https://cosmiccoding.com.au/analytics/#ctr), switch **Button CTR** to **CTR per exposure** or **Active reading time**. These measures start with the 22 December 2026 rollout. The report uses the review word count on the page view to identify measured loads. It joins events by session, document number and path, excluding older visits and unmatched events from the new calculations. The engaged audience also requires `review_engaged` on that load.

- **CTR per exposure** shows unique clickers divided by unique visitors exposed to each button. At least half the button must stay visible for one second in a focused tab. A quicker click also qualifies. GA4 receives one `review_button_view` per button per page load with the same platform, position and link ID as the click. In Explore, compare **Total users** for `review_button_view` and `review_outbound_click` by page and Link ID using dates after rollout. The dashboard deduplicates browsers across platforms separately for each position.
- **Active reading time** counts seconds with review prose on screen in a visible, focused tab. Time pauses after 30 seconds without scrolling, tapping, pressing a key or similar activity. The timer sends whole-second increments on `review_reading` at 15-second checkpoints, on interruption and before outbound clicks. GA4's **Active review reading time** custom metric sums `review_active_seconds`. Counting the events would overrepresent longer visits.
- Average and median active time include measured loads with zero recorded seconds. Time per 100 words divides total seconds by the sum of `review_words` across those loads and multiplies by 100. Before-click time uses only loads with a click and sums increments up to the first one. The original 15-second foreground measure continues independently. These are estimates. A reader can sit still for more than 30 seconds or leave the screen without switching tabs.

## Review engagement and traffic quality

Use a date range after the engagement rollout on 18 December 2026. Earlier views have no matching engagement instrumentation. For a free-form exploration retain the review and hostname filters above, and set **Event name** to **matches regex** with this pattern.

```
^(page_view|review_(interaction|engaged|halfway|end_view|outbound_click|engaged_click|any_click|engaged_any_click))$
```

Use **Page path and screen class** as rows, **Event name** then **Link ID** as columns, and **Total users** as the value. Set the column limit to 20 and show 250 rows. Export as CSV. For periods starting 19 December 2026 or later, the button table alone supplies unique clickers for both audiences. Use **Total users** from the two events without link IDs in the table below. For earlier or mixed periods, include the matching export without Link ID to deduplicate across buttons. Check that the column limit has not cut off any events. For a narrower table use `^review_engaged(_click|_any_click)?$` to isolate engaged readers.

| Event | Meaning |
| --- | --- |
| `review_interaction` | First trusted pointer press, touch, wheel or key press on the page. No input contents are collected. |
| `review_engaged` | 15 cumulative seconds in a visible, focused tab. |
| `review_halfway` | The bottom of the visible viewport reached the midpoint of the review prose. |
| `review_end_view` | The lower book links appeared on screen or a visitor activated one. |
| `review_any_click` | First outbound activation on this review page load. No Link ID. |
| `review_engaged_any_click` | First time this page load has both 15 seconds of foreground time and an outbound click. No Link ID. |
| `review_outbound_click` | Every tracked outbound button activation, including quick clicks. |
| `review_engaged_click` | Both a click and 15 seconds of foreground time occurred on the same page load, in either order. Recorded once per button. |

For the single CSV, divide `review_any_click` users by `page_view` users for overall CTR. Divide `review_engaged_any_click` users by `review_engaged` users for engaged CTR. Use the link-specific events only for the per-button breakdown. Never sum these event counts. For completion, divide end-view users by page-view users. For lower button CTR, divide users clicking that lower button by end-view users. Use the grand total for each metric across reviews. People can appear in multiple rows.

For a traffic quality check, remove the event filter from a separate exploration. Compare session source / medium, browser version, screen resolution and city with sessions, engaged sessions, views and average engagement time per session. Inspect navigation bursts in User Explorer. A single visitor, a short visit or missing interaction alone is insufficient evidence of automation. Compare suspected traffic in an exploration before considering a permanent data filter.

## Home page book covers

Filter **Event name** to `home_book_click` and break down **Event count** and **Total users** by **Home book title** (event-scoped `home_book_title`) or **Link ID** (`home-book-<volume>`). The event also includes `book_volume` and `link_domain`. The cover identifies the title even when two books share a redirect.

For click-through, divide distinct home page visitors who clicked by all distinct home page visitors in the same period. Use dates after tracking went live. Count only the custom event to avoid double counting GA's automatic `click`. A cover click does not confirm a purchase.

## Blog posts, tutorials and Artist Corner

Use `page_view` with the page path and title for individual posts under `/blogs/` and `/tutorials/`. The section indexes and `/artists/` also send a page view. The artists share one directory, so viewing the page does not establish which artists someone saw.

Filter to `artist_outbound_click` to count activations of Artist Corner's portfolio, social and marketplace links. **Total users** gives the overall audience and **Event count** includes repeat clicks. Break down by **Link ID** (`artist-<artist slug>-<platform>`) or **Link domain**. The event also carries `artist_id`, `artist_name` and `artist_platform` for the session export. The submission form and artist heading anchors are excluded.

For an overall click-through rate, count distinct directory visitors who clicked at least one artist link and divide by distinct directory visitors over the same period. A browser can click multiple artists. Keep GA's automatic `click` events separate to avoid double counting. A click indicates an attempted visit, since the destination site may never finish loading.

## Public traffic dashboard

The unlisted report lives at [cosmiccoding.com.au/analytics/](https://cosmiccoding.com.au/analytics/). Astro copies `astro-public/analytics/` to the static site. The report has its own HTML, omits the analytics tag and requests `noindex`. Opening the dashboard sets `sam=1` in local storage to opt that browser out of site analytics. Anyone can download the session journeys and earlier versions from Git. Keep the original local report, Google credentials and raw GA exports outside the repository.

The date range and traffic filter apply to every tab. **Likely human** and **Last 30 days** are the defaults. Both **Last 7 days** and **Last 30 days** include the latest exported session date and stop at the start of available data. **All time** loads every month. **Custom range** includes both dates, so choosing the same date twice shows a single day. The report URL retains the selection. A session belongs to the date of its first observed event. Browser numbers deduplicate visits within the same export, including across months. They can change after a refresh. Saved map positions stay in the current browser.

### Flowchart first choices

The **Flowchart** tab starts at the stats-or-system question, the first choice with more than one answer. It counts each browser’s first recorded answer to that question in the selected dates and traffic segment. Ribbon widths show browser counts, and the main continuation runs straight through each split. **Split share** is the default colour mode and compares each answer with the group that reached that question. **Overall share** compares each answer with everyone who answered the opening question. Hover over a ribbon to see both percentages. Grey ribbons show where no further answer was recorded. Backtracking and restarts end the first path. The tab opens with the whole Sankey fitted to the available screen. Drag or zoom to explore it, use **Fit all** to restore the overview, or select **Start** to focus on the first few choices. Browsers that only explore the visual map or enter the quiz further down and never answer the opening question fall outside this measure.

### Manual flowchart exploration

The **Flowchart** tab counts each flowchart page load with `map_tracking=1` and a document number as one tracked visit. The first mouse or single-finger drag that moves the main canvas at least 40 CSS pixels emits `flowchart_map_pan`. The first percentage uses tracked visits as its denominator. The second counts dragged visits with at least one later review click on a map card in that same document and session. Zooming, minimap navigation, quiz animations and search jumps are excluded. A click records an attempt to open a review.

The session export also includes estimated viewing stops as `flowchart_map_stop` with a `map_node` ID. After one second at rest at 25% zoom or higher, the site compares camera travel with the direction and length of nearby connections in either direction. It favours movement from the previous stop and skips ambiguous matches. The quiz Sankey uses explicit answers only.

On the **Traffic map**, the Flowchart selector switches between **Combined** (default), **Quiz only** and **Manual only**. It filters flowchart steps in the network and replay. Page views, clicks and session totals still cover the selected sessions. Question tooltips show quiz answers and inferred stops in the current mode. Dashed arrows connect inferred stops, solid arrows connect recorded steps and dotted lines show site structure. A book labelled “map card” represents an inferred stop on the flowchart. Opening its review produces a separate page view.

### Daily refresh

[Refresh analytics](https://github.com/Samreay/Samreay/actions/workflows/analytics.yml) runs at 08:37 UTC (18:37 Brisbane) and can also run manually on `master`. It uses GitHub OIDC and the `cosmic-export` workload identity pool in `cosmic-coding-analytics`. The provider restricts access to this workflow on this repository and branch. The export service account can run BigQuery jobs and read the GA4 dataset. Renaming the workflow or changing the default branch requires updating the provider condition.

- `scripts/analytics/sessions.sql` reads daily GA4 tables from 21 December 2026 onwards. Recomputing the full snapshot incorporates late events and keeps browser counts consistent across months. The query has a 1 GiB billing limit per run. Revisit the scan window if it approaches that limit.
- `scripts/analytics/export.mjs` selects fields for the report and resolves historical artist destinations using `artists.json`. It writes monthly JSON with one session per line. Raw visitor and session IDs, full destination URLs and arbitrary event parameters stay out of the files.
- The workflow commits changed months and their manifest, then calls the Pages workflow directly. Unchanged results skip both steps. The header shows the selected dates. Map guide shows the last changed export time.
- If data looks stale, check the latest workflow and Pages jobs, then check the available daily tables in BigQuery. Rerun **Refresh analytics** once a missing table arrives. Failed queries or incomplete exports leave the previous deployment available.

The catalogue in `astro-public/analytics/catalogue.json` supplies review metadata, quiz rules and initial map positions. It is a snapshot. Update it when changing the quiz or catalogue. Incoming page visits and clicks still appear for new titles using their slugs until metadata is added.

Run `node --test scripts/analytics/*.test.mjs` with dependencies and Playwright Chromium installed to exercise the export and report with local fixtures.
