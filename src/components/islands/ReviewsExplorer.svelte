
<script lang="ts">
  import { tick } from 'svelte';
  import type { Post, ReviewTier } from '../../lib/types';
  import ReviewCard from '../ReviewCard.svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { captureElement } from '../../lib/screenshot';
  import { searchTracker, trackFilter } from '../../lib/reviewAnalytics';

  type Layout = 'wide' | 'cover' | 'tier';
  type Props = {
    posts: Post[];
    totalReviews: number;
  };

  let { posts, totalReviews }: Props = $props();

  const TIER_DESCRIPTIONS: Record<ReviewTier, string> = {
    'π': 'I wrote this. Opinion is biased.',
    S: 'Love to pieces',
    A: 'Amazing, I follow chapter updates',
    B: 'Very nice, I read when new books drop',
    C: 'Good read but lower in TBR',
    D: "Didn't grip me",
    F: 'Dropped these',
  };

  const LINK_TAG_MAP: Record<string, string> = {
    amazon: 'amazon',
    audible: 'audio',
  };

  // Augment posts with derived tags (extra link-derived tags + 'finished').
  const augmentedPosts = $derived.by(() => {
    return posts.map((post) => {
      const extras: string[] = [];
      for (const link of post.links) {
        const t = LINK_TAG_MAP[link.name];
        if (t) extras.push(t);
      }
      const finished =
        !post.tags.includes('in-progress') && !post.tags.includes('finished')
          ? ['finished']
          : [];
      return { ...post, tags: [...post.tags, ...extras, ...finished] };
    });
  });

  const allTags = $derived(
    Array.from(new Set(augmentedPosts.flatMap((p) => p.tags))).sort()
  );

  // Initial layout default depends on screen width — guard for SSR.
  const defaultLayout: Layout =
    typeof globalThis !== 'undefined' &&
    (globalThis as { screen?: { width: number } }).screen?.width !== undefined &&
    (globalThis as { screen: { width: number } }).screen.width > 1280
      ? 'wide'
      : 'cover';

  function slugFromAbslink(abslink: string): string {
    return abslink.replace(/\/$/, '').split('/').pop() ?? abslink;
  }

  // Read URL state synchronously so we don't flash unfiltered cards on mount.
  function readInitialState(): {
    layout: Layout;
    byRank: boolean;
    activations: Record<string, boolean>;
    searchTerm: string;
    readingList: SvelteSet<string>;
    showReadingList: boolean;
    copyButtonsFromUrl: boolean;
    showCopyButtons: boolean;
  } {
    const out = {
      layout: defaultLayout,
      byRank: true,
      activations: {} as Record<string, boolean>,
      searchTerm: '',
      readingList: new SvelteSet<string>(),
      showReadingList: false,
      copyButtonsFromUrl: false,
      showCopyButtons: false,
    };
    if (typeof window === 'undefined') return out;
    const params = new URLSearchParams(window.location.search);
    const copyButtonsParam = params.get('sam');
    const copyButtonsStorageKey = 'reviews-copy-buttons';
    out.copyButtonsFromUrl = copyButtonsParam === '1';
    out.showCopyButtons = out.copyButtonsFromUrl;
    try {
      if (copyButtonsParam === '1') {
        window.localStorage.setItem(copyButtonsStorageKey, '1');
      } else if (copyButtonsParam === '0') {
        window.localStorage.removeItem(copyButtonsStorageKey);
      } else if (copyButtonsParam === null) {
        out.showCopyButtons = window.localStorage.getItem(copyButtonsStorageKey) === '1';
      }
    } catch {
      // The URL still controls the buttons when storage is unavailable.
    }
    if (params.has('o')) out.byRank = params.get('o') === '1';
    if (params.has('l')) out.layout = params.get('l') as Layout;
    if (params.has('include')) {
      for (const t of params.get('include')!.split('_').filter(Boolean)) {
        out.activations[t] = true;
      }
    }
    if (params.has('exclude')) {
      for (const t of params.get('exclude')!.split('_').filter(Boolean)) {
        out.activations[t] = false;
      }
    }
    if (params.has('reading-list')) {
      const slugs = params.get('reading-list')!.split('~').filter(Boolean);
      out.readingList = new SvelteSet(slugs);
      if (slugs.length > 0) out.showReadingList = true;
    } else {
      // Fall back to localStorage if no URL param
      try {
        const stored = window.localStorage.getItem('reading-list');
        if (stored) {
          out.readingList = new SvelteSet(JSON.parse(stored) as string[]);
        }
      } catch {
        // ignore parse errors
      }
    }
    return out;
  }
  const initial = readInitialState();

  let layout = $state<Layout>(initial.layout);
  let byRank = $state(initial.byRank);
  let tagActivations = $state<Record<string, boolean>>({ ...initial.activations });
  let searchTerm = $state(initial.searchTerm);
  let readingList = $state<SvelteSet<string>>(initial.readingList);
  let showReadingList = $state(initial.showReadingList);

  // Sync state → URL whenever any of these change.
  $effect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (initial.copyButtonsFromUrl) params.set('sam', '1');
    if (!byRank) params.set('o', '0');
    if (layout !== defaultLayout) params.set('l', layout);
    const include: string[] = [];
    const exclude: string[] = [];
    for (const [k, v] of Object.entries(tagActivations)) {
      if (v === true) include.push(k);
      else if (v === false) exclude.push(k);
    }
    if (include.length) params.set('include', include.join('_'));
    if (exclude.length) params.set('exclude', exclude.join('_'));
    const rlSlugs = Array.from(readingList);
    if (rlSlugs.length) params.set('reading-list', rlSlugs.join('~'));
    const args = params.toString();
    const newUrl = `${location.origin}${location.pathname}${args ? '?' + args : ''}`;
    history.pushState({ path: newUrl }, '', newUrl);

    // Also persist reading list to localStorage
    try {
      window.localStorage.setItem('reading-list', JSON.stringify(rlSlugs));
    } catch {
      // ignore storage errors
    }
  });

  function toggleBookmark(slug: string) {
    if (readingList.has(slug)) {
      readingList.delete(slug);
      // Un-bookmarking the last book hides the reading-list toggle, so drop
      // the filter too or the user is stranded on an empty, unescapable view.
      if (readingList.size === 0) showReadingList = false;
    } else {
      readingList.add(slug);
    }
  }

  function clearReadingList() {
    const wasFiltered = showReadingList;
    readingList.clear();
    showReadingList = false;
    if (wasFiltered) trackFilter('reading_list', 'clear', visiblePosts.length);
  }

  function toggleReadingList() {
    showReadingList = !showReadingList;
    trackFilter('reading_list', showReadingList ? 'on' : 'off', visiblePosts.length);
  }

  function clickTag(tag: string) {
    if (tag in tagActivations) {
      if (tagActivations[tag] === true) {
        tagActivations = { ...tagActivations, [tag]: false };
      } else {
        const next = { ...tagActivations };
        delete next[tag];
        tagActivations = next;
      }
    } else {
      tagActivations = { ...tagActivations, [tag]: true };
    }
    const action = tagActivations[tag] === true ? 'include' : tagActivations[tag] === false ? 'exclude' : 'remove';
    trackFilter(`tag_${action}`, tag, visiblePosts.length);
  }

  function reset() {
    const wasFiltered = discoverySource !== 'review_listing';
    tagActivations = {};
    searchTerm = '';
    layout = defaultLayout;
    byRank = true;
    showReadingList = false;
    if (wasFiltered) trackFilter('reset', 'all', visiblePosts.length);
  }

  // Screenshot export: capture the whole card list (not just the viewport)
  // and download it as webp. Heavy lifting lives in lib/screenshot.ts, which
  // dynamic-imports snapdom on first use (ADR-011).
  let capturing = $state(false);
  let captureFailed = $state(false);

  async function screenshot() {
    if (capturing || visiblePosts.length === 0) return;
    capturing = true;
    captureFailed = false;
    // Flush the DOM (spinner + .screenshotting neutralization class) and let
    // it paint before capture blocks the main thread.
    await tick();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      // Tier needs the wrapper (all tier rows); wide/cover capture the inner
      // grid to skip the side gutters and the grid's collapsed-out mt-20,
      // which would otherwise misalign the clone.
      const root = document.querySelector<HTMLElement>(
        layout === 'tier' ? '#all-card-wrapper' : '[data-capture-root]'
      );
      if (root) await captureElement(root, layout);
    } catch (err) {
      console.error('Screenshot failed:', err);
      captureFailed = true;
      setTimeout(() => (captureFailed = false), 4000);
    } finally {
      capturing = false;
    }
  }

  const visiblePosts = $derived.by(() => {
    const term = searchTerm.toLowerCase();
    const words = term ? term.split(/\s+/).filter(Boolean) : [];
    return augmentedPosts
      .filter((post) => {
        // Reading list filter
        if (showReadingList && !readingList.has(slugFromAbslink(post.abslink))) {
          return false;
        }
        for (const [tag, active] of Object.entries(tagActivations)) {
          if (active === true && !post.tags.includes(tag)) return false;
          if (active === false && post.tags.includes(tag)) return false;
        }
        if (words.length) {
          for (const w of words) {
            if (!post.search_term.includes(w)) return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (layout === 'tier' || byRank) return a.weight - b.weight;
        return a.date < b.date ? 1 : -1;
      });
  });

  const search = searchTracker('search', () => visiblePosts.length);
  // Attribute a single click once, even when filters are combined.
  const discoverySource = $derived.by(() => {
    if (searchTerm.trim()) return 'search';
    if (showReadingList) return 'reading_list';
    if (Object.keys(tagActivations).length) return 'tag_filter';
    return 'review_listing';
  });

  const groupedPosts = $derived.by(() => {
    if (layout !== 'tier') return [{ tier: null as ReviewTier | null, posts: visiblePosts }];
    const groups: { tier: ReviewTier; posts: Post[] }[] = [];
    let current: { tier: ReviewTier; posts: Post[] } | null = null;
    for (const post of visiblePosts) {
      if (!current || current.tier !== post.review) {
        current = { tier: post.review, posts: [] };
        groups.push(current);
      }
      current.posts.push(post);
    }
    return groups;
  });

  function activeClass(tag: string): string {
    if (Object.keys(tagActivations).length === 0) return 'active-nan';
    if (tagActivations[tag] === true) return 'active-true';
    if (tagActivations[tag] === false) return 'active-false';
    return 'active-undefined';
  }

  // Markdown formats shared by the copy buttons and keyboard shortcuts.
  function shortSummary(post: Post): string {
    let sb = `* **${post.name}**: ([review](${post.abslink}), `;
    for (const link of post.links) sb += `[${link.name}](${link.link}), `;
    return sb.slice(0, -2) + `): ${post.description}\n`;
  }
  function longSummary(post: Post): string {
    let sb = `### **${post.name}** ｜  by *${post.author}*\n\n**Links:** [review](${post.abslink}), `;
    for (const link of post.links) sb += `[${link.name}](${link.link}), `;
    sb = sb.slice(0, -2) + '\n\n';
    sb += `**Summary:** ${post.description}\n\n`;
    sb += `**Hook:** ${post.sentence}\n\n*********\n`;
    return sb;
  }
  function superShortSummary(post: Post): string {
    let sb = `* **${post.name}**: [review](${post.abslink}), `;
    for (const link of post.links) sb += `[${link.name}](${link.link}), `;
    return sb.slice(0, -2) + '\n';
  }
  function superDuperShortSummary(post: Post): string {
    return `* [**${post.name}**](${post.abslink}) by ${post.author}\n`;
  }

  const copyFormats = [
    { key: 'X', label: 'Titles', format: superDuperShortSummary },
    { key: 'x', label: 'Links', format: superShortSummary },
    { key: 'c', label: 'Summary', format: shortSummary },
    { key: 'C', label: 'Full', format: longSummary },
  ];

  const copyFeedbackDuration = 750;
  let copyFeedback = $state<{ key: string; succeeded: boolean } | null>(null);
  let copyAttempt = 0;

  $effect(() => {
    if (!copyFeedback) return;
    const timer = setTimeout(() => (copyFeedback = null), copyFeedbackDuration);
    return () => clearTimeout(timer);
  });

  async function copySummaries(format: (post: Post) => string) {
    const text = visiblePosts.map(format).join('');
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return;
    }

    // The Clipboard API is unavailable over HTTP when testing from a phone on the LAN.
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.className = 'fixed top-0 left-0 opacity-0 pointer-events-none';
    const focused = document.activeElement;
    document.body.append(field);
    try {
      field.select();
      field.setSelectionRange(0, text.length);
      if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
    } finally {
      field.remove();
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    }
  }

  async function copyFromButton(key: string, format: (post: Post) => string) {
    const attempt = ++copyAttempt;
    copyFeedback = null;
    let succeeded = true;
    try {
      await copySummaries(format);
    } catch {
      succeeded = false;
    }
    if (attempt === copyAttempt) copyFeedback = { key, succeeded };
  }

  $effect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: KeyboardEvent) => {
      // Don't hijack modifier combos (Cmd+S = save page) or typing in the
      // search box / other fields.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        void screenshot();
        return;
      }
      const option = copyFormats.find(({ key }) => key === e.key);
      if (option) void copySummaries(option.format).catch(() => {});
    };
    window.addEventListener('keypress', handler);
    return () => window.removeEventListener('keypress', handler);
  });
