import { setupPeriod } from './period.js';
import { showDiscovery, suspicious } from './discovery.js';
import { attachFlowchartChoices } from './flowchart.js';
import { attachCTR } from './reviews.js';

try {
  localStorage.setItem('sam', '1');
} catch {
  // The report can still load when browser storage is unavailable.
}

async function fetchJSON(path, digest) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error('Could not fetch ' + path);
  const bytes = await response.arrayBuffer();
  if (digest && crypto.subtle) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('') !== digest)
      throw new Error('Data is still updating.');
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function load() {
  const [manifest, catalogue] = await Promise.all([fetchJSON('./data/manifest.json'), fetchJSON('./catalogue.json')]);
  const files = manifest.files;
  if (!files.length || files.some((f) => !/^\d{4}-\d{2}$/.test(f.month))) throw Error('Invalid months');
  async function readMonth(file) {
    const rows = await fetchJSON('./data/' + file.month + '.json?v=' + file.digest, file.digest);
    if (rows.length !== file.sessions) throw Error('Incomplete month');
    return rows;
  }
  const updated =
    'Updated ' + new Date(manifest.updated).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' });
  document.getElementById('stamp').title = updated;
  document.getElementById('refreshTime').textContent = updated + ' · BigQuery daily export';
  const render = mount(catalogue);
  await setupPeriod(files, readMonth, (rows, label) => {
    document.querySelector('.wrap').hidden = false;
    document.getElementById('loading').hidden = true;
    render(rows, label);
  });
}

load().catch((error) => {
  console.error(error);
  document.querySelector('.wrap').hidden = true;
  const status = document.getElementById('loading');
  status.hidden = false;
  status.querySelector('strong').textContent = 'Could not load the traffic report.';
  status.querySelector('a').hidden = false;
});

