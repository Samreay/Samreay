# Review engagement

## Goal

Compare outbound clicks for all review visitors and readers with at least 15 seconds of foreground time, while retaining short visits for analysis.

## Affected files and tasks

1. Mark the bounds of the review prose in `src/pages/reviews/[...slug].astro`.
2. In `src/components/Analytics.astro`, track foreground time, first input and the prose midpoint once per page load. Associate clicks with engagement only on that same page load.
3. Extend `scripts/verify-review-links.mjs` to cover the milestones, pause and resume, and clicks before and after engagement.
4. Document the GA4 exploration filters and denominators in `docs/review-analytics.md`.

## Verification

Run `npx astro check`, `GA_MEASUREMENT_ID=G-TEST000000 npm run build`, `npm run preview` and `node scripts/verify-review-links.mjs`. Check desktop and mobile reviews, isolation from other pages, and that analytics requests are intercepted during testing.

## Architectural decision

None. This extends the existing production-only GA4 integration.
