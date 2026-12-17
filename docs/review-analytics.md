# Review click-through in GA4

## Deployment

The Pages workflow reads the `GA_MEASUREMENT_ID` repository variable on pushes to
`master`. Set it under **Settings → Secrets and variables → Actions → Variables**.
After changing it, publish a new build. The ID is visible in published HTML.
Leave the variable unset on forks to omit analytics. The browser also checks the
origin against `site` in `astro.config.mjs` before loading the tag.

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

The end event fires once per page load when the lower buttons enter the viewport. Someone scrolling past can trigger it. It measures exposure to the buttons, and cannot confirm reading. Analytics blockers and leaving before the tag loads can also affect counts.

## Which buttons work best?

Filter a separate table to `review_outbound_click`. Use **Link domain** for the destination or **Link ID** for a specific button, such as `review-summary-amazon` or `review-after_review-royal_road`. Compare **Total users** to **Event count** to see repeat clicks.

For separate breakdowns by platform and placement, register `book_platform` and `link_position` as [event-scoped custom dimensions](https://support.google.com/analytics/answer/14240153) in Admin → Custom definitions. The position is either `summary` or `after_review`. The review slug is also sent as `review_id`. The main percentage uses built-in dimensions and works without these custom definitions.