function mount({ names, questions, books, rules, layout: embedded }) {
  const $ = (id) => document.getElementById(id),
    esc = (s) =>
      String(s ?? '').replace(
        /[&<>"']/g,
        (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k]
      );
  const fmt = (n) => n.toLocaleString('en-AU'),
    pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + '%' : '—'),
    uniq = (a) => [...new Set(a)];
  const pretty = (s) =>
    String(s || 'Unknown')
      .replace(/[_-]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  const title = (k) => (Object.hasOwn(names, k) && names[k]) || pretty(k);
  function page(e) {
    const key = e.path?.replace(/\/+$/, '') || (e.path ? '' : '?'),
      slug = key.split('/')[2];
    const section = key.split('/')[1],
      article = slug && ['blogs', 'tutorials'].includes(section);
    const type = article
      ? section === 'blogs'
        ? 'Blog post'
        : 'Tutorial'
      : {
          '': 'Home',
          '?': 'Unknown page',
          '/reviews': 'Reviews',
          '/reviews/flowchart': 'Flowchart',
          '/reviews/book-magnets': 'Book magnets',
        }[key] || (/^\/reviews\/[^/]+$/.test(key) ? 'Book review' : pretty(section));
    const label = article
      ? String(e.title || '').replace(/ - Samuel Hinton$/, '') || pretty(key.split('/').at(-1))
      : type === 'Book review'
        ? title(slug)
        : type;
    return { key, type, label, detail: article || type === 'Book review' ? label : key || 'Home' };
  }

  function session(r, i) {
    const ev = r.journey,
      clicks = [],
      path = [];
    let views = 0;
    for (const e of ev) {
      if (e.event === 'page_view') {
        views++;
        const p = page(e);
        if (path.at(-1)?.key !== p.key) path.push(p);
      }
      if (artistClick(e)) {
        e.platform = e.artist_platform || 'unknown';
        clicks.push(e);
      }
      if (homeBookClick(e)) clicks.push({ ...e, platform: 'My books' });
      if (e.event === 'review_outbound_click') clicks.push(e);
    }
    return {
      id: i + 1,
      day: r.day,
      score: r.score ?? 0,
      reasons: r.reasons ?? [],
      rawViews: r.raw_views ?? views,
      device: r.device,
      channel: r.channel,
      browser: r.browser_no,
      ga: r.engaged,
      reader: ev.some((e) => e.event === 'review_engaged'),
      ev,
      views,
      path,
      clicks,
    };
  }
  function options(id, label, items, display = (s) => s) {
    $(id).replaceChildren(
      new Option(label, ''),
      ...uniq(items)
        .sort()
        .map((s) => new Option(display(s), s))
    );
  }
  function init(sessions) {
    data = sessions;
    $('start')
      .querySelectorAll('optgroup')
      .forEach((group) => group.remove());
    $('start').length = 5;
    for (const label of ['Blogs', 'Blog post', 'Tutorials', 'Tutorial', 'Artists'])
      $('start').add(new Option(label === 'Artists' ? 'Artist directory' : label, label));
    const books = uniq(data.flatMap((s) => s.path.filter((p) => p.type === 'Book review').map((p) => p.key))).sort(
      (a, b) => title(a.split('/')[2]).localeCompare(title(b.split('/')[2]))
    );
    const group = document.createElement('optgroup');
    group.label = 'Specific review';
    for (const k of books) group.append(new Option(title(k.split('/')[2]), k));
    $('start').append(group);
    for (const type of ['Blog post', 'Tutorial']) {
      const list = new Map(data.flatMap((s) => s.path.filter((p) => p.type === type).map((p) => [p.key, p.label])));
      const g = document.createElement('optgroup');
      g.label = type === 'Blog post' ? 'Specific post' : 'Specific tutorial';
      for (const [k, name] of [...list].sort((a, b) => a[1].localeCompare(b[1]))) g.append(new Option(name, k));
      if (list.size) $('start').append(g);
    }
    options(
      'channel',
      'All channels',
      data.map((s) => s.channel)
    );
    options(
      'device',
      'All devices',
      data.map((s) => s.device),
      pretty
    );
    options(
      'platform',
      'All platforms',
      data.flatMap((s) => s.clicks.map((e) => pretty(e.platform)))
    );
    reset();
    refreshArtists();
    homeBookSummary();
  }
  let data,
    selected,
    filter = null,
    collapsed = new Set(),
    nodes,
    edges,
    traces,
    focus = null,
    player = null;
  const paths = {
    discovery: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z',
    map: 'M6 7l11 5M6 17l11-5 M6 4a3 3 0 1 0 .1 0 M6 14a3 3 0 1 0 .1 0M18 9a3 3 0 1 0 .1 0',
    flowchart: 'M3 8v8m18-12v6m0 4v6M3 10c9 0 9-3 18-3M3 14c9 0 9 3 18 3',
    bars: 'M4 20V10h3v10z M11 20V4h3v16z M18 20V13h3v7z',
    upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
    help: 'M12 3a9 9 0 1 0 .1 0 M9 9c0-4 7-3 6 0-.3 2-3 2-3 5m0 3v.2',
    filter: 'M3 7h4m4 0h10M3 17h10m4 0h4M9 5a2 2 0 1 1-.1 0M15 15a2 2 0 1 1-.1 0',
    play: 'M6 4l13 8-13 8z',
    pause: 'M7 5v14M17 5v14',
    stop: 'M6 6h12v12H6z',
    minus: 'M5 12h14',
    plus: 'M5 12h14M12 5v14',
    fit: 'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4M9 9h6v6H9z',
    full: 'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6',
    sessions: 'M3 12h4l3-8 4 16 3-8h4',
    users: 'M9 4a4 4 0 1 0 .1 0M2 20v-2q0-4 7-4t7 4v2M16 5q6 3 0 6m2 3q4 1 4 6',
    eye: 'M2 12Q12-3 22 12Q12 27 2 12M12 9a3 3 0 1 0 .1 0',
    out: 'M5 19 19 5M6 5h13v13',
    click: 'M5 5l15 6-6 2 5 6-2 2-6-6-2 6z',
    rate: 'M5 19 19 5M7 4a3 3 0 1 0 .1 0M17 14a3 3 0 1 0 .1 0',
    Home: 'M3 10l9-7 9 7v10h-6v-6H9v6H3z',
    Reviews: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    Artists: 'M4 4h16v16H4zM4 16l5-6 5 6 3-3 3 3M15 8h1',
    Blogs: 'M5 3h10l4 4v14H5zM9 10h6M9 14h6M9 18h4',
    Tutorials: 'M7 6l-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
    'Book magnets': 'M5 4v10a7 7 0 0 0 14 0V4h-4v10a3 3 0 0 1-6 0V4zM5 9h4m6 0h4',
    Amazon: 'M2 16q9 7 19 0m-4 0h4v4M8 8q0-4 7-3v9M15 9q-9-1-7 4 2 3 7-1',
    Audible: 'M2 12l10 7 10-7M6 12q6-8 12 0M9 13q3-4 6 0',
    Webnovel: 'M3 6l4 13 5-11 5 11 4-13',
    'Royal Road': 'M2 6l5 5 5-8 5 8 5-5-3 11H5zM6 20h12',
  };
  function icon(id, w = 16) {
    return `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="${['play', 'stop'].includes(id) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[id] || paths.out}"/></svg>`;
  }
  document.querySelectorAll('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
  let resumeOverview = false;
  const tabs = [...document.querySelectorAll('nav [role=tab]')];
  function tab(panel) {
    if (panel !== 'traffic' && !$('traffic').hidden) {
      resumeOverview = !!player && mapInteractive();
      pausePhysics();
      stop();
    }
    for (const button of tabs) {
      const key = button.getAttribute('aria-controls');
      $(key).hidden = key !== panel;
      button.setAttribute('aria-selected', key === panel);
    }
    if (panel === 'traffic' && resumeOverview && !player) {
      resumeOverview = false;
      startAnimation(1, true);
    }
  }
  tabs.forEach((button, i) => {
    button.onclick = () => {
      const key = button.getAttribute('aria-controls');
      tab(key);
      history.replaceState(null, '', '#' + key);
    };
    button.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      next.click();
      next.focus();
    };
  });
  const palette = {
    own: '#ff978c',
    blog: '#edbd7c',
    tutorial: '#80d9ff',
    artist: '#ef9eca',
    site: '#87b5ff',
    book: '#6ee0c9',
    quiz: '#b396ff',
    Amazon: '#ffc07f',
    'Royal Road': '#70c8fc',
    Audible: '#ff976d',
    Webnovel: '#f697c1',
    out: '#f3be75',
  };
  const color = (n) =>
    n.kind === 'out' ? (Object.hasOwn(palette, n.name) ? palette[n.name] : palette.out) : palette[n.kind];
  const groupNames = {
    blog: 'Blog posts',
    tutorial: 'Tutorials',
    artist: 'Artists',
    quiz: 'Flowchart',
    book: 'Book reviews',
    own: 'My books',
  };
  const groupIcons = {
    blog: 'Blogs',
    tutorial: 'Tutorials',
    artist: 'Artists',
    quiz: 'map',
    book: 'Reviews',
    own: 'Reviews',
  };
  const localOutlet = (n) => n.kind === 'artist' || n.kind === 'own';
  const outbound = (n) => n.kind === 'out' || localOutlet(n);
  const homeBookClick = (e) => e.event === 'home_book_click';
  const volumes = ['Soul Relic', 'Scion of Storms', 'Sanctuary', 'Shieldsmith', 'Siegebreaker', 'Sovereign'];
  const coverName = (e) => String(e.home_book_title || volumes[e.book_volume - 1] || 'Unknown cover');
  function homeBookSummary() {
    const entry = () => ({ users: new Set(), sessions: new Set(), clicks: 0 });
    const rows = new Map(volumes.map((name) => [name, entry()])),
      total = entry(),
      viewers = new Set();
    let views = 0;
    for (const s of data)
      for (const e of s.ev) {
        if (e.event === 'page_view' && e.path === '/' && e.home_tracked) {
          views++;
          viewers.add(s.browser);
        }
        if (!homeBookClick(e)) continue;
        const name = coverName(e);
        if (!rows.has(name)) rows.set(name, entry());
        for (const row of [rows.get(name), total]) {
          row.clicks++;
          row.users.add(s.browser);
          row.sessions.add(s.id);
        }
      }
    const rate = (r) => pct([...r.users].filter((id) => viewers.has(id)).length, viewers.size);
    const available = views || total.clicks;
    const value = (n) => (available ? fmt(n) : '—');
    const stats = [
      ['Home views', views],
      ['Home browsers', viewers.size],
      ['Books clicked', [...rows.values()].filter((r) => r.clicks).length],
      ['Cover clicks', total.clicks],
      ['Clicking browsers', total.users.size],
      ['Visitor click rate', rate(total)],
    ];
    $('homeStats').innerHTML = stats
      .map(([label, n]) => `<div class=stat><small>${label}</small><b>${value(n)}</b></div>`)
      .join('');
    const line = (name, r, i) =>
      `<tr><th scope=row>${i < volumes.length ? '<span>' + String(i + 1).padStart(2, '0') + '</span>' : ''}${esc(name)}</th><td>${value(r.users.size)}</td><td>${value(r.sessions.size)}</td><td>${value(r.clicks)}</td><td>${rate(r)}</td></tr>`;
    $('homeRows').innerHTML = [...rows].map(([name, r], i) => line(name, r, i)).join('');
    $('homeTotal').innerHTML = line('All books', total);
    const incomplete = rows.has('Unknown cover') || (!views && total.clicks);
    $('homeNote').textContent = incomplete
      ? 'Some cover details or home visits are missing. '
      : available
        ? 'CTR includes home page views since tracking began on 22 Dec 2026.'
        : 'No tracked home page visits in this period. Cover tracking began on 22 Dec 2026.';
  }
  const artistClick = (e) => e.event === 'artist_outbound_click';
  const artistPlatforms = new Map([
    ['artstation', 'ArtStation'],
    ['deviantart', 'DeviantArt'],
    ['ko-fi', 'Ko-fi'],
  ]);
  const platformName = (p) => artistPlatforms.get(p) || pretty(p);
  const artistPage = (e) => /^\/artists\/?$/.test(e.path || '');
  function artistSummary() {
    const viewers = new Set(),
      clickers = new Set(),
      rows = new Map(),
      sessions = new Set();
    const source = $('artistSource').value;
    let views = 0,
      clicks = 0,
      recovered = 0;
    for (const s of data) {
      for (const e of s.ev) {
        if (e.event === 'page_view' && artistPage(e)) {
          views++;
          viewers.add(s.browser);
        }
        if (!artistClick(e) || (source && source !== e.platform)) continue;
        if (e.legacy) recovered++;
        clicks++;
        clickers.add(s.browser);
        sessions.add(s.id);
        const name = String(e.artist_name || pretty(e.artist_id)),
          key = e.artist_id || name;
        if (!rows.has(key))
          rows.set(key, { name, clicks: 0, users: new Set(), sessions: new Set(), platforms: new Map() });
        const row = rows.get(key);
        row.clicks++;
        row.users.add(s.browser);
        row.sessions.add(s.id);
        row.platforms.set(e.platform, (row.platforms.get(e.platform) || 0) + 1);
      }
    }
    const overlap = [...clickers].filter((id) => viewers.has(id)).length;
    const stats = [
      ['Directory views', views],
      ['Visitor browsers', viewers.size],
      ['Artists clicked', rows.size],
      ['Outbound clicks', clicks],
      ['Clicking browsers', clickers.size],
      ['Visitor click rate', pct(overlap, viewers.size)],
    ];
    $('artistStats').innerHTML = stats
      .map(([label, n]) => `<div class=stat><small>${label}</small><b>${fmt(n)}</b></div>`)
      .join('');
    const sorted = [...rows.values()].sort(
      (a, b) => b.users.size - a.users.size || b.clicks - a.clicks || a.name.localeCompare(b.name)
    );
    $('artistRows').innerHTML =
      sorted
        .map(
          (r) =>
            `<tr><th scope=row>${esc(r.name)}</th><td>${[...r.platforms].map(([k, n]) => esc(platformName(k)) + ' × ' + fmt(n)).join(' · ')}</td><td>${fmt(r.users.size)}</td><td>${fmt(r.sessions.size)}</td><td>${fmt(r.clicks)}</td></tr>`
        )
        .join('') || '<tr><td colspan="5">No attributable artist clicks in this selection.</td></tr>';
    $('artistTotal').innerHTML =
      `<tr><th scope=row>All artists</th><td></td><td>${fmt(clickers.size)}</td><td>${fmt(sessions.size)}</td><td>${fmt(clicks)}</td></tr>`;
    $('attribution').textContent =
      (recovered
        ? fmt(recovered) +
          (recovered === 1 ? ' click matched' : ' clicks matched') +
          ' by destination in sessions without explicit artist events. Repeated clicks to the same destination within the same millisecond count once per session. '
        : '') +
      'Counts cover the selected period. A browser can click multiple artists. The rate counts directory visitors who clicked at least one link in the selection.';
  }
  $('artistSource').onchange = artistSummary;
  function refreshArtists() {
    options(
      'artistSource',
      'All destinations',
      data.flatMap((s) => s.clicks.filter(artistClick).map((e) => e.platform)),
      platformName
    );
    artistSummary();
  }

  const mapBooks = new Map(rules.filter(([, , slug]) => slug).map(([, , slug, id]) => [id, slug]));
  function getRoute(s, mode) {
    const a = [];
    let gap = false;
    let previous = '',
      last = null;
    function visit(id, kind, name, e, split = false) {
      const n = { id, kind, name, e, split: split || gap };
      gap = false;
      a.push(n);
      last = n;
    }
    function source(e) {
      const p = page(e);
      if (p.type === 'Flowchart') visit('map', 'quiz', 'Flowchart', e);
      else if (p.type === 'Book review') visit('b' + p.key, 'book', p.label, e);
      else if (p.type === 'Blog post') visit('blog' + p.key, 'blog', p.label, e);
      else if (p.type === 'Tutorial') visit('tutorial' + p.key, 'tutorial', p.label, e);
      else visit('p' + p.type, 'site', p.type, e);
      previous = p.key;
    }
    for (const e of s.ev) {
      if (e.event === 'page_view') {
        if (page(e).key !== previous || !last || outbound(last) || (last.kind === 'quiz' && e.doc !== last.e.doc))
          source(e);
      }
      const stop = e.event === 'flowchart_map_stop';
      if (stop || e.event === 'flowchart_step') {
        const id = stop ? e.map_node : e.question;
        if (typeof id !== 'string' || !id) continue;
        if ((stop && mode === 'quiz') || (!stop && mode === 'manual')) {
          // Avoid drawing a shortcut between two visible steps across a hidden branch.
          gap = last?.kind === 'quiz' && last.id !== 'map';
          continue;
        }
        const otherTab = e.doc && last?.e.doc && e.doc !== last.e.doc;
        if (last?.kind !== 'quiz' || (e.step === 1 && last.id !== 'map') || otherTab)
          source({ path: '/reviews/flowchart/', event: 'context', doc: e.doc });
        // A card visible on the map doesn't count as loading its review.
        if (stop && (mapBooks.has(id) || id.startsWith('b_'))) {
          visit('card/' + id, 'quiz', title(mapBooks.get(id) || id.slice(2)) + ' (map card)', e);
        } else {
          visit('q' + id, 'quiz', Object.hasOwn(questions, id) ? questions[id] : pretty(id?.replace(/^d_/, '')), e);
        }
      }
      if (homeBookClick(e)) {
        if (last?.id !== 'pHome') {
          visit('pHome', 'site', 'Home', { event: 'context' }, true);
          previous = '';
        }
        visit('own/' + coverName(e), 'own', coverName(e), e);
      }
      if (artistClick(e)) {
        if (last?.id !== 'pArtists') {
          visit('pArtists', 'site', 'Artists', { event: 'context' }, true);
          previous = '/artists';
        }
        visit('artist/' + (e.artist_id || e.artist_name), 'artist', e.artist_name || pretty(e.artist_id), e);
      }
      if (e.event === 'review_outbound_click') {
        const platform = pretty(e.platform);
        if (platform === 'Patreon') {
          last = null;
          previous = '';
          gap = true;
          continue;
        }
        const key = e.book ? '/reviews/' + e.book : page(e).key;
        if (last?.id !== 'b' + key) {
          visit('b' + key, 'book', title(e.book || key.split('/')[2]), { event: 'context' }, true);
          previous = key;
        }
        visit('o' + platform, 'out', platform, e);
      }
    }
    return a;
  }
  const replayLimit = 20;
  function replayWindows(track) {
    const clicks = [];
    track.forEach(({ node }, i) => {
      if (outbound(node)) clicks.push(i);
    });
    if (!clicks.length) return [track.slice(0, replayLimit)];
    const windows = [];
    // Only split a session if the outbound clicks alone exceed the cap.
    const batchSize = clicks.length > replayLimit ? Math.floor(replayLimit / 2) : replayLimit;
    for (let c = 0; c < clicks.length; c += batchSize) {
      const batch = clicks.slice(c, c + batchSize);
      const end = batch.at(-1) + 1,
        earliest = c ? clicks[c - 1] + 1 : 0;
      const start = Math.max(earliest, end - replayLimit);
      let indices;
      if (batch[0] > start || start === earliest) {
        indices = Array.from({ length: end - start }, (_, i) => start + i);
      } else {
        // Keep every click, then share remaining space among their lead-ins.
        const chosen = new Set(batch);
        for (let back = 1; back < replayLimit && chosen.size < replayLimit; back++) {
          for (let i = batch.length - 1; i >= 0 && chosen.size < replayLimit; i--) {
            const index = batch[i] - back;
            if (index >= earliest) chosen.add(index);
          }
        }
        indices = [...chosen].sort((a, b) => a - b);
      }
      // A cut in the sequence starts a new segment, never an invented edge.
      windows.push(
        indices.map((index, i) => (i && indices[i - 1] + 1 === index ? track[index] : { ...track[index], link: null }))
      );
    }
    return windows;
  }
  function replayLabel({ s, track, windows }) {
    const shown = windows.reduce((n, w) => n + w.length, 0);
    const steps =
      (shown < track.length ? shown + ' of ' + track.length : shown) + (track.length === 1 ? ' step' : ' steps');
    const clicks = s.clicks.length;
    return (
      '#' +
      s.id +
      (suspicious(s) ? ' · Flagged' : '') +
      ' · ' +
      steps +
      (clicks === 1 ? ' · ' + pretty(s.clicks[0].platform) : clicks ? ' · ' + clicks + ' clicks' : '')
    );
  }
  // A month of traffic would saturate the original single-day size scale.
  // Scale the layout only. Labels, metrics and particles keep the actual counts.
  let activeDays = 1;
  const visualWeight = (count) => Math.max(1, count / activeDays);
  const edgeKey = (a, b, inferred) => JSON.stringify([a.id, b.id, inferred]);
  const connected = (a, b) => edges.has(edgeKey(a, b, false)) || edges.has(edgeKey(a, b, true));
  function showWire({ a, b, inferred, ids }, minimum) {
    if (b.kind === 'out') return false;
    if (a.kind !== 'quiz' && a.kind !== 'book' && b.kind !== 'quiz' && b.kind !== 'book') return true;
    if (a === b) return false;
    if (ids.size >= minimum) return true;
    // Recorded and inferred arrows share the threshold for this route.
    const other = edges.get(edgeKey(a, b, !inferred));
    return !!other && ids.size + other.ids.size >= minimum && new Set([...ids, ...other.ids]).size >= minimum;
  }
  function aggregate() {
    activeDays = new Set(selected.map((s) => s.day)).size || 1;
    nodes = new Map();
    edges = new Map();
    traces = [];
    const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    const mode = $('flowMode').value;
    for (const s of selected) {
      const track = [];
      let prev = null;
      let previousStop = false;
      if (s.routeMode !== mode) {
        s.route = getRoute(s, mode);
        s.routeMode = mode;
      }
      for (const action of s.route) {
        const stop = action.e.event === 'flowchart_map_stop';
        const fold = collapsed.has(action.kind);
        const id = fold ? 'group-' + action.kind : action.id;
        if ((prev && outbound(prev)) || action.split) prev = null;
        if (!nodes.has(id))
          nodes.set(id, {
            id,
            kind: action.kind,
            name: fold ? groupNames[action.kind] : action.name,
            ids: new Set(),
            count: 0,
            answers: 0,
            stops: 0,
            notes: new Map(),
            fold,
          });
        const node = nodes.get(id);
        node.ids.add(s.id);
        if (action.kind === 'artist') bump(node.notes, platformName(action.e.platform));
        if (action.e.event === 'flowchart_step') {
          node.answers++;
          bump(node.notes, action.e.answer || 'No answer');
        }
        if (stop) node.stops++;
        if (action.kind === 'out') bump(node.notes, pretty(action.e.position));
        const inferred = previousStop || stop;
        previousStop = stop;
        if (fold && node === prev) continue;
        node.count++;
        let link = null;
        if (prev) {
          const key = edgeKey(prev, node, inferred);
          if (!edges.has(key))
            edges.set(key, { a: prev, b: node, ids: new Set(), count: 0, name: prev.name + ' → ' + node.name, inferred });
          link = edges.get(key);
          link.count++;
          link.ids.add(s.id);
        }
        track.push({ node, link, action });
        prev = node;
      }
      if (track.length) traces.push({ s, track, windows: replayWindows(track) });
    }
    // Repeated clicks can share one page view. Context steps restore the
    // incoming edge after a click without counting another page load.
    $('ownKey').hidden = !selected.some((s) => s.clicks.some(homeBookClick));
    const home = nodes.get('pHome');
    if (home)
      home.count = selected.reduce(
        (n, s) => n + s.ev.filter((e) => e.event === 'page_view' && e.path === '/').length,
        0
      );
    const directory = nodes.get('pArtists');
    if (directory)
      directory.count = selected.reduce(
        (n, s) => n + s.ev.filter((e) => e.event === 'page_view' && artistPage(e)).length,
        0
      );
  }
  function reset() {
    for (const id of controls) $(id).value = '';
    filter = null;
    collapsed.clear();
    $('settings').hidden = true;
    $('filters').setAttribute('aria-expanded', 'false');
    draw();
    // Open on the completed map. Only the outbound orbits keep moving.
    resumeOverview = selected.some((s) => s.clicks.length);
    if (resumeOverview && !$('traffic').hidden) startAnimation(1, true);
  }
  $('filters').onclick = () => {
    $('settings').hidden = !$('settings').hidden;
    $('filters').setAttribute('aria-expanded', !$('settings').hidden);
  };
  const controls = ['start', 'outcome', 'audience', 'device', 'platform', 'channel'];
  $('flowMode').onchange = () => {
    const overview = player && mapInteractive();
    draw();
    if (overview && selected.some((s) => s.clicks.length)) startAnimation(1, true);
  };
  for (const id of controls) $(id).onchange = () => draw();
  function draw() {
    pausePhysics();
    stop();
    closeInfo();
    const v = (id) => $(id).value;
    selected = data.filter((s) => {
      if (filter && !filter.ids.has(s.id)) return false;
      if (['device', 'channel'].some((k) => v(k) && v(k) !== s[k])) return false;
      if (v('outcome') && !!s.clicks.length !== (v('outcome') === 'yes')) return false;
      if (
        v('audience') === 'multi' ? s.path.filter((p) => p.key != null).length < 2 : v('audience') && !s[v('audience')]
      )
        return false;
      if (v('platform') && !s.clicks.some((e) => pretty(e.platform) === v('platform'))) return false;
      return !v('start') || s.path.some((p) => p.type === v('start') || p.key === v('start'));
    });
    const n = selected.length,
      clicked = selected.filter((s) => s.clicks.length).length;
    const stats = [
      ['sessions', 'Sessions', n],
      ['users', 'Browsers', uniq(selected.map((s) => s.browser)).length],
      ['eye', 'Page views', selected.reduce((x, s) => x + s.views, 0)],
      ['out', 'Outbound clicks', selected.reduce((x, s) => x + s.clicks.length, 0)],
      ['click', 'Sessions with clicks', clicked],
      ['rate', 'Session click rate', pct(clicked, n)],
    ];
    $('metrics').innerHTML = stats
      .map(([i, k, x]) => `<div class=stat><small>${icon(i)}${k}</small><b>${fmt(x)}</b></div>`)
      .join('');
    $('picks').replaceChildren();
    function chip(text, remove) {
      const el = document.createElement('button');
      el.textContent = text + '  ×';
      el.onclick = () => {
        remove();
        draw();
      };
      $('picks').append(el);
    }
    for (const id of controls) if (v(id)) chip($(id).selectedOptions[0].text, () => ($(id).value = ''));
    if (filter) chip(filter.name, () => (filter = null));
    aggregate();
    renderMap();
    $('session').replaceChildren(
      new Option('All paths (' + traces.length + ')', ''),
      ...traces
        .slice()
        .sort((a, b) => !!b.s.clicks.length - !!a.s.clicks.length || b.track.length - a.track.length)
        .map((t) => new Option(replayLabel(t), t.s.id))
    );
    $('animate').disabled = !traces.length;
  }
  $('reset').onclick = () => {
    $('flowMode').value = 'combined';
    reset();
  };
  const svg = $('map'),
    nodesArray = () => [...nodes.values()];
  let W = 1280,
    H = 650,
    areas = {},
    portrait = false,
    zoom = 1,
    ox = 0,
    oy = 0,
    items = [],
    wires = [],
    geometryVersion = 0;
  const mapText = (x, y, str, c, size = 13, weight = 530, anchor = 'start', extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${c}" text-anchor="${anchor}" ${extra}>${esc(str)}</text>`;

  const forceMode = () => $('layout').value === 'force';
  let pairs = [],
    overviewPairs = [],
    branches = [],
    sectionLinks = [];
  function relations(minimum) {
    pairs = [];
    branches = [];
    sectionLinks = [];
    for (const n of nodes.values()) {
      n.recs = [];
      n.family = [];
      n.sections = [];
    }
    // Structural links are visual only. A section page may be absent after filtering.
    for (const b of nodes.values()) {
      if (b.kind !== 'blog' && b.kind !== 'tutorial') continue;
      const a = nodes.get(b.kind === 'blog' ? 'pBlogs' : 'pTutorials');
      if (!a) continue;
      const item = { a, b, section: true };
      sectionLinks.push(item);
      a.sections.push(item);
      b.sections.push(item);
    }
    for (const [q, answer, slug, target] of rules) {
      const a = nodes.get('q' + q),
        b = nodes.get(slug ? 'b/reviews/' + slug : 'q' + target);
      if (!a || !b || a === b) continue;
      const item = { a, b, answer, hits: a.notes.get(answer) || 0 };
      if (slug) {
        pairs.push(item);
        a.recs.push(item);
        b.recs.push(item);
      } else {
        branches.push(item);
        a.family.push(b);
      }
    }
    overviewPairs = pairs.filter(({ hits }) => hits >= minimum);
  }
  const layoutKey = 'cosmic.traffic.layout.v1';
  let saved = structuredClone(embedded),
    motion = null,
    held = null;
  try {
    const local = JSON.parse(localStorage.getItem(layoutKey));
    if (local?.landscape && local?.portrait && Number.isFinite(local.pull)) saved = local;
  } catch {}
  const profile = () => (portrait ? 'portrait' : 'landscape');
  const savedMap = () => saved[profile()];
  const lane = {
    own: 0.119,
    blog: 0.12,
    tutorial: 0.18,
    artist: 0.106,
    site: 0.095,
    quiz: 0.365,
    book: 0.65,
  };
  const outletLaneStart = 0.8;
  const platformsByTraffic = (all) =>
    all.filter((n) => n.kind === 'out').sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  function coordinates() {
    const result = savedMap();
    for (const n of nodes.values()) result[n.id] = [+(n.x / W).toFixed(6), +(n.y / H).toFixed(6)];
  }
  // Give each branch its own sector outside the main navigation paths.
  // Stagger the radii on busy branches so neighbouring orbits have room.
  function branchTargets(all) {
    const groups = [
      ['artist', 'Artists', 139, 267, 0.126, 0.233],
      ['own', 'Home', 125, 186, 0.11, 0.152],
      ['blog', 'Blogs', 139, 222, 0.112, 0.2],
      ['tutorial', 'Tutorials', 258, 317, 0.092, 0.106],
    ];
    for (const [kind, name, start, end, rx, ry] of groups) {
      const members = all.filter((n) => n.kind === kind).sort((a, b) => a.id.localeCompare(b.id));
      const hub = nodes.get('p' + name);
      for (const [i, n] of members.entries()) {
        const u = members.length > 1 ? i / (members.length - 1) : 0.5;
        const angle = ((start + (end - start) * u) * Math.PI) / 180;
        const radius = members.length > 6 && i % 2 ? 0.58 : 1;
        const dx = W * rx * radius * Math.cos(angle),
          dy = H * ry * radius * Math.sin(angle);
        n.branch = { hub, dx, dy, x: W * pageAnchor(name)[0] + dx, y: H * pageAnchor(name)[1] + dy };
      }
    }
  }
  function pageAnchor(name) {
    const locations = {
      Home: [0.204, 0.415],
      Reviews: [0.203, 0.572],
      Artists: [0.16, 0.283],
      Blogs: [0.148, 0.691],
      Tutorials: [0.239, 0.157],
      'Book magnets': [0.15, 0.898],
    };
    return locations[name] || [0.08, 0.5];
  }
  function setupForces(all) {
    const N = all.length;
    const gap = Math.min(93, Math.max(12, Math.sqrt((W * H) / Math.max(N, 14)) * 0.76));
    // Leave an open strip between the quiz and reviews. Reduce it on
    // narrow screens, and let the Free end of the slider release the lanes.
    const divide = W * 0.495;
    const clearance = Math.min(W * 0.041, 72);
    const separated = all.some((n) => n.kind === 'quiz') && all.some((n) => n.kind === 'book');
    const outlets = platformsByTraffic(all);
    const outletGap = Math.min(portrait ? 65 : 105, (H * 0.86) / outlets.length);
    const springs = [];
    function add(a, b, len, k, paired = false) {
      if (a && b && a !== b) springs.push({ a, b, len, k, paired });
    }
    for (const { a, b, hits } of pairs) add(a, b, gap * 0.52, 0.48 + 0.02 * Math.min(hits, 5), true);
    for (const { a, b, hits } of branches) add(a, b, gap * 1.12, 0.047 + 0.009 * Math.min(hits, 5));
    add(nodes.get('map'), nodes.get('qd_start'), gap * 1.3, 0.06);
    for (const { a, b, count } of wires) {
      const hub = a.id === 'map' || b.id === 'map' || a.name === 'Reviews' || b.name === 'Reviews';
      const k = a.side || b.side ? 0.003 : 0.006;
      add(a, b, gap * (hub ? 3.6 : 1.5), k * (hub ? 0.28 : 1) * Math.min(3, Math.sqrt(visualWeight(count))));
    }
    for (const n of all) n.vx = n.vy = 0;
    return (heat) => {
      const pull = +saved.pull / 100;
      const split = separated ? Math.min(1, pull * 4) : 0;
      for (const n of all) {
        if (n.branch) {
          const { hub, x, y, dx, dy } = n.branch;
          n.fx = ((hub ? hub.x + dx : x) - n.x) * 0.165;
          n.fy = ((hub ? hub.y + dy : y) - n.y) * 0.165;
          continue;
        }
        if (n.kind === 'site') {
          n.fx = (n.ax - n.x) * 0.17;
          n.fy = (n.ay - n.y) * 0.17;
          continue;
        }
        if (n.kind === 'out') {
          n.fx = (n.ax - n.x) * 0.24;
          n.fy = (n.ay - n.y) * 0.14;
          continue;
        }
        n.fx = (W * 0.5 - n.x) * 0.002 + (W * lane[n.kind] - n.x) * pull * 0.073;
        n.fy = (H * 0.5 - n.y) * 0.006;
        if (split) {
          const side = n.kind === 'quiz' ? -1 : 1;
          const distance = side * (n.x - divide) - n.r;
          n.fx += side * split * Math.max(0, clearance - distance) * 0.34;
        }
      }
      for (const { a, b, k, len, paired } of springs) {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = ((d - len) / d) * k;
        // Match a recommendation to the height of its quiz question without
        // letting the short spring drag the book into the quiz cluster.
        const fx = paired ? dx * f * (1 - split) + split * (dx - 2 * clearance - len) * 0.022 : dx * f;
        const fy = paired ? dy * (f * (1 - split) + split * k * 0.235) : dy * f;
        a.fx += fx;
        a.fy += fy;
        b.fx -= fx;
        b.fy -= fy;
      }
      for (let j = 0; j < N; j++) {
        const a = all[j];
        for (let i = 0; i < j; i++) {
          const b = all[i],
            dx = a.x - b.x || 0.01,
            dy = a.y - b.y || 0.01,
            d2 = dx * dx + dy * dy;
          if (d2 > gap * gap * 32) continue;
          const d = Math.sqrt(d2);
          const min = (a.side || b.side ? gap * 0.64 : gap * 0.39) + a.r + b.r;
          const f = ((0.023 * gap ** 3) / (d2 + gap * gap * 0.055) + Math.max(0, min - d) * 0.55) / d;
          a.fx += dx * f;
          a.fy += dy * f;
          b.fx -= dx * f;
          b.fy -= dy * f;
        }
      }
      for (const [i, a] of outlets.entries()) {
        for (let j = 0; j < i; j++) {
          const b = outlets[j];
          const dy = a.y - b.y;
          const force = Math.max(0, outletGap - Math.abs(dy)) * 0.48 * Math.sign(dy || a.ay - b.ay);
          a.fy += force;
          b.fy -= force;
        }
      }
      for (const n of all) {
        if (n === held) {
          n.vx = n.vy = 0;
          continue;
        }
        const limit = gap * 0.43;
        n.vx = (n.vx + n.fx * heat) * 0.63;
        n.vy = (n.vy + n.fy * heat) * 0.63;
        const m = n.side ? (portrait ? 19 : 42) : n.r + 17;
        const left = n.kind === 'out' ? W * outletLaneStart : m;
        n.x = Math.min(W - m, Math.max(left, n.x + Math.max(-limit, Math.min(limit, n.vx))));
        n.y = Math.min(H - m, Math.max(m, n.y + Math.max(-limit, Math.min(limit, n.vy))));
      }
    };
  }
  function solveForces(all) {
    const pos = savedMap();
    let missing = false;
    branchTargets(all);
    const outlets = platformsByTraffic(all);
    for (const [i, n] of all.entries()) {
      if (!n.side)
        n.r =
          (n.id === 'map'
            ? 11
            : Math.min(
                10,
                n.kind === 'quiz'
                  ? 1.6 + Math.sqrt(visualWeight(n.count)) * 0.88
                  : 2 + Math.sqrt(visualWeight(n.count)) * 1.69
              )) * (portrait ? 0.78 : 1);
      if (n.kind === 'site') {
        const [x, y] = pageAnchor(n.name);
        n.ax = W * x;
        n.ay = H * y;
      } else if (n.kind === 'out') {
        const t = (outlets.indexOf(n) + 0.5) / outlets.length;
        n.ax = W * (0.856 + 0.03 * Math.sin(t * Math.PI));
        n.ay = H * (0.07 + t * 0.86);
      }
      if (Object.hasOwn(pos, n.id)) {
        const [x, y] = pos[n.id];
        n.x = (n.kind === 'out' ? Math.max(outletLaneStart, x) : x) * W;
        n.y = y * H;
      } else {
        missing = true;
        n.x = n.side ? n.ax : (n.branch?.x ?? W * (lane[n.kind] + 0.143 * Math.sin(i * 2.4)));
        n.y = n.side ? n.ay : (n.branch?.y ?? H * (0.5 + 0.436 * Math.cos(i * 1.71)));
      }
    }
    if (!missing) return;
    const step = setupForces(all),
      passes = all.length > 250 ? 150 : 220;
    for (let i = 0; i < passes; i++) step((1 - i / passes) ** 1.4);
    coordinates();
  }
  function refreshGeometry(settled) {
    geometryVersion++;
    for (const n of nodes.values()) n.el.setAttribute('transform', `translate(${n.x} ${n.y}) scale(${1 / zoom})`);
    for (const e of wires) {
      const d = curve(e);
      e.path.setAttribute('d', d);
      e.path.nextElementSibling.setAttribute('d', d);
    }
    if (settled) {
      measureWires();
      coordinates();
      resizeMarkers();
    }
    showRelations(focus);
    if (settled && player) fitClouds(player);
    layoutLabels();
    if (player) paint();
  }
  function pausePhysics() {
    if (!motion) return;
    cancelAnimationFrame(motion.frame);
    motion = null;
    svg.classList.remove('relaxing');
    $('runForce').textContent = 'Run physics';
    refreshGeometry(true);
  }
  function animateForces() {
    if (!forceMode() || !nodes.size) return;
    if (!mapInteractive()) stop();
    closeInfo();
    if (motion) {
      motion.age = 0;
      return;
    }
    const state = (motion = { step: setupForces(nodesArray()), age: 0 });
    svg.classList.add('relaxing');
    $('runForce').textContent = 'Pause';
    function step() {
      if (motion !== state) return;
      for (let i = 0; i < 3; i++) state.step((1 - state.age++ / 210) ** 1.4);
      if (state.age >= 210) return pausePhysics();
      refreshGeometry(false);
      state.frame = requestAnimationFrame(step);
    }
    state.frame = requestAnimationFrame(step);
  }
  function setPull() {
    $('pull').value = saved.pull;
    $('pullValue').textContent = saved.pull + '%';
  }
  setPull();
  $('physics').onclick = () => {
    const visible = $('physicsBox').hidden;
    if (visible) closeInfo();
    $('physicsBox').hidden = !visible;
    $('physics').setAttribute('aria-expanded', visible);
  };
  $('closePhysics').onclick = () => $('physics').click();
  $('pull').oninput = () => {
    saved.pull = +$('pull').value;
    setPull();
    animateForces();
  };
  $('runForce').onclick = () => (motion ? pausePhysics() : animateForces());
  $('restoreForce').onclick = () => {
    const overview = player && mapInteractive();
    pausePhysics();
    stop();
    closeInfo();
    saved = structuredClone(embedded);
    try {
      localStorage.removeItem(layoutKey);
    } catch {}
    setPull();
    renderMap();
    if (overview) startAnimation(1, true);
  };
  $('saveForce').onclick = () => {
    pausePhysics();
    try {
      localStorage.setItem(layoutKey, JSON.stringify(saved));
      $('saveForce').textContent = 'Saved';
    } catch {
      $('saveForce').textContent = 'Storage unavailable';
    }
    setTimeout(() => ($('saveForce').textContent = 'Save layout'), 1800);
  };

  function mapInteractive() {
    return !player || (!player.single && player.paused && player.t >= player.duration);
  }
  function relatedLinks(n) {
    if (!n) return [];
    return $('sectionLinks').checked && n.sections?.length ? n.sections : n.recs || [];
  }
  function showRelations(n) {
    const layer = $('recommendations');
    if (!layer) return;
    const shown = relatedLinks(n).slice();
    if (!n && mapInteractive()) {
      if (forceMode() && $('links').checked) shown.push(...overviewPairs);
      if ($('sectionLinks').checked) shown.push(...sectionLinks);
    }
    layer.style.opacity = n ? '1' : '.32';
    layer.innerHTML = shown
      .map(
        ({ a, b, section }) =>
          `<path class="${section ? 'section-link' : 'quiz-link'}" d="M${a.x} ${a.y} L${b.x} ${b.y}" stroke="${section ? color(b) : '#d1baff'}" stroke-width="${n ? 1.9 : section ? 1.5 : 1.1}" vector-effect="non-scaling-stroke" stroke-dasharray="0.5 4" stroke-linecap="round"/>`
      )
      .join('');
  }
  $('links').onchange = () => showRelations(focus);
  $('sectionLinks').onchange = () => {
    if (focus) {
      highlight(null);
      highlight(focus);
      layoutLabels();
    } else showRelations(null);
  };
  $('layout').onchange = () => {
    pausePhysics();
    const overview = player && mapInteractive();
    $('physics').hidden = !forceMode();
    if (!forceMode()) {
      $('physicsBox').hidden = true;
      $('physics').setAttribute('aria-expanded', 'false');
    }
    stop();
    closeInfo();
    collapsed.clear();
    aggregate();
    renderMap();
    refreshSessions();
    if (overview) startAnimation(1, true);
  };

  function arrange(retain = false) {
    const prevWidth = W,
      prevHeight = H;
    const prevAreas = areas,
      wasPortrait = portrait;
    const rect = svg.getBoundingClientRect();
    if (rect.width && rect.height) {
      W = rect.width;
      H = rect.height;
    }
    portrait = W < 760 && H > W * 0.7;
    areas = portrait
      ? { quiz: [0.035 * W, 0.223 * H, 0.93 * W, 0.29 * H], book: [0.035 * W, 0.542 * H, 0.93 * W, 0.335 * H] }
      : { quiz: [0.088 * W, 0.405 * H, 0.327 * W, 0.55 * H], book: [0.457 * W, 0.047 * H, 0.391 * W, 0.905 * H] };
    const all = nodesArray();
    // Leave a row for platform names below the orbits on small screens.
    const outletY = Math.min(0.935 * H, H - 65);
    if (portrait && !forceMode()) areas.book[3] = Math.max(50, outletY - 33 - areas.book[1]);
    const pages = portrait
      ? {
          Home: [0.47, 0.067],
          Reviews: [0.85, 0.13],
          Artists: [0.205, 0.06],
          Blogs: [0.31, 0.162],
          Tutorials: [0.626, 0.16],
          'Book magnets': [0.076, 0.155],
        }
      : {
          Home: [0.244, 0.205],
          Reviews: [0.39, 0.124],
          Artists: [0.068, 0.224],
          Blogs: [0.166, 0.321],
          Tutorials: [0.161, 0.11],
          'Book magnets': [0.035, 0.479],
        };
    const outlets = platformsByTraffic(all);
    const more = all.filter((n) => n.kind === 'site' && !Object.hasOwn(pages, n.name));
    for (const n of all) {
      n.side = n.kind === 'site' || n.kind === 'out';
      n.fixed = false;
      if (!n.side) continue;
      const i = outlets.indexOf(n),
        j = more.indexOf(n);
      const t = (i + 0.5) / outlets.length;
      const pos =
        i >= 0
          ? portrait
            ? [t, outletY / H]
            : [0.896 + 0.047 * Math.sin(t * Math.PI), 0.031 + t * 0.928]
          : j >= 0
            ? portrait
              ? [(j + 0.5) / more.length, 0.213]
              : [0.04, 0.62 + (0.34 * (j + 0.5)) / more.length]
            : pages[n.name];
      n.x = W * pos[0];
      n.y = H * pos[1];
      n.r = portrait ? 10 : Math.min(17, 12 + Math.sqrt(visualWeight(n.count)) * 0.68);
    }
    if (forceMode()) {
      areas = {};
      solveForces(all, retain, prevWidth, prevHeight);
      return;
    }
    // Reserve compact groups for articles and artist destinations alongside the two large clusters.
    const sections = ['artist', 'blog', 'tutorial', 'own'].filter((k) => all.some((n) => n.kind === k));
    if (sections.length) {
      if (portrait) {
        const start = 0.2 * H,
          h = Math.max(54, 0.17 * H),
          w = (0.96 * W) / sections.length;
        sections.forEach((k, i) => (areas[k] = [0.02 * W + i * w, start, w - 5, h]));
        const top = start + h + 7,
          height = Math.max(100, outletY - 30 - top);
        areas.quiz = [0.025 * W, top, 0.95 * W, height * 0.46];
        areas.book = [0.025 * W, top + height * 0.46 + 6, 0.95 * W, height * 0.54 - 6];
      } else {
        Object.assign(pages, {
          Artists: [0.062, 0.09],
          Blogs: [0.16, 0.09],
          Tutorials: [0.27, 0.09],
          Home: [0.38, 0.09],
          Reviews: [0.38, 0.32],
          'Book magnets': [0.382, 0.2],
        });
        if (sections.includes('own')) {
          Object.assign(pages, {
            Artists: [0.04, 0.09],
            Blogs: [0.113, 0.09],
            'Book magnets': [0.19, 0.09],
            Tutorials: [0.266, 0.09],
            Home: [0.35, 0.09],
            Reviews: [0.425, 0.09],
          });
        }
        for (const n of all)
          if (n.kind === 'site' && Object.hasOwn(pages, n.name)) {
            const [x, y] = pages[n.name];
            n.x = x * W;
            n.y = y * H;
          }
        areas.quiz = [0.223 * W, 0.434 * H, 0.215 * W, 0.53 * H];
        areas.book = [0.462 * W, 0.04 * H, 0.384 * W, 0.924 * H];
        if (sections.includes('artist')) areas.artist = [0.015 * W, 0.196 * H, 0.189 * W, 0.423 * H];
        if (sections.includes('own')) areas.own = [0.317 * W, 0.196 * H, 0.121 * W, 0.216 * H];
        if (sections.includes('blog')) areas.blog = [0.015 * W, 0.644 * H, 0.189 * W, 0.32 * H];
        if (sections.includes('tutorial'))
          areas.tutorial = [0.221 * W, 0.196 * H, (areas.own ? 0.086 : 0.118) * W, 0.216 * H];
      }
    }
    for (const kind of Object.keys(areas)) {
      const [x, y, w, h] = areas[kind],
        quiz = kind === 'quiz';
      const list = all.filter((n) => n.kind === kind).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      const size = list.length;
      if (!size) continue;
      const pad = portrait ? 9 : 17,
        head = Math.min(portrait ? 34 : 44, h * 0.26),
        left = x + pad,
        right = x + w - pad,
        top = y + head,
        bottom = y + h - pad;
      const width = right - left,
        height = bottom - top,
        cx = (left + right) / 2,
        cy = (top + bottom) / 2;
      if (retain && wasPortrait === portrait && prevAreas[kind]) {
        const [oldX, oldY, oldW, oldH] = prevAreas[kind];
        for (const n of list) {
          n.x = x + (w * (n.x - oldX)) / oldW;
          n.y = y + (h * (n.y - oldY)) / oldH;
        }
        continue;
      }
      const spacing = Math.max(8, Math.min(95, Math.sqrt((width * height) / size) * 0.9));
      const local = [],
        external = [];
      for (const e of wires) {
        if (e.a.kind === kind && e.b.kind === kind) local.push(e);
        else if (e.a.kind === kind && e.b.side) external.push([e.a, e.b, e.count]);
        else if (e.b.kind === kind && e.a.side) external.push([e.b, e.a, e.count]);
      }
      for (const [i, n] of list.entries()) {
        n.r = n.fold
          ? 21
          : n.id === 'map'
            ? 11
            : Math.min(10, (quiz ? 1.6 : 2) + Math.sqrt(visualWeight(n.count)) * (quiz ? 0.88 : 1.69));
        if (portrait) n.r *= 0.78;
        const angle = i * 2.3999632,
          d = Math.sqrt((i + 0.5) / size);
        n.x = cx + Math.cos(angle) * d * width * 0.48;
        n.y = cy + Math.sin(angle) * d * height * 0.48;
        if (n.id === 'map' || n.fold || size === 1) {
          n.x = cx;
          n.y = cy;
          n.fixed = true;
        }
      }
      const passes = size > 230 ? 45 : 105;
      for (let i = 0; i < passes; i++) {
        const heat = (1 - i / passes) ** 1.25;
        for (const n of list)
          if (!n.fixed) {
            n.x += (cx - n.x) * 0.009 * heat;
            n.y += (cy - n.y) * 0.009 * heat;
          }
        for (const { a, b, count } of local) {
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const f =
            0.039 *
            heat *
            (1 - (spacing * 1.3) / (Math.hypot(dx, dy) || 1)) *
            Math.min(2, Math.sqrt(visualWeight(count)));
          if (!a.fixed) {
            a.x += dx * f;
            a.y += dy * f;
          }
          if (!b.fixed) {
            b.x -= dx * f;
            b.y -= dy * f;
          }
        }
        for (const [n, d, count] of external)
          if (!n.fixed) {
            const f = 0.004 * heat * Math.sqrt(visualWeight(count));
            n.x += (Math.max(left, Math.min(right, d.x)) - n.x) * f;
            n.y += (Math.max(top, Math.min(bottom, d.y)) - n.y) * f;
          }
        for (let j = 0; j < size; j++) {
          const a = list[j];
          for (let k = 0; k < j; k++) {
            const b = list[k],
              dx = a.x - b.x,
              dy = a.y - b.y;
            const min = Math.max(a.r + b.r + 3, spacing * 0.87 + (a.r + b.r) * 0.53);
            if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
            const d = Math.hypot(dx, dy) || 0.1;
            if (d >= min) continue;
            const f = (min / d - 1) * 0.48;
            if (!a.fixed) {
              a.x += dx * f;
              a.y += dy * f;
            }
            if (!b.fixed) {
              b.x -= dx * f;
              b.y -= dy * f;
            }
          }
        }
        for (const n of list) {
          n.x = Math.max(left + n.r, Math.min(n.x, right - n.r));
          n.y = Math.max(top + n.r, Math.min(n.y, bottom - n.r));
        }
      }
    }
  }
  function curve(e) {
    const { a, b } = e,
      dx = b.x - a.x,
      dy = b.y - a.y,
      d = Math.hypot(dx, dy) || 1;
    if (a === b) return `M${a.x} ${a.y}` + (e.inferred ? 'c-18 24 18 24 0 0' : 'c-18 -24 18 -24 0 0');
    const reverse = connected(b, a);
    let bend = reverse ? Math.min(36, d * 0.16) : Math.min(29, d * 0.082);
    if (a.side && b.side) {
      bend = reverse ? Math.min(42, d * 0.205) : Math.min(37, d * 0.15);
      if (!portrait && !forceMode()) {
        if (a.name === 'Reviews' && b.name === 'Artists')
          return `M${a.x},${a.y} C${0.28 * W},${-0.012 * H} ${0.053 * W},${-0.003 * H} ${b.x},${b.y}`;
        if ((a.name === 'Home' && b.name === 'Blogs') || (a.name === 'Blogs' && b.name === 'Home'))
          bend = Math.min(23, d * 0.12);
        if ((a.name === 'Artists' && b.name === 'Tutorials') || (a.name === 'Tutorials' && b.name === 'Artists'))
          bend = Math.min(22, d * 0.12);
      }
    } else if (a.side || b.side) {
      bend = reverse ? Math.min(64, d * 0.13) : Math.min(45, d * 0.115);
    }
    if (forceMode() && !reverse && (a.branch?.hub === b || b.branch?.hub === a)) bend = d * 0.025;
    if (e.inferred && edges.has(edgeKey(a, b, false))) bend += 22;
    const mx = (a.x + b.x) / 2 - (dy / d) * bend,
      my = (a.y + b.y) / 2 + (dx / d) * bend;
    return `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`;
  }
  function frame(kind) {
    const [x, y, w, h] = areas[kind],
      quiz = kind === 'quiz',
      c = palette[kind],
      fold = collapsed.has(kind);
    const subset = nodesArray().filter((n) => n.kind === kind);
    const answers = subset.reduce((sum, node) => sum + node.answers, 0);
    const stops = subset.reduce((sum, node) => sum + node.stops, 0);
    const txt = groupNames[kind],
      sub = quiz
        ? fmt(answers) + ' answers · ' + fmt(stops) + ' stops'
        : fold
          ? 'Grouped'
          : fmt(subset.length) + (kind === 'artist' ? ' artists' : kind === 'blog' ? ' posts' : ' titles');
    return `<g transform="translate(${x} ${y})">
 <rect width="${w}" height="${h}" rx="20" fill="${c}" pointer-events="none" fill-opacity=".027" stroke="${c}" stroke-opacity=".30" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>
 <g class="fold" data-fold="${kind}" role="button" aria-expanded="${!fold}" aria-label="${fold ? 'Expand' : 'Collapse'} ${txt}" tabindex="0">
 <rect x="6" y="4" rx="9" width="${w - 12}" height="31" fill="#111521" fill-opacity=".88" stroke="transparent"/>
 <g color="${c}" transform="translate(14 11)">${icon(groupIcons[kind], 17)}</g>${mapText(38, 24, txt, c, 14, 610)}
 <g class="foldEnd">${mapText(-44, 24, sub, '#abb3c9', 12, 470, 'end', 'class="subcount"')}
 <rect x="-34" y="9" width="21" height="21" rx="6" fill="${c}" fill-opacity=".09" stroke="${c}" stroke-opacity=".28"/>${mapText(-23.5, 24, fold ? '+' : '−', c, 16, 450, 'middle')}</g></g>
 ${!subset.length ? `<g class="blank">${mapText(0, 0, 'No activity', '#8590a7', 13, 470, 'middle')}</g>` : ''}</g>`;
  }
  function nodeMarkup(n) {
    const { r, name } = n,
      c = color(n),
      hot = n.side || n.fold || n.id === 'map';
    const symbol = n.side ? (Object.hasOwn(paths, name) ? name : 'out') : groupIcons[n.kind];
    const size = Math.round(r * 1.19);
    return `<g data-item="${n.index}" tabindex="0" role="button" class="node" data-kind="${n.kind}" aria-label="${esc(name)}, ${n.count}"><g class="symbol">
 <circle r="${r * (hot ? 2.3 : 2.5)}" fill="url(#glow-${n.kind})" pointer-events="none"/>
 <circle class="body" r="${r}" fill="${n.side ? '#171d2b' : c}" stroke="${n.side ? c : n.kind === 'book' ? '#acffef' : n.kind === 'quiz' ? '#e2d3ff' : c}" stroke-width="${n.side ? 1.6 : 0.85}"/>
 ${hot ? `<g color="${n.side ? c : '#161527'}" transform="translate(${-size / 2} ${-size / 2})">${icon(symbol, size)}</g>` : ''}
 <circle r="${Math.max(r + 1, 8)}" fill="transparent"/></g></g>`;
  }
  const measure = document.createElement('canvas').getContext('2d');
  function layoutLabels() {
    const layer = $('labels');
    if (!layer) return;
    const list = nodesArray(),
      taken = [],
      inview = [],
      orbits = [];
    const extent = (n) => player?.clouds.get(n)?.extent || 0;
    if (player) player.labelBoxes = [];
    for (const n of list) {
      const x = (n.x - ox) * zoom,
        y = (n.y - oy) * zoom;
      if (extent(n)) orbits.push([x, y, extent(n)]);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const r = n.r + 1.8;
      taken.push([x - r, y - r, x + r, y + r]);
      inview.push({ n, x, y });
    }
    for (const [x, y, w] of Object.values(areas))
      taken.push([(x - ox) * zoom, (y - oy) * zoom, (x + w - ox) * zoom, (y - oy) * zoom + (portrait ? 26 : 34)]);
    let result = '';
    const nearby = relatedLinks(focus);
    const priority = (n) =>
      (extent(n) && n.kind === 'out' ? 200000 : 0) +
      (focus && n === focus ? 100000 : nearby.some((r) => r.a === n || r.b === n) ? 50000 : 0) +
      (n.side ? 10000 : n.fold || n.id === 'map' ? 5000 : 0) +
      n.count;
    inview.sort((a, b) => priority(b.n) - priority(a.n));
    const capacity = Math.max(1, zoom ** 3);
    const quota = {
      own: 6 * capacity,
      blog: 5 * capacity,
      tutorial: 5 * capacity,
      artist: 8 * capacity,
      quiz: Math.ceil(5 * zoom ** 3.2),
      book: Math.ceil(13 * zoom ** 3.3),
    };
    const free = (u, v, w, h) =>
      u > 3 &&
      v > 2 &&
      u + w < W - 3 &&
      v + h < H - 2 &&
      !taken.some(([a, b, c, d]) => u < c && v < d && u + w > a && v + h > b) &&
      !orbits.some(([x, y, r]) => Math.hypot(Math.max(u - x, 0, x - u - w), Math.max(v - y, 0, y - v - h)) < r);
    const widths = new Map();
    function width(s) {
      if (!widths.has(s)) widths.set(s, measure.measureText(s).width);
      return widths.get(s);
    }
    for (const { n, x, y } of inview) {
      const important = n.side || n.fold || n.id === 'map';
      if (!important && quota[n.kind] <= 0) continue;
      const fs = important ? (portrait ? 11 : 13) : 12;
      measure.font = `${important ? 600 : 500} ${fs}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
      widths.clear();
      const name = n.name + (important ? '  ' + fmt(n.count) : '');
      const colorLabel = important
        ? color(n)
        : n.kind === 'quiz'
          ? '#dfd4ff'
          : n.kind === 'book'
            ? '#c7eee6'
            : color(n);
      const line = fs + 2,
        t = extent(n) ? extent(n) + 4 : n.r + 3;
      const variants = [[name]];
      const words = name.split(' ');
      if (!important && words.length > 1) {
        let cut = 1;
        for (let i = 2; i < words.length; i++)
          if (
            Math.abs(words.slice(0, i).join(' ').length - name.length / 2) <
            Math.abs(words.slice(0, cut).join(' ').length - name.length / 2)
          )
            cut = i;
        variants.push([words.slice(0, cut).join(' '), words.slice(cut).join(' ')]);
      }
      let found = false;
      for (const text of variants) {
        const w = Math.max(...text.map(width)) + 8,
          h = text.length * line + 2;
        const positions = [
          [x - w / 2, y + t],
          [x - w / 2, y - t - h],
          [x + t, y - h / 2],
          [x - t - w, y - h / 2],
          [x - w * 0.18, y + t],
          [x - w * 0.82, y + t],
          [x - w * 0.18, y - h - t],
          [x - w * 0.82, y - h - t],
        ];
        if (n.side && n.kind === 'out' && !portrait) positions.unshift([x + t, y - h / 2]);
        if (important) {
          const clamped = Math.min(W - w - 5, Math.max(5, x - w / 2));
          positions.push([clamped, y + t], [clamped, y - t - h]);
          if (n.name === 'Home' && !portrait) positions.unshift([x + t, y - h / 2]);
        }
        // On narrow screens try the gaps between neighbouring orbits.
        if (extent(n))
          for (let radius = t; radius <= t + (localOutlet(n) ? 10 : 60); radius += 10) {
            for (const dx of [0.5, -0.5, 0.8, -0.8, 0, 1, -1]) {
              const dy = Math.sqrt(1 - dx * dx);
              const u = Math.max(5, Math.min(W - w - 5, x + radius * dx + ((Math.sign(dx) - 1) * w) / 2));
              positions.push([u, y + radius * dy], [u, y - radius * dy - h]);
            }
          }
        const area = areas[n.kind];
        const fits = ([u, v]) =>
          !area ||
          important ||
          !['artist', 'blog', 'tutorial', 'own'].includes(n.kind) ||
          (u >= (area[0] - ox) * zoom - 3 &&
            u + w <= (area[0] + area[2] - ox) * zoom + 3 &&
            v >= (area[1] - oy) * zoom &&
            v + h <= (area[1] + area[3] - oy) * zoom);
        // Keep branch titles near the correct dot and away from the hub.
        if (n.branch && !important) {
          const side = n.branch.dy < 0 ? -1 : 1;
          const left = Math.max(5, Math.min(W - w - 5, x - w / 2));
          positions.unshift([left, side < 0 ? y - t - h : y + t], [left, side < 0 ? y + t : y - t - h]);
          if (w > 100 * zoom && text.length === 1 && variants.length > 1) continue;
        }
        const pos = positions.find(
          ([u, v]) =>
            free(u, v, w, h) &&
            fits([u, v]) &&
            (!n.branch || important || Math.hypot(u + w / 2 - x, v + h / 2 - y) < t + Math.max(20, w * 0.36))
        );
        if (!pos) continue;
        const [u, v] = pos;
        taken.push([u, v, u + w, v + h]);
        if (player) player.labelBoxes.push([u, v, w, h, n.kind]);
        result +=
          `<g data-label="${n.index}">` +
          text
            .map((s, i) =>
              mapText(
                u + w / 2,
                v + fs + i * line,
                s,
                colorLabel,
                fs,
                important ? 600 : 500,
                'middle',
                'stroke="#0d111b" stroke-width="4" paint-order="stroke" stroke-linejoin="round"'
              )
            )
            .join('') +
          '</g>';
        found = true;
        break;
      }
      if (found && !important) quota[n.kind]--;
    }
    layer.innerHTML = result;
  }

  function renderMap() {
    const minimum = Math.ceil(selected.length / 500);
    wires = [...edges.values()].filter((e) => showWire(e, minimum));
    geometryVersion++;
    relations(minimum);
    $('sectionLinks').disabled = !sectionLinks.length;
    $('links').disabled = !forceMode() || !overviewPairs.length;
    $('ruleToggle').hidden = !forceMode();
    arrange();
    items = [...edges.values(), ...nodes.values()];
    items.forEach((n, i) => (n.index = i));
    for (const n of nodes.values()) n.wires = [];
    $('empty').hidden = !!nodes.size;
    const defs = `<defs>${[...Object.keys(groupNames), 'site', 'out'].map((k) => `<radialGradient id="glow-${k}"><stop stop-color="${palette[k]}" stop-opacity=".39"/><stop offset="1" stop-color="${palette[k]}" stop-opacity="0"/></radialGradient>`).join('')}<filter id="bloom" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="3"/></filter></defs>`;
    let edgesHTML = '';
    for (const e of wires) {
      e.a.wires.push(e);
      if (e.b !== e.a) e.b.wires.push(e);
      const out = outbound(e.b),
        c = out ? color(e.b) : e.a.kind === 'quiz' && e.b.kind === 'book' ? palette.quiz : color(e.a);
      const width = Math.min(5, 0.42 + Math.sqrt(visualWeight(e.count)) * 0.57);
      const opacity = Math.min(
        0.9,
        (out
          ? 0.68
          : e.a.side && e.b.side
            ? 0.54
            : forceMode()
              ? e.a.kind === 'quiz' && e.b.kind === 'quiz'
                ? 0.32
                : 0.115
              : e.a.kind === e.b.kind
                ? 0.185
                : 0.135) +
          Math.log2(visualWeight(e.count)) * 0.105
      );
      const d = curve(e);
      const arrowOpacity = e.a.side && e.b.side ? 0.93 : 0.46;
      edgesHTML += `<g data-item="${e.index}" role="button" aria-label="${esc(e.name)}, ${e.count} ${e.inferred ? 'inferred' : 'recorded'} transitions" class="edge${e.inferred ? ' inferred' : ''}" fill="none" stroke="${c}"><path class="wire" stroke-opacity="${opacity}" stroke-width="${width}" d="${d}"/><path stroke="transparent" stroke-width="9" d="${d}"/><path d="M-3 -2.7L1 0L-3 2.7" stroke-opacity="${arrowOpacity}" stroke-width="1.25"/></g>`;
    }

    svg.innerHTML =
      defs +
      `<g id="world"><g id="wires">${edgesHTML}</g><g id="badges" pointer-events="none"></g><g id="recommendations" pointer-events="none"></g>${forceMode() ? '' : Object.keys(areas).map(frame).join('')}<g id="dots">${nodesArray().map(nodeMarkup).join('')}</g></g><g id="labels" pointer-events="none"></g>`;
    for (const el of svg.querySelectorAll('[data-item]')) {
      const item = items[el.dataset.item];
      item.el = el;
      if (item.a) {
        item.path = el.firstElementChild;
        item.arrow = { el: el.lastElementChild };
      }
    }
    measureWires();
    for (const fold of svg.querySelectorAll('[data-fold]'))
      fold.onclick = () => {
        const overview = player && mapInteractive();
        stop();
        closeInfo();
        const kind = fold.dataset.fold;
        collapsed.has(kind) ? collapsed.delete(kind) : collapsed.add(kind);
        aggregate();
        renderMap();
        refreshSessions();
        if (overview) startAnimation(1, true);
      };
    const find = $('find');
    find.replaceChildren(new Option('Find a node…', ''));
    for (const [kind, label] of [['site', 'Site pages'], ...Object.entries(groupNames), ['out', 'Book platforms']]) {
      const g = document.createElement('optgroup');
      g.label = label;
      for (const n of nodesArray()
        .filter((n) => n.kind === kind)
        .sort((a, b) => a.name.localeCompare(b.name)))
        g.append(new Option(n.name, n.id));
      if (g.children.length) find.append(g);
    }
    fit();
    showRelations(null);
  }
  function refreshSessions() {
    for (const o of $('session').options) {
      if (!o.value) continue;
      const t = traces.find((t) => t.s.id === +o.value);
      if (t) o.text = replayLabel(t);
    }
  }
  function view() {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    $('world').setAttribute('transform', `scale(${zoom}) translate(${-ox} ${-oy})`);
    $('scale').textContent = Math.round(zoom * 100) + '%';
    layoutLabels();
    if (player) paint();
  }
  function resizeMarkers() {
    for (const n of nodes.values()) n.el.setAttribute('transform', `translate(${n.x} ${n.y}) scale(${1 / zoom})`);
    for (const e of wires) {
      const p = e.arrow;
      p.el.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${p.angle}) scale(${1 / zoom})`);
      p.el.setAttribute('visibility', e.length * zoom > e.a.r + e.b.r + 6 ? 'visible' : 'hidden');
    }
    for (const head of svg.querySelectorAll('[data-fold]')) {
      const [, , w, h] = areas[head.dataset.fold],
        factor = Math.min(1, (w * zoom) / 185, (h * zoom) / 140);
      const width = (w * zoom) / factor;
      head.setAttribute('transform', `scale(${factor / zoom})`);
      head.firstElementChild.setAttribute('width', width - 12);
      head.querySelector('.foldEnd').setAttribute('transform', `translate(${width} 0)`);
      head.querySelector('.subcount').style.display = width < 266 ? 'none' : '';
      const blank = head.parentElement.querySelector('.blank');
      if (blank) blank.setAttribute('transform', `translate(${w / 2} ${h / 2 + 10 / zoom}) scale(${1 / zoom})`);
    }
    edgeBadges();
  }
  function fit() {
    zoom = 1;
    ox = oy = 0;
    resizeMarkers();
    view();
  }
  function magnify(k, p = { x: ox + W / zoom / 2, y: oy + H / zoom / 2 }) {
    const z = Math.min(12, Math.max(0.65, zoom * k));
    ox = p.x - ((p.x - ox) * zoom) / z;
    oy = p.y - ((p.y - oy) * zoom) / z;
    zoom = z;
    resizeMarkers();
    view();
  }
  function edgeBadges() {
    const busy = [];
    let buf = '';
    for (const e of wires.slice().sort((a, b) => b.count - a.count)) {
      if (!(e.a.fold || e.b.fold || visualWeight(e.count) >= 8) || e.length * zoom < 94) continue;
      const p = e.path.getPointAtLength(e.length * 0.45);
      if (nodesArray().some((n) => Math.hypot(p.x - n.x, p.y - n.y) * zoom < n.r + 20)) continue;
      if (busy.some((t) => Math.hypot(p.x - t.x, p.y - t.y) * zoom < 32)) continue;
      busy.push(p);
      const c = color(e.b);
      const radius = Math.max(12, fmt(e.count).length * 3.5 + 5);
      buf += `<g transform="translate(${p.x} ${p.y}) scale(${1 / zoom})"><rect x="-${radius}" y="-9" width="${2 * radius}" height="18" rx="5" fill="#131928" stroke="${c}" stroke-opacity=".54"/>${mapText(0, 4, fmt(e.count), c, 11, 600, 'middle')}</g>`;
    }
    $('badges').innerHTML = buf;
  }
  function measureWires() {
    // Read all geometry before resizeMarkers writes the arrow transforms.
    for (const e of wires) {
      e.length = e.path.getTotalLength();
      const f = e.a === e.b ? 0.62 : e.a.name === 'Reviews' && e.b.name === 'Artists' ? 0.46 : 0.66;
      const at = e.path.getPointAtLength(e.length * f),
        before = e.path.getPointAtLength(Math.max(0, e.length * f - 1));
      e.arrow.x = at.x;
      e.arrow.y = at.y;
      e.arrow.angle = (Math.atan2(at.y - before.y, at.x - before.x) * 180) / Math.PI;
    }
  }
  function resizeBoard() {
    if (!svg.clientWidth || !svg.clientHeight || !nodes) return;
    const b = svg.getBoundingClientRect();
    if (Math.abs(b.width - W) < 0.2 && Math.abs(b.height - H) < 0.2) return;
    pausePhysics();
    const rx = ox / W + 0.5 / zoom,
      ry = oy / H + 0.5 / zoom;
    arrange(Math.abs(b.width - W) < 2 && Math.abs(b.height - H) < 120);
    geometryVersion++;
    ox = (rx - 0.5 / zoom) * W;
    oy = (ry - 0.5 / zoom) * H;
    for (const head of svg.querySelectorAll('[data-fold]')) {
      const [x, y, w, h] = areas[head.dataset.fold];
      const g = head.parentElement;
      g.setAttribute('transform', `translate(${x} ${y})`);
      g.firstElementChild.setAttribute('width', w);
      g.firstElementChild.setAttribute('height', h);
    }
    for (const n of nodes.values()) {
      const old = n.el,
        next = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      next.innerHTML = nodeMarkup(n);
      n.el = next.firstElementChild;
      n.el.classList.toggle('is-highlighted', emphasized.has(n));
      n.el.classList.toggle('chosen', highlighted === n);
      old.replaceWith(n.el);
    }
    for (const e of wires) {
      const d = curve(e);
      e.path.setAttribute('d', d);
      e.path.nextElementSibling.setAttribute('d', d);
    }
    measureWires();
    showRelations(focus);
    if (player) fitClouds(player);
    resizeMarkers();
    view();
  }
  new ResizeObserver(resizeBoard).observe(svg);
  const point = (e) => {
    const rect = svg.getBoundingClientRect();
    return { x: ox + (e.clientX - rect.left) / zoom, y: oy + (e.clientY - rect.top) / zoom };
  };

  $('minus').onclick = () => magnify(0.75);
  $('plus').onclick = () => magnify(1.4);
  $('fit').onclick = fit;
  $('full').onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('network').requestFullscreen();
  };
  let drag = null,
    moved = false,
    highlighted = null,
    emphasized = new Set();
  const tip = $('tip');
  let tipItem, tipWidth, tipHeight;
  let frameRequest = 0,
    delta = 1,
    pivot;
  svg.onwheel = (e) => {
    e.preventDefault();
    hideTip();
    delta *= Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.06 : e.ctrlKey ? 0.012 : 0.002));
    pivot = point(e);
    if (!frameRequest)
      frameRequest = requestAnimationFrame(() => {
        magnify(delta, pivot);
        delta = 1;
        frameRequest = 0;
      });
  };
  $('guideBtn').onclick = () => $('guide').showModal();
  $('guideClose').onclick = () => $('guide').close();
  svg.onpointerdown = (e) => {
    if (e.target.closest('[data-fold]')) return;
    const item = itemAt(e);
    const node = forceMode() && item && !item.a && mapInteractive() ? item : null;
    moved = false;
    drag = { node, nx: node?.x, ny: node?.y, x: e.clientX, y: e.clientY, ox, oy, k: zoom, id: e.pointerId };
  };
  svg.onpointermove = (e) => {
    if (drag) {
      const x = e.clientX - drag.x,
        y = e.clientY - drag.y;
      if (Math.hypot(x, y) > 4) moved = true;
      if (moved && drag.node) {
        held = drag.node;
        svg.setPointerCapture(e.pointerId);
        hideTip();
        const m = held.r + 6;
        held.x = Math.max(m, Math.min(W - m, drag.nx + x / drag.k));
        held.y = Math.max(m, Math.min(H - m, drag.ny + y / drag.k));
        if (motion) motion.age = 0;
        else {
          svg.classList.add('relaxing');
          refreshGeometry(false);
        }
        return;
      }
      if (moved) {
        svg.setPointerCapture(e.pointerId);
        hideTip();
        ox = drag.ox - x / drag.k;
        oy = drag.oy - y / drag.k;
        view();
      }
      return;
    }
    if (motion) return;
    const o = itemAt(e);
    if (o && e.pointerType !== 'touch') {
      if (o !== tipItem || tip.hidden) {
        tipItem = o;
        tip.textContent = o.name + '\n' + countLabel(o);
        tip.hidden = false;
        tipWidth = tip.offsetWidth;
        tipHeight = tip.offsetHeight;
      }
      const x = Math.min(innerWidth - tipWidth - 8, e.clientX + 14);
      const y = Math.min(innerHeight - tipHeight - 8, e.clientY + 14);
      tip.style.transform = `translate(${x}px, ${y}px)`;
      if (!focus && mapInteractive()) highlight(o);
    } else hideTip();
  };
  svg.onpointerup = svg.onpointercancel = () => {
    if (held && !motion) {
      svg.classList.remove('relaxing');
      refreshGeometry(true);
    }
    held = null;
    drag = null;
  };
  svg.onpointerleave = () => {
    hideTip();
    if (!moved) drag = null;
  };
  function itemAt(e) {
    return items[e.target.closest('[data-item]')?.dataset.item];
  }
  function hideTip() {
    tip.hidden = true;
    tipItem = null;
    if (!focus && mapInteractive() && highlighted) highlight(null);
  }
  function emphasize(next) {
    for (const it of emphasized) if (!next.has(it)) it.el?.classList.remove('is-highlighted');
    for (const it of next) if (!emphasized.has(it)) it.el?.classList.add('is-highlighted');
    svg.classList.toggle('has-highlight', next.size > 0);
    emphasized = next;
  }
  function highlight(o) {
    if (o === highlighted && o) return;
    highlighted?.el?.classList.remove('chosen');
    highlighted = o;
    showRelations(o);
    $('labels').style.opacity = o?.a ? '.87' : o ? '.82' : '1';
    $('badges').style.opacity = o ? '.25' : '1';
    const near = new Set();
    if (o) {
      near.add(o);
      o.el?.classList.add('chosen');
      for (const { a, b } of relatedLinks(o)) near.add(a).add(b);
      for (const e of o.a ? [o] : o.wires) near.add(e).add(e.a).add(e.b);
    }
    emphasize(near);
  }
  function countLabel(o) {
    const sessions = fmt(o.ids.size) + ' session' + (o.ids.size === 1 ? '' : 's');
    if (o.kind === 'quiz' && o.id !== 'map') {
      const answers = fmt(o.answers) + (o.answers === 1 ? ' quiz answer' : ' quiz answers');
      const stops = fmt(o.stops) + (o.stops === 1 ? ' inferred stop' : ' inferred stops');
      return answers + ' · ' + stops + ' · ' + sessions;
    }
    if (o.a && (o.a.kind === 'quiz' || o.b.kind === 'quiz')) {
      const recorded = edges.get(edgeKey(o.a, o.b, false))?.count ?? 0;
      const inferred = edges.get(edgeKey(o.a, o.b, true))?.count ?? 0;
      return fmt(recorded) + ' recorded · ' + fmt(inferred) + ' inferred\n' +
        (o.inferred ? 'Dashed' : 'Solid') + ' arrow · ' + sessions;
    }
    const unit = ['pHome', 'pArtists'].includes(o.id)
      ? 'page view'
      : o.a
        ? 'transition'
        : outbound(o)
          ? 'click'
          : 'visit';
    return fmt(o.count) + ' ' + unit + (o.count === 1 ? '' : 's') + ' · ' + sessions;
  }
  function closeInfo() {
    focus = null;
    $('info').hidden = true;
    tip.hidden = true;
    tipItem = null;
    $('find').value = '';
    if (items.length) {
      highlight(null);
      if (player?.single) highlightSession(player);
      layoutLabels();
    }
  }
  function inspect(o) {
    pausePhysics();
    $('physicsBox').hidden = true;
    $('physics').setAttribute('aria-expanded', 'false');
    if (!o) return closeInfo();
    // A finished replay is the live overview. Inspect it without clearing
    // the canvas, rebuilding the tracks or restarting the orbit clock.
    if (player && player.t < player.duration) stop();
    focus = o;
    highlight(o);
    layoutLabels();
    tip.hidden = true;
    const panel = $('info');
    const link = (obj, name, count) =>
      `<button class=connection data-link="${obj.index}"><span>${esc(name)}</span><b>${fmt(count)}</b></button>`;
    let content = `<div class=row><h2>${esc(o.name)}</h2><button id=dismiss aria-label="Close details">×</button></div><p>${countLabel(o)}</p>`;
    if (o.a)
      content += `<small>Source and destination</small>${link(o.a, o.a.name, o.a.count)}${link(o.b, o.b.name, o.b.count)}`;
    else {
      if (o.recs.length) {
        content += `<small>${o.kind === 'quiz' ? 'Books recommended by this question' : 'Recommended by'} · on this map</small>`;
        const ordered = o.recs.slice().sort((a, b) => b.hits - a.hits);
        for (const r of ordered) {
          const dest = o === r.a ? r.b : r.a;
          content += `<button class="connection matched" data-link="${dest.index}"><span>${esc(dest.name)}<em>“${esc(r.answer)}” · ${fmt(r.hits)} answer${r.hits === 1 ? '' : 's'}</em></span>↗</button>`;
        }
        content +=
          '<p class="explain">Dotted lines show quiz rules. Counts show answer selections. Traffic is listed separately.</p>';
      }
      const notes = [...o.notes].filter(([k]) => !o.recs.some((r) => o === r.a && r.answer === k));
      if (notes.length)
        content +=
          `<small>${o.kind === 'artist' ? 'Destinations' : o.kind === 'out' ? 'Button positions' : o.recs.length ? 'Other answers' : 'Answers'}</small>` +
          notes
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `<div class=row>${esc(k)}<b>${v}</b></div>`)
            .join('');
      for (const dir of ['a', 'b']) {
        const list = [...edges.values()].filter((e) => e[dir] === o).sort((a, b) => b.count - a.count);
        if (list.length)
          content +=
            `<small>${dir === 'a' ? 'Outgoing' : 'Incoming'} transitions</small>` +
            list.map((e) => link(e, (dir === 'a' ? e.b : e.a).name + (e.inferred ? ' (inferred)' : ''), e.count)).join('');
      }
    }
    panel.innerHTML = content + '<button class=primary id=isolate>Filter to matching sessions</button>';
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.style.left = (o.a ? o.b : o).x > ox + (W * 0.5) / zoom ? '14px' : 'auto';
    $('dismiss').onclick = closeInfo;
    $('isolate').onclick = () => {
      filter = o;
      draw();
    };
    for (const b of panel.querySelectorAll('[data-link]')) b.onclick = () => inspect(items[b.dataset.link]);
  }
  svg.onclick = (e) => {
    if (!moved && !e.target.closest('[data-fold]')) inspect(itemAt(e));
  };
  svg.onkeydown = (e) => {
    if (['Enter', ' '].includes(e.key)) {
      e.preventDefault();
      if (e.target.dataset.fold) e.target.onclick();
      else inspect(itemAt(e));
    }
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('periodPicker').matches(':popover-open')) {
      closeInfo();
      if (!$('physicsBox').hidden) $('physics').click();
    }
  });
  $('find').onchange = () => {
    fit();
    inspect(nodes.get($('find').value));
  };

  // Use the same offsets when scrubbing and replaying. Each session has its own
  // landing spot on a given node, shared by its incoming and outgoing paths.
  function variation(id, key) {
    let n = Math.imul(id + 1, 0x9e3779b1);
    for (let j = 0; j < key.length; j++) n = Math.imul(n ^ key.charCodeAt(j), 16777619);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  const fireColors = ['#ffda83', '#88f2e1', '#c0aaff', '#93dbff', '#ffb88c', '#a6ffbc'];
  function flightPlan({ track }, single, seed, factor) {
    const landings = new Map();
    function landing(node) {
      if (landings.has(node)) return landings.get(node);
      const angle = variation(seed, 'angle' + node.id) * Math.PI * 2;
      const radius =
        Math.sqrt(variation(seed, 'spread' + node.id)) *
        (single ? 1.25 : Math.min(node.r + 3 + Math.log10(factor) * 3, 2 + 1.65 * Math.sqrt(node.ids.size * factor)));
      const pos = { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
      landings.set(node, pos);
      return pos;
    }
    return track.map(({ node, link }, j) => {
      const bend = variation(seed, 'bend' + j) * 2 - 1;
      const drift = variation(seed, 'drift' + j) * 2 - 1;
      return {
        factor,
        from: landing(link ? link.a : node),
        to: landing(node),
        bend,
        drift,
        phase: variation(seed, 'phase' + j) * Math.PI * 2,
      };
    });
  }
  // A shared lookup per edge avoids measuring the same SVG curve for every firefly.
  const replayPath = document.createElementNS(svg.namespaceURI, 'path');
  function alongEdge(link, t) {
    if (link.sampleVersion !== geometryVersion) {
      const path = link.path || replayPath;
      if (!link.path) {
        path.setAttribute('d', curve(link));
        link.length = path.getTotalLength();
      }
      link.samples = Array.from({ length: 25 }, (_, i) => path.getPointAtLength((link.length * i) / 24));
      link.sampleVersion = geometryVersion;
    }
    const slot = Math.min(23, Math.floor(t * 24)),
      a = link.samples[slot],
      b = link.samples[slot + 1];
    const f = t * 24 - slot;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }
  function flightPoint(node, link, plan, t, single, travelSeconds) {
    const { from, to, bend, drift } = plan;
    if (!link) return { x: node.x + to.x / zoom, y: node.y + to.y / zoom };
    const u = t * t * (3 - 2 * t),
      at = alongEdge(link, u);
    const vx = link.b.x - link.a.x,
      vy = link.b.y - link.a.y;
    const dist = Math.hypot(vx, vy) || 1;
    const fan = Math.min(
      link.length * zoom * 0.21,
      single ? 1.6 : Math.min(29, 3 + 2.65 * Math.sqrt(link.ids.size * plan.factor))
    );
    const lateral = Math.sin(Math.PI * u) * fan * (bend + drift * 0.21 * Math.sin(u * Math.PI * 2));
    at.x += (from.x + (to.x - from.x) * u - (vy / dist) * lateral) / zoom;
    at.y += (from.y + (to.y - from.y) * u + (vx / dist) * lateral) / zoom;
    const a = plan.arrival;
    if (a && t > 0.38) {
      // Sample the same bend for the head and trail. Zero slope and curvature
      // at both ends preserve the incoming and orbital velocities.
      const v = (t - 0.38) / 0.62;
      const mix = v ** 3 * (10 + v * (6 * v - 15));
      const angle = a.entry - Math.atan((1 - t) * travelSeconds * a.omega * a.rate);
      // Ease around the rim instead of crossing the centre of the icon.
      const radius = (mix * (2 - mix) * a.radius) / zoom;
      at.x += mix * (node.x - at.x) + radius * Math.cos(angle);
      at.y += mix * (node.y - at.y) + radius * Math.sin(angle);
      at.mix = mix;
      at.angle = angle;
    }
    return at;
  }

  // Travelling fireflies share the map overlay. After arrival each cloud
  // moves with its SVG node, even while the browser composites a zoom.
  const ctx = $('fireflies').getContext('2d');
  const sprites = new Map();
  function sprite(c, orbital = false) {
    const key = orbital ? c + '-orbit' : c;
    if (sprites.has(key)) return sprites.get(key);
    const tile = document.createElement('canvas');
    tile.width = tile.height = 48;
    const b = tile.getContext('2d'),
      g = b.createRadialGradient(24, 24, 0, 24, 24, 24);
    for (const [u, col] of [
      [0, '#fffef4'],
      [0.13, '#fffbe7'],
      [0.21, c + 'fa'],
      [0.32, c + (orbital ? '80' : '9c')],
      [0.54, c + (orbital ? '34' : '42')],
      [1, c + '00'],
    ])
      g.addColorStop(u, col);
    b.fillStyle = g;
    b.fillRect(0, 0, 48, 48);
    sprites.set(key, tile);
    return tile;
  }
  // Shift hue in 60° sectors, keeping the node's saturation and lightness.
  // Each platform shares 19 cached sprites from −27° to +27°.
  function orbitLights(hex) {
    const [r, g, b] = hex
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16));
    const high = Math.max(r, g, b),
      low = Math.min(r, g, b),
      span = high - low;
    const hue = !span ? 0 : high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span;
    return Array.from({ length: 19 }, (_, i) => {
      const h = (hue + 6 + ((i - 9) * 3) / 60) % 6;
      const rgb = [0, 4, 2].map((offset) => {
        const k = (h + offset) % 6;
        return Math.round(high - span * Math.max(0, Math.min(1, 5 - k, k - 1)))
          .toString(16)
          .padStart(2, '0');
      });
      return sprite('#' + rgb.join(''), true);
    });
  }
  function glint(tile, x, y, r, alpha, layer = ctx) {
    if (alpha <= 0.003 || (layer === ctx && (x < -r || y < -r || x > W + r || y > H + r))) return;
    layer.globalAlpha = Math.min(alpha, 1);
    layer.drawImage(tile, x - r, y - r, r * 2, r * 2);
  }
  function clearLayer(layer = ctx) {
    layer.setTransform(1, 0, 0, 1, 0, 0);
    layer.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
  }
  function prepareLayer(layer, width, height, centred = false) {
    const surface = layer.canvas;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    if (surface.width !== w || surface.height !== h) {
      surface.width = w;
      surface.height = h;
    }
    clearLayer(layer);
    layer.setTransform(w / width, 0, 0, h / height, centred ? w / 2 : 0, centred ? h / 2 : 0);
  }
  function attachOrbit(node, cloud) {
    if (!cloud.layer) {
      const holder = document.createElementNS(svg.namespaceURI, 'foreignObject');
      holder.setAttribute('pointer-events', 'none');
      holder.setAttribute('aria-hidden', 'true');
      const surface = document.createElement('canvas');
      surface.style.cssText = 'display:block;width:100%;height:100%';
      holder.append(surface);
      cloud.holder = holder;
      cloud.layer = surface.getContext('2d');
    }
    // The icon is at (0, 0) in this group. Both inherit the same translation
    // and inverse scale, so orbit radii stay in screen pixels at any zoom.
    const { holder } = cloud;
    const half = Math.ceil(cloud.extent);
    cloud.size = 2 * half;
    holder.setAttribute('x', -half);
    holder.setAttribute('y', -half);
    holder.setAttribute('width', cloud.size);
    holder.setAttribute('height', cloud.size);
    if (holder.parentNode !== node.el) node.el.append(holder);
  }
  // Keep the same gravity scale, but soften the tangential speed near
  // the icon. The offset is in screen pixels, just like the orbit radius.
  const orbitMu = ((2 * Math.PI) / 5) ** 2 * 25 ** 3;
  const orbitSoftening = 24;
  const orbitSpeed = 0.5;
  const orbitFalloff = 3.6;
  const orbitMass = (hits) => 1 + 0.6 * Math.sqrt(hits);
  function buildClouds(p) {
    p.clouds = new Map();
    for (const { time, duration, track, seed, plan } of p.tracks) {
      track.forEach(({ node, link }, step) => {
        if (!outbound(node)) return;
        if (!p.clouds.has(node)) p.clouds.set(node, { arrivals: [], count: 0, lights: orbitLights(color(node)) });
        const c = p.clouds.get(node),
          i = c.arrivals.length;
        const key = step + '-' + node.id;
        const phase = i * 2.399963 + variation(seed, 'angle' + key) * 0.6;
        // Give each simulated copy its own approach, ending on the near side
        // of the orbit, a little clockwise from the incoming edge.
        const a = {
          at: time + duration * (step + (link ? 1 / 1.27 : 0)),
          phase,
          entry: link
            ? Math.atan2(link.a.y - node.y, link.a.x - node.x) + 0.55 + 0.76 * variation(seed, 'entry' + key)
            : phase,
          // Sample a radial Gaussian truncated at the halo boundary. Its
          // density tapers to exp(-falloff) of the density at the inner rim.
          depth: -Math.log1p(variation(seed, 'depth' + key) * Math.expm1(-orbitFalloff)) / orbitFalloff,
          light: c.lights[Math.floor(variation(seed, 'orbitHue' + key) * c.lights.length)],
          flicker: variation(seed, 'flicker' + key),
        };
        plan[step].arrival = a;
        c.arrivals.push(a);
      });
    }
    for (const c of p.clouds.values()) {
      c.arrivals.sort((a, b) => a.at - b.at);
      // Integrate sqrt(mass) between arrivals so scrubbing can recover the
      // phase at any point without applying the final mass to the whole replay.
      let elapsed = 0,
        last = 0,
        rate = 1;
      for (const [i, a] of c.arrivals.entries()) {
        elapsed += (a.at - last) * rate;
        a.elapsed = elapsed;
        last = a.at;
        a.rank = i + 1;
        rate = a.rate = Math.sqrt(orbitMass(a.rank));
      }
    }
    fitClouds(p);
  }
  function fitClouds(p) {
    for (const [node, c] of p.clouds) {
      // Keep radii fixed. Reserve the full halo so labels stay put during replay.
      const inner = node.r + (localOutlet(node) ? 3 : 6);
      const desired = localOutlet(node)
        ? inner + Math.min(12, 4 + Math.sqrt(c.arrivals.length))
        : inner + 13 + Math.min(64, Math.sqrt(c.arrivals.length) * 1.85);
      let available = Math.min(node.x, W - node.x, node.y, H - node.y) - 5;
      if (portrait && !forceMode()) available = Math.min(available, H - node.y - 32);
      else if (W - node.x < desired + 110) {
        // Keep a label-sized gap between vertically stacked clouds.
        for (const other of p.clouds.keys()) {
          if (other !== node && other.kind === node.kind && Math.abs(other.x - node.x) < desired + 110)
            available = Math.min(available, Math.abs(other.y - node.y) / 2 - 21);
        }
      }
      const outer = Math.min(desired, Math.max(inner + 6, available));
      c.scale = Math.max(0.62, outer / desired) * (localOutlet(node) ? 0.65 : 1);
      c.extent = outer + 9;
      attachOrbit(node, c);
      for (const a of c.arrivals) {
        a.radius = Math.sqrt(inner * inner + a.depth * (outer * outer - inner * inner));
        a.omega = (orbitSpeed * Math.sqrt(orbitMu / (a.radius + orbitSoftening))) / a.radius;
        // Keep the inner glow intact and soften the sparse edge of each cloud.
        a.fade = ((a.radius - inner) / (outer - inner)) ** 2;
      }
    }
  }
  // The incoming light and its permanent marker share this renderer. At the
  // join their position, clockwise velocity, colour, pulse and trail agree.
  function drawOrbit(p, c, a, angle, count, rate, incoming = null) {
    const mix = incoming?.mix ?? 1;
    const density = Math.min(1, Math.sqrt(count / 650));
    const pulse = 0.5 + 0.5 * Math.sin((p.clock / 1000) * (2.6 + a.flicker * 3.2) + a.phase);
    let r = (7.8 - 3.6 * density) * c.scale * (0.76 + 0.35 * pulse) * (1 - 0.09 * a.fade);
    let opacity = (0.48 + 0.51 * pulse) * (1 - 0.27 * density) * (1 - 0.32 * a.fade);
    const dx = a.radius * Math.cos(angle),
      dy = a.radius * Math.sin(angle);
    const layer = incoming ? ctx : c.layer;
    const x = incoming?.x ?? dx;
    const y = incoming?.y ?? dy;
    if (incoming) {
      r += (1 - mix) * (incoming.size - r);
      opacity += (1 - mix) * (incoming.opacity - opacity);
    }
    const trail = count > 250 ? 2 : 5;
    const arc = Math.min(0.55, a.omega * rate * 0.24);
    for (let j = trail; j > 0; j--) {
      const f = j / trail,
        theta = angle - arc * f;
      glint(
        a.light,
        x - dx + a.radius * Math.cos(theta),
        y - dy + a.radius * Math.sin(theta),
        r * (0.64 - 0.3 * f),
        opacity * (0.42 - 0.36 * f) * mix,
        layer
      );
    }
    if (incoming) {
      glint(incoming.tile, x, y, r, opacity * (1 - mix));
      // Add the weighted sprites so the core stays bright through the crossfade.
      ctx.globalCompositeOperation = 'lighter';
    }
    glint(a.light, x, y, r, opacity * mix, layer);
    if (incoming) ctx.globalCompositeOperation = 'source-over';
  }
  function paintClouds(p) {
    let hits = 0;
    // Mask only travelling fireflies. Never erase a platform's orbit.
    if (!p.complete && p.labelBoxes) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#10131b';
      for (const [x, y, w, h, kind] of p.labelBoxes) {
        ctx.globalAlpha = kind === 'out' ? 0.91 : 0.59;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 4);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    for (const c of p.clouds.values()) {
      const previous = c.count;
      while (c.count < c.arrivals.length && c.arrivals[c.count].at <= p.t) c.count++;
      while (c.count > 0 && c.arrivals[c.count - 1].at > p.t) c.count--;
      hits += c.count;
      const latest = c.arrivals[c.count - 1],
        rate = latest?.rate ?? 1;
      const elapsed = latest ? latest.elapsed + (p.t - latest.at) * rate : p.t;
      // Use wall time for motion, even after playback ends. Average the rate
      // over arrivals in this frame so new clicks change speed without jumps.
      const reset = c.lastClock === undefined || p.seek !== c.seek || p.clock < c.lastClock || p.t < c.lastT;
      const dt = p.t - c.lastT,
        wall = p.clock - c.lastClock;
      const scale = reset || !dt ? 1 : wall / dt;
      if (reset) c.phaseTime = elapsed;
      else c.phaseTime += dt ? (elapsed - c.elapsed) * scale : wall * rate;
      // Anchor at the exact crossing, even if several clicks land in one frame.
      for (let i = reset ? 0 : previous; i < c.count; i++) {
        const a = c.arrivals[i];
        a.joinTime = reset ? a.elapsed : c.phaseTime - (elapsed - a.elapsed) * scale;
      }
      c.lastClock = p.clock;
      c.lastT = p.t;
      c.elapsed = elapsed;
      c.seek = p.seek;
      if (c.count || previous) prepareLayer(c.layer, c.size, c.size, true);
      for (let i = 0; i < c.count; i++) {
        const a = c.arrivals[i];
        const angle = a.entry + ((c.phaseTime - a.joinTime) / 1000) * a.omega;
        drawOrbit(p, c, a, angle, c.count, rate);
      }
    }
    p.hits = hits;
    const text = fmt(hits) + (p.factor > 1 ? ' simulated' : '') + ' outbound ' + (hits === 1 ? 'click' : 'clicks');
    if ($('hits').textContent !== text) $('hits').textContent = text;
  }
  function stop() {
    svg.classList.remove('replaying');
    if (player) {
      cancelAnimationFrame(player.frame);
      for (const cloud of player.clouds.values()) cloud.holder.remove();
      clearLayer();
      player = null;
      highlight(null);
      layoutLabels();
    }
    $('player').hidden = true;
    $('animate').innerHTML = icon('play') + 'Animate';
  }
  function highlightSession(p) {
    $('labels').style.opacity = '.38';
    $('badges').style.opacity = '.22';
    emphasize(p.sessionItems);
  }
  function startAnimation(progress = 0, paused = false) {
    pausePhysics();
    stop();
    closeInfo();
    const single = +$('session').value,
      factor = +$('multiplier').value;
    const clips = traces
      .filter((t) => !single || t.s.id === single)
      .flatMap(({ s, track, windows }) =>
        windows.map((steps, index) => ({ s, track: steps, originalLength: track.length, index, parts: windows.length }))
      );
    if (!clips.length) return;
    $('recommendations').replaceChildren();
    const p = (player = {
      t: 0,
      clock: 0,
      frame: 0,
      paused,
      tracks: [],
      duration: 0,
      single,
      factor,
      cycle: 1,
      hold: 0,
      hits: 0,
    });
    const stepMs = single ? 1100 : 760;
    const starts = new Map();
    for (const { track } of clips) {
      const origin = track[0].node;
      if (!starts.has(origin)) starts.set(origin, starts.size);
    }
    const spread = Math.min(3000, Math.max(0, starts.size - 1) * 105);
    for (let copy = 0; copy < factor; copy++) {
      let cursor = 0;
      for (const t of clips) {
        const seed = t.s.id + copy * (currentRows.length + 1);
        const base = (spread * starts.get(t.track[0].node)) / Math.max(1, starts.size - 1);
        const duration = stepMs * (copy === 0 ? 1 : 0.86 + 0.28 * variation(seed, 'pace'));
        const jitter = variation(seed, 'start' + t.index);
        const time = single
          ? cursor + (t.index === 0 && copy ? jitter * duration * 0.46 : 0)
          : base + jitter * duration * (factor > 1 ? 1.05 : 0.42);
        const span = t.track.length * duration;
        cursor = time + span;
        p.duration = Math.max(p.duration, cursor);
        const plan = flightPlan(t, single && factor === 1, seed, factor);
        const hue = single && factor === 1 ? 1 : Math.floor(variation(seed, 'hue') * fireColors.length);
        p.tracks.push({
          s: t.s,
          track: t.track,
          index: t.index,
          parts: t.parts,
          originalLength: t.originalLength,
          seed,
          time,
          span,
          duration,
          plan,
          tile: sprite(fireColors[hue]),
        });
      }
    }
    buildClouds(p);
    if (single) {
      p.sessionItems = new Set(clips.flatMap((w) => w.track.flatMap(({ node, link }) => link ? [node, link] : [node])));
      highlightSession(p);
    }
    $('player').hidden = false;
    p.t = p.duration * progress;
    p.clock = p.t;
    layoutLabels();
    p.last = performance.now();
    playbackButton();
    paint();
    if (!paused || progress === 1) schedule();
  }
  function paint() {
    const p = player;
    if (!p) return;
    const complete = p.t >= p.duration;
    if (!complete) prepareLayer(ctx, W, H);
    else if (!p.complete) clearLayer();
    // Scrubbing to the end can complete the path one frame before it pauses.
    const overview = mapInteractive();
    if (p.complete !== complete || p.overview !== overview) {
      p.complete = complete;
      p.overview = overview;
      svg.classList.toggle('replaying', !complete);
      if (!p.single) highlight(null);
    }
    const solo = p.single && p.factor === 1;
    let active = 0,
      desc = '';
    const scale = p.factor === 100 ? 0.59 : p.factor === 10 ? 0.82 : 1;
    const alpha = p.factor === 100 ? 0.58 : p.factor === 10 ? 0.85 : 1;
    if (!complete)
      for (const entry of p.tracks) {
        const u = (p.t - entry.time) / entry.duration;
        if (u < 0 || u >= entry.track.length) continue;
        active++;
        const { s, track, plan, index, parts, originalLength, tile } = entry;
        const step = Math.floor(u),
          f = u - step,
          { node, link, action } = track[step];
        const t = Math.min(1, f * 1.27),
          flight = plan[step];
        if (solo)
          desc =
            '#' +
            s.id +
            ' · ' +
            (step + 1) +
            ' / ' +
            track.length +
            (parts > 1 ? ' · Clip ' + (index + 1) + ' / ' + parts : originalLength > track.length ? ' (trimmed)' : '') +
            ' · ' +
            (link ? link.name : node.name) +
            (action.e.answer ? ' · ' + action.e.answer : '');
        const a = flight.arrival;
        if (a && p.t >= a.at) continue;
        const travelSeconds = a ? entry.duration / 1.27 / 1000 / parseFloat($('speed').value) : 0;
        const at = flightPoint(node, link, flight, t, solo, travelSeconds);
        const pulse = 0.5 + 0.5 * Math.sin(flight.phase + p.t * 0.009);
        if (!link && p.factor > 1) {
          const d = ((p.factor === 100 ? 6 : 3) * Math.sin(f * Math.PI)) / zoom;
          at.x += d * Math.sin(flight.phase + f * 3);
          at.y += d * Math.cos(flight.phase + f * 3);
        }
        const size = (solo ? 10 : 8) * scale * (0.86 + 0.24 * pulse) * (link ? 1 : 1 + 0.21 * Math.sin(Math.PI * f));
        const fadeIn = !link ? Math.min(1, f * 6) : 1;
        const fadeOut = step === track.length - 1 || !track[step + 1].link ? Math.min(1, (1 - f) * 6) : 1;
        const opacity = fadeIn * fadeOut * alpha * (solo ? 1 : 0.72 + 0.28 * pulse);
        const mix = at.mix || 0;
        if (link && t < 1 && t > 0) {
          const count = solo ? 7 : p.factor === 100 ? 1 : 3;
          const trail = Math.min(0.15, ((solo ? 23 : 11) * scale) / (link.length * zoom || 1));
          for (let k = count; k >= 1; k--) {
            const z = flightPoint(node, link, flight, Math.max(0, t - (trail * k) / count), solo, travelSeconds);
            glint(
              tile,
              (z.x - ox) * zoom,
              (z.y - oy) * zoom,
              size * 0.56,
              opacity * (0.48 - (0.34 * k) / (count + 1)) * (1 - mix) ** 2
            );
          }
        }
        const x = (at.x - ox) * zoom,
          y = (at.y - oy) * zoom;
        if (mix > 0) {
          drawOrbit(p, p.clouds.get(node), a, at.angle, a.rank, a.rate, { mix, x, y, size, opacity, tile });
        } else glint(tile, x, y, size, opacity * (!link && p.factor === 100 ? 0.68 : 1));
      }
    p.active = active;
    paintClouds(p);
    $('progress').value = (p.t / p.duration) * 1000;
    const prefix =
      ($('loop').checked ? 'Loop ' + p.cycle + ' · ' : '') + (p.factor > 1 ? p.factor + '× preview · ' : '');
    const status =
      prefix +
      (complete ? 'Replay complete' : solo ? desc : fmt(active) + ' active · ' + fmt(p.tracks.length) + ' paths');
    if ($('playing').textContent !== status) {
      $('playing').textContent = status;
      $('playing').title = status;
    }
  }
  function playbackButton() {
    const p = player,
      el = $('animate');
    const label = !p.paused ? 'Pause' : p.t >= p.duration ? 'Replay' : 'Resume';
    if (el.textContent !== label) el.innerHTML = icon(p.paused ? 'play' : 'pause') + label;
  }
  function schedule() {
    const p = player;
    if (!p || p.frame) return;
    if (!p.paused || (p.t >= p.duration && p.hits && !matchMedia('(prefers-reduced-motion: reduce)').matches))
      p.frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    const p = player;
    if (!p) return;
    p.frame = 0;
    const dt = Math.min(120, Math.max(0, now - p.last));
    p.last = now;
    p.clock += dt;
    if (!p.paused) {
      p.t = Math.min(p.duration, p.t + dt * parseFloat($('speed').value));
      if (p.t >= p.duration) {
        if ($('loop').checked) {
          p.hold += dt;
          if (p.hold >= 950) {
            p.hold = 0;
            p.t = 0;
            p.clock = 0;
            p.cycle++;
          }
        } else {
          p.paused = true;
          playbackButton();
        }
      }
    }
    paint();
    schedule();
  }
  $('animate').onclick = () => {
    if (!player) return startAnimation();
    pausePhysics();
    if (focus) closeInfo();
    const p = player;
    if (p.paused && p.t >= p.duration) {
      p.t = 0;
      p.clock = 0;
      p.hold = 0;
      p.cycle = 1;
    }
    p.paused = !p.paused;
    layoutLabels();
    p.last = performance.now();
    playbackButton();
    paint();
    schedule();
  };
  $('session').onchange = stop;
  $('multiplier').onchange = () => {
    if (player) startAnimation(player.t / player.duration, player.paused);
  };
  $('loop').onchange = () => {
    if (!player) return;
    const p = player;
    p.hold = 0;
    if ($('loop').checked && p.t >= p.duration) {
      p.paused = false;
      p.last = performance.now();
      p.t = p.clock = 0;
      p.cycle++;
    }
    playbackButton();
    paint();
    schedule();
  };
  $('progress').oninput = () => {
    const p = player;
    p.seek = (p.seek || 0) + 1;
    p.t = (p.duration * +$('progress').value) / 1000;
    p.clock = p.t;
    p.hold = 0;
    playbackButton();
    paint();
    schedule();
  };
  $('stop').onclick = stop;

  $('clearEmpty').onclick = $('reset').onclick;
  const refreshCTR = attachCTR(page, books);
  const refreshFlowchartChoices = attachFlowchartChoices({ rules, questions, title, esc, fmt, pct });
  const target = tabs.find((t) => t.getAttribute('aria-controls') === location.hash.slice(1));
  let initial = true;
  const quality = $('qualityFilter');
  const preset = new URLSearchParams(location.search).get('quality');
  quality.value = ['all', 'flagged'].includes(preset) ? preset : 'human';
  let currentRows, currentPeriod;
  quality.onchange = () => {
    const url = new URL(location.href);
    if (quality.value === 'human') url.searchParams.delete('quality');
    else url.searchParams.set('quality', quality.value);
    history.replaceState(null, '', url);
    render(currentRows, currentPeriod);
  };
  return render;
  function render(rows, period) {
    currentRows = rows;
    currentPeriod = period;
    // Keep replay numbers stable while switching traffic filters.
    const sessions = rows.map(session);
    const filtered =
      quality.value === 'all' ? sessions : sessions.filter((s) => suspicious(s) === (quality.value === 'flagged'));
    init(filtered);
    refreshCTR(data, period + ' · ' + quality.selectedOptions[0].text);
    refreshFlowchartChoices(data);
    showDiscovery(data, { esc, fmt, pct, title, questions });
    $('noSessions').hidden = filtered.length !== 0;
    if (initial && target) tab(target.getAttribute('aria-controls'));
    initial = false;
  }
}
