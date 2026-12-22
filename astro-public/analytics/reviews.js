export function attachCTR(data, period, page, books) {
  const root = document.getElementById('ctr').attachShadow({ mode: 'open' });
  root.append(document.getElementById('ctrTemplate').content.cloneNode(true));
  const $ = (id) => root.getElementById(id);
  const fmt = (n) => n.toLocaleString('en-AU'),
    pct = (c, v) => (v && c <= v ? ((100 * c) / v).toLocaleString('en-AU', { maximumFractionDigits: 2 }) + '%' : '—');
  const title = (s) => s.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const label = (s) => ({ webnovel: 'Webnovel', mangatx: 'MangaTX', spacebattles: 'SpaceBattles' })[s] || title(s);
  const clickText = (r) => fmt(r.clicks);
  const ctrText = (r) => pct(r.clicks, r.views);
  let records = [],
    report;
  const progressFields = [
    ['input', 'Input'],
    ['engaged', '15s'],
    ['half', 'Halfway'],
    ['end', 'End'],
    ['completion', 'Completion'],
  ];

  function buildAudience({ rows }) {
    const platforms = new Set(),
      records = [];
    for (const [path, r] of rows) {
      if (!path || !r.views) continue;
      const slug = path.split('/')[2],
        book = books[slug];
      const keys = [...new Set([...(book?.[2] || []), ...r.cells.keys()])];
      for (const k of keys) platforms.add(k);
      records.push({
        ...r,
        path,
        ctr: r.clicks / r.views,
        completion: r.end / r.views,
        name: book?.[0] || title(slug),
        author: book?.[1] || '',
        keys,
      });
    }
    const totals = rows.get('');
    const weight = (k) => (totals.cells.get(k)?.summary || 0) + (totals.cells.get(k)?.after_review || 0);
    const keys = [...platforms].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
    return { totals, rows: records, keys };
  }
  function showAudience() {
    const engaged = $('audience').value === 'engaged';
    const { totals, rows, keys } = report[$('audience').value];
    records = rows;
    $('source').textContent = report[$('audience').value].source;
    $('audienceLabel').textContent = engaged ? 'Engaged readers' : 'Review visitors';
    $('visitors').textContent = fmt(totals.views);
    $('clickers').textContent = clickText(totals);
    $('ctr').textContent = ctrText(totals);
    const progress = !engaged && ['input', 'engaged', 'half', 'end'].some((k) => totals[k] != null);
    $('mode').options[2].disabled = !progress;
    $('mode').options[3].disabled = engaged || totals.end == null;
    if ($('mode').selectedOptions[0].disabled) $('mode').value = 'rates';
    $('quality').textContent = progress
      ? progressFields
          .map(
            ([k, label]) =>
              label +
              ' ' +
              (k === 'completion' ? (totals.end == null ? '—' : pct(totals.end, totals.views)) : (totals[k] ?? '—'))
          )
          .join('  ·  ')
      : engaged
        ? 'Only clicks on the same page load as 15 seconds of foreground time.'
        : 'No engagement events in this period.';
    $('platform').replaceChildren(new Option('All platforms', ''), ...keys.map((k) => new Option(label(k), k)));
    $('sort').value = 'clicks';
    ascending = false;
    $('data').scrollLeft = 0;
    showMode();
  }
  const legend = $('legend').textContent;
  function showMode() {
    const mode = $('mode').value,
      progress = mode === 'progress',
      exposure = mode === 'exposure';
    $('platform').disabled = progress;
    if (progress) $('platform').value = '';
    $('legend').textContent = progress
      ? 'Input, 15s, halfway and end show unique users. Completion is end users divided by review visitors.'
      : exposure
        ? 'Lower button clickers divided by visitors exposed to the lower links. Overall CTR uses all review visitors.'
        : legend;
    const sort = $('sort'),
      selected = sort.value;
    sort.querySelectorAll('[data-button]').forEach((o) => o.remove());
    const add = (label, value) => {
      const opt = new Option(label, value);
      opt.dataset.button = 'true';
      sort.add(opt);
    };
    if (progress) for (const [key, label] of progressFields) add(label, key);
    else
      for (const k of report[$('audience').value].keys) {
        if ($('platform').value && $('platform').value !== k) continue;
        if (!exposure) add(label(k) + ' · top', k + ':summary');
        add(label(k) + ' · below', k + ':after_review');
      }
    sort.value = selected;
    if (!sort.value) {
      sort.value = 'clicks';
      ascending = false;
    }
    $('data').scrollLeft = 0;
    render();
  }
  function el(parent, tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    parent.append(e);
    return e;
  }
  let ascending = false;
  function render() {
    const q = $('query').value.toLowerCase().trim(),
      platform = $('platform').value,
      sort = $('sort').value;
    const keys = platform ? [platform] : Array.from($('platform').options, (o) => o.value).filter(Boolean);
    const counts = $('mode').value === 'counts',
      progress = $('mode').value === 'progress',
      exposure = $('mode').value === 'exposure';
    const positions = exposure ? ['after_review'] : ['summary', 'after_review'];
    const rows = records.filter(
      (r) =>
        (r.name + ' ' + r.author + ' ' + r.path).toLowerCase().includes(q) && (!platform || r.keys.includes(platform))
    );
    function buttonValue(r, k, pos) {
      if (!r.keys.includes(k)) return null;
      return r.cells.get(k)?.[pos] ?? 0;
    }
    function value(r) {
      if (!sort.includes(':')) return sort === 'ctr' && (!r.views || r.clicks > r.views) ? null : r[sort];
      const [key, pos] = sort.split(':'),
        n = buttonValue(r, key, pos);
      if (counts || n == null) return n;
      const base = exposure ? r.end : r.views;
      return base && n <= base ? n / base : null;
    }
    rows.sort((a, b) => {
      const x = value(a),
        y = value(b);
      if ((x == null) !== (y == null)) return x == null ? 1 : -1;
      const diff = sort === 'name' ? x.localeCompare(y) : x - y;
      return (ascending ? diff : -diff) || b.views - a.views || a.name.localeCompare(b.name);
    });
    $('count').textContent = rows.length + ' of ' + records.length + ' reviews';
    const data = $('data'),
      scroll = data.scrollLeft;
    data.replaceChildren();
    const grid = el(data, 'table'),
      head = el(grid, 'thead'),
      first = el(head, 'tr'),
      second = progress || !keys.length ? null : el(head, 'tr');
    function heading(tr, text, key, group = false, scope = '') {
      const h = el(tr, 'th', group ? 'group' : '');
      h.scope = 'col';
      if (second && tr === first) h.rowSpan = 2;
      const active = sort === key,
        btn = el(h, 'button', 'head-sort', text + (active ? (ascending ? ' ↑' : ' ↓') : ''));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(active));
      btn.title = 'Sort by ' + scope + text;
      if (active) h.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      btn.onclick = () => {
        ascending = active ? !ascending : key === 'name';
        $('sort').value = key;
        render();
        data.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
      };
    }
    for (const [key, text] of [
      ['name', 'Review'],
      ['views', $('audience').value === 'engaged' ? 'Engaged' : 'Visitors'],
      ['clicks', 'Clickers'],
      ['ctr', 'CTR'],
    ])
      heading(first, text, key);
    if (progress) for (const [key, name] of progressFields) heading(first, name, key, true);
    else
      for (const k of keys) {
        const h = el(first, 'th', 'group', label(k));
        h.colSpan = positions.length;
        h.scope = 'colgroup';
        if (!exposure) heading(second, 'Top', k + ':summary', true, label(k) + ' ');
        heading(second, 'Below', k + ':after_review', false, label(k) + ' ');
      }
    const body = el(grid, 'tbody');
    if (!rows.length)
      el(el(body, 'tr'), 'td', 'muted', 'No matching reviews.').colSpan =
        4 + (progress ? progressFields.length : keys.length * positions.length);
    for (const r of rows) {
      const tr = el(body, 'tr'),
        book = el(tr, 'th'),
        link = el(book, 'a', '', r.name);
      book.scope = 'row';
      link.href = 'https://cosmiccoding.com.au' + r.path;
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = r.name + (r.author ? ' · ' + r.author : '');
      el(tr, 'td', '', fmt(r.views));
      el(tr, 'td', '', clickText(r));
      const overall = el(tr, 'td', r.clicks ? 'rate' : 'zero', ctrText(r));
      overall.title = clickText(r) + ' clickers / ' + fmt(r.views) + ' visitors across all platforms';
      if (progress) {
        for (const [k] of progressFields)
          el(tr, 'td', 'group', r[k] == null ? '—' : k === 'completion' ? pct(r.end, r.views) : fmt(r[k]));
        continue;
      }
      const base = exposure ? r.end : r.views;
      for (const k of keys)
        for (const pos of positions) {
          const n = buttonValue(r, k, pos),
            available = r.keys.includes(k);
          const display = !available ? '' : n == null ? '—' : counts ? fmt(n) : pct(n, base);
          const cell = el(
            tr,
            'td',
            (pos === 'summary' || exposure ? 'group ' : '') + (n == null ? 'absent' : n ? 'rate' : 'zero'),
            display
          );
          const info = !available
            ? 'No button'
            : n == null
              ? 'Unavailable'
              : fmt(n) +
                ' / ' +
                (base == null ? '—' : fmt(base)) +
                (exposure ? ' exposed' : $('audience').value === 'engaged' ? ' engaged readers' : ' visitors') +
                ' · ' +
                pct(n, base);
          cell.title = label(k) + ' · ' + (pos === 'summary' ? 'Summary' : 'Below review') + ' · ' + info;
          cell.setAttribute('aria-label', cell.title);
        }
    }
    data.scrollTop = 0;
    data.scrollLeft = scroll;
  }
  $('query').oninput = render;
  $('mode').onchange = $('platform').onchange = showMode;
  $('audience').onchange = showAudience;
  $('sort').onchange = () => {
    ascending = $('sort').value === 'name';
    render();
    const target = $('data').querySelector('th[aria-sort]');
    if (target) target.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  function bigQuery() {
    const stats = new Map();
    const empty = () => ({
      views: new Set(),
      input: new Set(),
      engaged: new Set(),
      half: new Set(),
      end: new Set(),
      clicks: new Set(),
      cells: new Map(),
    });
    stats.set('', empty());
    const relevant = {
      page_view: 'views',
      review_interaction: 'input',
      review_engaged: 'engaged',
      review_halfway: 'half',
      review_end_view: 'end',
    };
    for (const s of data)
      for (const e of s.ev) {
        if (!Object.hasOwn(relevant, e.event) && !['review_outbound_click', 'review_engaged_click'].includes(e.event))
          continue;
        const p = page(e);
        if (p.type !== 'Book review') continue;
        if (!stats.has(p.key)) stats.set(p.key, empty());
        if (Object.hasOwn(relevant, e.event)) {
          stats.get(p.key)[relevant[e.event]].add(s.browser);
          stats.get('')[relevant[e.event]].add(s.browser);
        }
      }
    function make(engaged) {
      const rows = new Map(),
        metric = engaged ? 'engaged' : 'views';
      for (const [path, o] of stats) {
        rows.set(path, {
          views: o[metric].size,
          input: o.input.size,
          engaged: o.engaged.size,
          half: o.half.size,
          end: o.end.size,
          cells: new Map(),
          who: new Set(),
        });
      }
      let excluded = 0;
      for (const s of data)
        for (const e of s.ev) {
          if (e.event !== (engaged ? 'review_engaged_click' : 'review_outbound_click')) continue;
          const key = page(e).key;
          if (!stats.get(key)?.[metric].has(s.browser)) {
            excluded++;
            continue;
          }
          const k = e.platform || 'unknown',
            pos = e.position === 'after_review' ? 'after_review' : 'summary';
          for (const r of [rows.get(key), rows.get('')]) {
            r.who.add(s.browser);
            if (!r.cells.has(k)) r.cells.set(k, { summary: new Set(), after_review: new Set() });
            r.cells.get(k)[pos].add(s.browser);
          }
        }
      for (const r of rows.values()) {
        r.clicks = r.who.size;
        for (const cell of r.cells.values()) for (const k of ['summary', 'after_review']) cell[k] = cell[k].size;
      }
      const result = buildAudience({ rows });
      result.source =
        'Distinct browsers with ' +
        (engaged ? 'a review_engaged event' : 'a review page view') +
        ' and a click on the same review in this period. ' +
        (excluded
          ? excluded + ' click event' + (excluded === 1 ? '' : 's') + ' without a matching visit excluded.'
          : '');
      return result;
    }
    report = { all: make(false), engaged: make(true) };
    $('period').textContent = 'BigQuery · ' + period + ' · All sessions in the selected period';
    showAudience();
  }
  bigQuery();
}
