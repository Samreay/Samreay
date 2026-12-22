// GA4 dates are calendar days in the property time zone. UTC arithmetic avoids
// moving either boundary when the viewer's local clock changes for DST.
const iso = (day) => day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6);
const compact = (value) => value.replaceAll('-', '');
const formatter = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const display = (day) => formatter.format(new Date(iso(day)));
const valid = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

export function periodFor(files, params) {
  const first = files[0].from ?? compact(files[0].month) + '01';
  const last = files.at(-1).through;
  let preset = params.get('range');
  let start = params.get('from'),
    end = params.get('to');
  // Keep previous monthly bookmarks working.
  if (!preset && params.has('month')) {
    const month = params.get('month');
    const file = files.find((f) => f.month === month);
    if (month === 'all') preset = 'all';
    if (file) {
      preset = 'custom';
      start = iso(file.from ?? compact(file.month) + '01');
      end = iso(file.through);
    }
  }
  let from = first,
    to = last;
  if (
    preset === 'custom' &&
    valid(start) &&
    valid(end) &&
    start <= end &&
    compact(start) >= first &&
    compact(end) <= last
  ) {
    from = compact(start);
    to = compact(end);
  } else if (preset !== 'all') {
    preset = preset === '7d' ? '7d' : '30d';
    const date = new Date(iso(last));
    date.setUTCDate(date.getUTCDate() - (preset === '7d' ? 6 : 29));
    const lower = compact(date.toISOString().slice(0, 10));
    if (lower > first) from = lower;
  }
  return { preset, first, last, from, to };
}

export async function setupPeriod(files, readMonth, render) {
  const $ = (id) => document.getElementById(id);
  const trigger = $('range'),
    picker = $('periodPicker'),
    start = $('dateFrom'),
    end = $('dateTo');
  const presets = [...picker.querySelectorAll('[data-range]')];
  const cache = new Map();
  let current;
  async function apply(selection, initial = false) {
    const { preset, from, to } = selection;
    const chosen = files.filter((f) => f.through >= from && (f.from ?? compact(f.month) + '01') <= to);
    trigger.disabled = true;
    trigger.setAttribute('aria-busy', 'true');
    $('rangeError').hidden = true;
    try {
      const batches = await Promise.all(
        chosen.map(async (file) => {
          if (!cache.has(file.month)) cache.set(file.month, await readMonth(file));
          return cache.get(file.month);
        })
      );
      const rows = batches.flatMap((batch) => batch.filter((row) => row.day >= from && row.day <= to));
      const label = from === to ? display(from) : display(from) + ' – ' + display(to);
      render(rows, label);
      current = selection;
      $('stamp').textContent = label;
      $('rangeLabel').textContent = presets.find((b) => b.dataset.range === preset)?.textContent ?? 'Custom range';
      trigger.setAttribute('aria-label', $('rangeLabel').textContent + ', ' + label);
      if (!initial) {
        const url = new URL(location.href);
        for (const key of ['month', 'from', 'to']) url.searchParams.delete(key);
        url.searchParams.set('range', preset);
        if (preset === 'custom') {
          url.searchParams.set('from', iso(from));
          url.searchParams.set('to', iso(to));
        }
        history.replaceState(null, '', url);
      }
    } catch (error) {
      if (initial) throw error;
      console.error(error);
      $('rangeError').hidden = false;
    } finally {
      trigger.disabled = false;
      trigger.removeAttribute('aria-busy');
      if (!initial && document.activeElement === document.body) trigger.focus({ preventScroll: true });
    }
  }
  const initial = periodFor(files, new URLSearchParams(location.search));
  for (const field of [start, end]) {
    field.min = iso(initial.first);
    field.max = iso(initial.last);
    field.oninput = () => end.setCustomValidity('');
  }
  $('availability').textContent = 'Data through ' + display(initial.last);
  picker.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    const rect = trigger.getBoundingClientRect();
    picker.style.top = rect.bottom + 8 + 'px';
    picker.style.right = Math.max(10, document.documentElement.clientWidth - rect.right) + 'px';
    start.value = iso(current.from);
    end.value = iso(current.to);
    end.setCustomValidity('');
    for (const button of presets) button.setAttribute('aria-pressed', button.dataset.range === current.preset);
  });
  for (const button of presets)
    button.onclick = () => {
      picker.hidePopover();
      apply(periodFor(files, new URLSearchParams({ range: button.dataset.range })));
    };
  picker.onsubmit = (e) => {
    e.preventDefault();
    if (start.value > end.value) {
      end.setCustomValidity('Choose an end date on or after the start date.');
      end.reportValidity();
      return;
    }
    picker.hidePopover();
    apply({ ...current, preset: 'custom', from: compact(start.value), to: compact(end.value) });
  };
  await apply(initial, true);
}
