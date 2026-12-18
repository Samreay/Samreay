---
name: book-review-template
description: >-
  Scaffolds out a new book review using a book or series name and the author.
  Use when the user is requesting a new review or a review scaffold or template.
---

# Book review template (Samreay)

## When this applies

The user names a **book** and **author** and wants a **new review stub** in `content/reviews/<slug>/index.md`, with links, blurb, and optional cover file.

## Content model (from existing reviews)

Create `content/reviews/<slug>/index.md` plus assets in the same folder.

### Front matter (YAML)

| Field | Required | Notes |
|-------|----------|--------|
| `title` | yes | Usually a review headline, e.g. `A Review of Author's 'Book Title'`. |
| `name` | yes | Short work title for cards / consistency (often the book or series name in quotes). |
| `auth` | yes | Author as credited (pen names, spacing as on listings). |
| `description` | yes | One line for the reviews list; can start from blurb + edit. |
| `date` | yes | `YYYY-MM-DD` (today unless user specifies). |
| `categories` | yes | Always `[reviews]`. |
| `review` | yes | Tier letter (site uses `S`, `A`, `B`, `C`, `F`, `π`, etc.). **Default for new stubs: `C`.** User may change after writing. |
| `weight` | yes | Numeric sort on tier list; use a temporary value (e.g. `50`) if final position is unknown. |
| `sentence` | yes | One-line hook, often the official tagline or the first sentence of the selected blurb. |
| `tags` | yes | Lowercase, hyphenated. Common: `in-progress`, `finished`, `litrpg`, `cultivation`, `isekai`, `slice-of-life`, `wholesome`, `sci-fi`, `cyberpunk`, `magic-school`, `female-lead`, `companion`, `kingdom-building`, `system-apocalypse`, `time-loops`, `crafting`, `hard-magic`, `lgbt`, `fanfic`, `parody`, `pf-adjacent`. Infer 2–6 from blurb + genre; user can edit. |
| `links` | when found | Keys under `links:` are indented **4 spaces** in this repo. Keys: `amazon` (Kindle/ebook URL—majority), `audible`, `royal_road`. Rare: `kindle` instead of `amazon`—prefer `amazon` for consistency. For **Amazon domain**: prefer **`amazon.com` (US)** over `amazon.com.au` or other regions when both list the same work; use a non-US storefront only if the US page is missing or clearly the wrong edition. Commented `# goodreads:` lines appear in some files—optional. |
| `aliases` | recommended | e.g. `aliases: [/reviews/<slug>]` for short URLs. Add extras only if user asks. |
| `short_title` | optional | Overrides list card `name` when `title` is long (see theme list layout). |
| `search_terms` | optional | Extra keywords for discoverability (series titles, first book name, etc.). |

### Body markdown

- Include a `## Blurb` section with the text selected in step 3. Use plain Markdown paragraphs by default.
- **Always** include a `## Thoughts` section after the blurb, with `### Pros` and `### Cons` containing sourced dot points. Leave review prose for the user to write unless they explicitly request it.
- Cover in-folder: `cover.jpg` or `cover.png` as a **page resource**. The list template matches `*cover*` in page resources; inline image example used elsewhere: `![](cover.jpg?class="img-smaller")`.

### Folder slug `<slug>`

- Lowercase, words separated by `_`, strip characters unsafe in paths (e.g. `beware_of_chicken`, `fifty_shades_of_grey`).
- Must match the directory name and typically the primary `aliases` entry.

## Workflow

### 1. Confirm target path

- Propose `content/reviews/<slug>/` from title; adjust if the user prefers a different slug.

### 2. Research links (web search)

Run searches (book title + author) to find:

1. **Royal Road** — `site:royalroad.com` (fiction page for the work).
2. **Audible** — `site:audible.com` audiobook or series page.
3. **Amazon Kindle / ebook** — Prefer **`amazon.com`** listings. Use `site:amazon.com` first; only fall back to `amazon.com.au` (or other) if US has no suitable ebook page. Prefer ebook/Kindle ASIN URLs like `/dp/...` or `/...-ebook/dp/...`.