</script>

<div id="preamble">
  <p>
    {totalReviews} reviews with <em>my</em> rankings based on what I personally enjoy
    reading. You may have opposite tastes. The below inputs should make finding
    something easier. If you have questions, recommendations, or want to know when
    new reviews or releases are out, join the
    <a
      href="https://discord.gg/tfn4HVEaDz"
      class="font-bold"
      style="color: #7289da"
    >discord</a>.
  </p>
</div>

<div id="toggle-input" class="max-w-7xl mx-auto">
  <div class="justify-center flex flex-wrap items-center">
    {#each ['wide', 'cover', 'tier'] as opt, i (opt)}
      {@const isActive = layout === opt}
      {@const rounded = i === 0 ? 'rounded-l-md' : ''}
      <label
        for={`layout_${opt}`}
        class="inline-flex items-center py-2 rounded-md cursor-pointer text-gray-100"
      >
        <input
          id={`layout_${opt}`}
          checked={isActive}
          name="layout"
          type="radio"
          value={opt}
          class="hidden peer"
          onclick={() => (layout = opt as Layout)}
        />
        <span class="px-4 py-2 {rounded} {isActive ? 'bg-main-700' : 'bg-gray-700'}"
          >{opt === 'tier' ? 'Tier List' : opt[0].toUpperCase() + opt.slice(1)}</span
        >
      </label>
    {/each}
    <a
      href="/reviews/flowchart/"
      class="inline-flex items-center py-2 rounded-md cursor-pointer text-gray-100"
    >
      <span class="px-4 py-2 rounded-r-md bg-gray-700">Flowchart</span>
    </a>

    <label
      for="sort-order"
      class="pl-4 inline-flex items-center p-2 rounded-md cursor-pointer text-gray-100"
    >
      <input
        id="sort-order"
        type="checkbox"
        checked={byRank}
        class="hidden peer"
        onclick={(e) => (byRank = (e.currentTarget as HTMLInputElement).checked)}
      />
      <span class="px-4 py-2 rounded-l-md {byRank ? 'bg-main-700' : 'bg-gray-700'}"
        >Rank</span
      >
      <span class="px-4 py-2 rounded-r-md {byRank ? 'bg-gray-700' : 'bg-main-700'}"
        >Recent</span
      >
    </label>
    <input
      oninput={(e) => {
        searchTerm = e.currentTarget.value;
        search.change(!!searchTerm.trim());
      }}
      onblur={search.flush}
      type="text"
      id="search-input"
      name="search"
      value={searchTerm}
      class="bg-gray-800 rounded-md text-gray-100 m-2"
      placeholder="Search..."
    />
    {#if readingList.size > 0}
      <button
        type="button"
        class="inline-flex items-center gap-1 m-2 px-4 py-2 rounded-md cursor-pointer text-gray-100
               {showReadingList ? 'bg-yellow-600 hover:bg-yellow-500' : 'bg-gray-700 hover:bg-main-700'}"
        onclick={toggleReadingList}
        title={showReadingList ? 'Show all reviews' : 'Show reading list only'}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 26"
          width="16"
          height="16"
          fill={showReadingList ? 'currentColor' : 'none'}
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          class="inline-block"
        >
          <path d="M5 2a2 2 0 0 0-2 2v20l9-4 9 4V4a2 2 0 0 0-2-2H5z" />
        </svg>
        Reading List ({readingList.size})
      </button>
      <button
        type="button"
        class="inline-flex items-center m-2 px-4 py-2 bg-gray-700 hover:bg-red-700 rounded-md cursor-pointer text-gray-100"
        onclick={clearReadingList}
        title="Remove all books from your reading list"
      >
        Clear Reading List
      </button>
    {/if}
    <button
      type="button"
      class="inline-flex items-center gap-2 m-2 px-4 py-2 bg-gray-700 hover:bg-main-700 rounded-md cursor-pointer text-gray-100 disabled:opacity-50 disabled:cursor-default disabled:hover:bg-gray-700"
      onclick={screenshot}
      disabled={capturing || visiblePosts.length === 0}
      title="Screenshot"
      aria-label="Download a screenshot of the current view"
    >
      {#if capturing}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
          class="animate-spin"
        >
          <path d="M21 12a9 9 0 1 1-6.219-8.56" />
        </svg>
        Capturing…
      {:else if captureFailed}
        Failed — retry
      {:else}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path
            d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
          />
          <circle cx="12" cy="13" r="4" />
        </svg>
      {/if}
    </button>
    <button
      type="button"
      class="inline-flex items-center m-2 px-4 py-2 bg-gray-700 hover:bg-main-700 rounded-md cursor-pointer text-gray-100"
      onclick={reset}>Reset</button
    >
  </div>
  {#if initial.showCopyButtons}
    <div class="mt-2 text-center">
      <div
        role="group"
        aria-label="Copy shown reviews as Markdown"
        class="inline-flex"
        style:--copy-pulse-duration={`${copyFeedbackDuration}ms`}
      >
        {#each copyFormats as { key, label, format } (key)}
          {@const feedback = copyFeedback?.key === key ? copyFeedback : null}
          <button
            type="button"
            class="min-h-11 min-w-11 cursor-pointer bg-gray-700 px-2 py-2 text-gray-100 first:rounded-l-md last:rounded-r-md enabled:hover:bg-gray-600 disabled:cursor-default disabled:opacity-50 xs:px-4"
            class:copy-succeeded={feedback?.succeeded === true}
            class:copy-failed={feedback?.succeeded === false}
            disabled={visiblePosts.length === 0}
            onclick={() => copyFromButton(key, format)}
          >{label}</button>
        {/each}
      </div>
      <p class="sr-only" role="status">
        {#if copyFeedback}
          {copyFeedback.succeeded ? 'Copied to clipboard.' : 'Couldn’t copy. Try again.'}
        {/if}
      </p>
    </div>
  {/if}
</div>

<style>
  .copy-succeeded {
    --copy-pulse-color: var(--color-main-700);
  }

  .copy-failed {
    --copy-pulse-color: var(--color-red-700);
  }

  .copy-succeeded,
  .copy-failed {
    animation: copy-pulse var(--copy-pulse-duration) ease-in-out;
  }

  @keyframes copy-pulse {
    32% {
      background-color: var(--copy-pulse-color);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .copy-succeeded,
    .copy-failed {
      animation: none;
      background-color: var(--copy-pulse-color);
    }
  }
</style>

<div id="tags" class="tag-list max-w-7xl mx-auto mt-6 mb-6">
  {#each allTags as tag (tag)}
    <button
      type="button"
      class="tag tag-{tag} {activeClass(tag)}"
      onclick={() => clickTag(tag)}
    >
      <span>{tag}</span>
    </button>
  {/each}
</div>

{#snippet cards(posts: Post[])}
  {#each posts as post (post.link)}
    <!-- No bookmark button in tier mode: the 150px tiles are too small
         for the overlay and the board should read as covers only. -->
    <ReviewCard
      {post}
      {layout}
      isBookmarked={readingList.has(slugFromAbslink(post.abslink))}
      onToggleBookmark={layout === 'tier' ? undefined : toggleBookmark}
    />
  {/each}
{/snippet}

<div
  id="all-card-wrapper"
  data-discovery-source={discoverySource}
  data-placement={layout}
  class="{layout === 'tier' ? 'mt-8 flex flex-col gap-1' : ''}
         {capturing ? 'screenshotting' : ''}"
>
  {#each groupedPosts as group, gi (group.tier ?? gi)}
    {#if layout === 'tier' && group.tier}
      <!-- overflow-clip (not -hidden) so the sticky label still works:
           overflow:hidden makes this row the sticky element's scroll
           container, which never scrolls, so the label would never stick. -->
      <section
        class="tier-row flex rounded-md overflow-clip"
        style:--tier-tone={group.tier === 'S' ? '#3b82f6' : 'var(--color-' + group.tier + '-500)'}
        aria-label="Tier {group.tier}"
      >
        <div
          class="tier-label flex-none w-16 sm:w-28 flex flex-col justify-center"
        >
          <!-- Sticky keeps the tier letter visible while scrolling tall
               tiers (C spans several screens). Both insets matter: bottom-4
               pins the (flex-centered, so initially below the fold) label
               near the viewport bottom while entering a tall row, top-4
               takes over when scrolling past. Small offsets only — a large
               one (e.g. 40vh) shoves the label of short rows that sit above
               the line to the cell bottom instead of centering. -->
          <div class="sticky top-4 bottom-4 flex flex-col items-center gap-1 p-2 text-center">
            <span class="text-3xl sm:text-5xl font-bold text-gray-100">{group.tier}</span>
            <span class="sr-only sm:not-sr-only text-sm leading-tight text-gray-100/80">
              {TIER_DESCRIPTIONS[group.tier]}
            </span>
          </div>
        </div>
        <div
          class="tier-grid grow grid content-start gap-1 px-1
                 grid-cols-3 sm:grid-cols-cover-cards-tier"
        >
          {@render cards(group.posts)}
        </div>
      </section>
    {:else}
      {@const cols =
        layout === 'wide'
          ? 'sm:grid-cols-wide-cards grid-cols-wide-cards-mobile'
          : 'grid-cols-cover-cards-mobile sm:grid-cols-cover-cards'}
      <div
        data-capture-root
        class="container mx-auto justify-center grid mt-20 gap-4 sm:gap-12 {cols}"
      >
        {@render cards(group.posts)}
      </div>
    {/if}
  {/each}
</div>