If any source is missing (no RR, no audio, etc.), omit that key—do not invent URLs.

### 3. Source the blurb

- Use the source and edition the user requests for the blurb. If they supply the text, use that copy. If they leave the source open, prefer the matching Amazon product description and fall back to an official listing for the same work or edition.
- If the chosen source is inaccessible or the full text cannot be quoted from it, look for an author-written launch or release post for the same edition. Check places such as Reddit, the author's site, and Royal Road announcements. Use a launch post when it contains a matching copy and the applicable quotation rules allow it.
- Copy the full blurb verbatim when permitted. Preserve wording, punctuation, paragraph breaks, and lists when converting to Markdown. Start with the blurb text and put any source link after it.
- Use a short, permitted verbatim excerpt only after checking the author's posts for a full copy. Link to the complete blurb and tell the user what the scaffold contains. If you cannot verify an excerpt, leave a placeholder and link to the requested listing when available.
- Use the official tagline or a short hook for `sentence` and write a one-line summary for `description`.

### 4. Build `index.md`

- Fill all required front matter fields.
- Set `links` only with verified URLs.
- After front matter `---`, add an optional one-line reading-status stub if the user wants it, then `## Blurb` as sourced in step 3.
- **Always** add `## Thoughts` after the blurb and populate its `### Pros` and `### Cons` using the research workflow below. Preserve any review prose the user supplies.

### 5. Cover image

- From the Amazon page (or Audible), obtain a **high-resolution** cover image URL (direct image CDN URL, not the HTML page).
- Download into the review folder:

```bash
curl -fsSL -o "content/reviews/<slug>/cover.jpg" "<image-url>"
```

- If the file is PNG (check magic bytes or URL), use `cover.png` instead. **Final name must be** `cover.jpg` or `cover.png` only (no hashed filenames).
- If the book is not published on Amazon, check for other sources to find a cover image. Royal Road is a good backup.
- If no reliable image URL is available, skip the file and note it for the user.

### 6. Validate

- YAML indentation: spaces only; `links` child keys indented 4 spaces (matches existing reviews).
- No broken front matter quotes in `title` strings.
- Check the blurb against the requested source and edition, including punctuation and any promotional list. If the requested source is inaccessible, identify the copy used and say that the exact match could not be verified.


### 7. Thoughts

- Read accessible reader reviews on Royal Road, Amazon, and Audible. Use the available sources when a platform has no reviews or blocks access; do not invent reader opinions.
- Under `## Thoughts`, create `### Pros` and `### Cons` with concise dot points covering system mechanics or progression, plot and pacing, characters and dialogue, and worldbuilding where the reviews support them.
- Link each point to the review that supports it. Mark early-chapter impressions or later-book comments when the reading progress affects the claim, and retain disagreements between reviewers.
- Keep these as research notes from other readers, not the user's personal assessment. Do not write review paragraphs or turn the bullets into prose with the humanizer skill unless the user explicitly requests prose.

## Quick reference — minimal template

```markdown
---
title: "A Review of Author Name's 'Book Title'"
description: "One line for the reviews list."
date: YYYY-MM-DD
auth: Author Name
categories: [reviews]
review: C
weight: 50
name: "Book Title"
links:
    amazon: https://www.amazon.com/...
    audible: https://www.audible.com/...
    royal_road: https://www.royalroad.com/fiction/...
aliases: [/reviews/<slug>]
tags: [in-progress, litrpg]
sentence: "Official tagline or first hook sentence."
---

## Blurb

[Insert the blurb sourced in step 3.]

## Thoughts

### Pros

- [Specific strength paraphrased from a reader review, with a source link.]

### Cons

- [Specific weakness paraphrased from a reader review, with a source link.]

```

## Notes

- Default storefront for `links.amazon` is **US (`amazon.com`)** when a US listing exists; non-US only when necessary for the correct edition.
