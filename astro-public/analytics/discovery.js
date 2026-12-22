// Only a click followed by the matching review load can claim an internal source.
// Keep each tab's document separate when a reader opens several books at once.
export function discoverySummary(sessions, splitPlacement = false) {
  const sources = new Map(),
    questions = new Map(),
    books = new Map();
  const quiz = { starts: 0, answered: 0, completed: 0, clicked: 0, restarts: 0, backs: 0, steps: 0, answers: 0 };
  const question = (id) => {
    if (!questions.has(id)) questions.set(id, { id, shown: 0, answered: 0, stops: 0 });
    return questions.get(id);
  };
  const recommendation = (book) => {
    if (!books.has(book)) books.set(book, { book, shown: 0, clicked: 0 });
    return books.get(book);
  };
  let unmatched = 0;
  for (const s of sessions) {
    const pending = new Map(),
      documents = new Map(),
      attempts = new Map();
    let landing = true;
    function finish(run) {
      if (run?.current && !run.complete) question(run.current).stops++;
    }
    for (const e of s.ev) {
      const doc = e.doc ?? 0;
      const run = attempts.get(doc);
      switch (e.event) {
        case 'quiz_start':
        case 'quiz_restart':
          finish(run);
          quiz.starts++;
          if (e.event === 'quiz_restart') quiz.restarts++;
          attempts.set(doc, { current: e.question, answers: 0 });
          if (e.question) question(e.question).shown++;
          break;
        case 'quiz_back':
          quiz.backs++;
          if (run) {
            run.result = null;
            run.current = e.question;
            if (e.question) question(e.question).shown++;
          }
          break;
        case 'flowchart_step':
          quiz.answers++;
          if (run) {
            run.answers++;
            if (run.answers === 1) quiz.answered++;
            if (run.current === e.question && e.question) question(e.question).answered++;
            run.current = e.next_question;
            if (run.current) question(run.current).shown++;
          }
          break;
        case 'quiz_complete':
          if (run && run.answers && e.book) {
            if (!run.complete) {
              quiz.completed++;
              quiz.steps += run.answers;
            }
            run.complete = true;
            run.current = null;
            run.result = e.book;
            run.followed = false;
            recommendation(e.book).shown++;
          }
          break;
        case 'quiz_result_click':
          if (run?.result && run.result === e.book && !run.followed) {
            recommendation(e.book).clicked++;
            run.followed = true;
            if (!run.clicked) quiz.clicked++;
            run.clicked = true;
          }
          break;
        case 'review_discovery':
          if (e.book && e.discovery_source) pending.set(e.book, e);
          break;
        case 'page_view': {
          const first = landing;
          landing = false;
          const book = e.path.match(/^\/reviews\/([^/]+)\/?$/)?.[1];
          if (!book || ['flowchart', 'book-magnets'].includes(book)) break;
          const link = pending.get(book);
          pending.delete(book);
          const linked = link && e.ms >= link.ms && e.ms - link.ms <= 120000;
          const source = linked ? link.discovery_source : first ? 'Landing · ' + s.channel : 'Unattributed';
          const key = linked && splitPlacement && link.placement ? source + ' · ' + link.placement : source;
          if (!sources.has(key))
            sources.set(key, { key, visitors: new Set(), clickers: new Set(), views: 0, clicks: 0 });
          const row = sources.get(key);
          row.visitors.add(s.browser);
          row.views++;
          documents.set(doc + '|' + book, row);
          break;
        }
        case 'review_outbound_click': {
          const row = documents.get(doc + '|' + e.book);
          if (!row) {
            unmatched++;
            break;
          }
          row.clickers.add(s.browser);
          row.clicks++;
          break;
        }
      }
    }
    for (const run of attempts.values()) finish(run);
  }
  return {
    sources: [...sources.values()].sort((a, b) => b.visitors.size - a.visitors.size || b.clicks - a.clicks),
    quiz,
    unmatched,
    questions: [...questions.values()].sort((a, b) => b.stops - a.stops || b.shown - a.shown),
    books: [...books.values()].sort((a, b) => b.shown - a.shown || b.clicked - a.clicked),
  };
}

const reasons = {
  rapid_pages: 'Rapid page loads',
  rapid_answers: 'Rapid quiz answers',
  catalogue_scan: 'Review catalogue scan',
  inactive_volume: 'Many views without review or quiz activity',
  quiz_loops: 'Repeated quiz traversal',
  high_volume: 'High page count',
};
export const suspicious = (row) => row.score >= 3;

export function showDiscovery(sessions, { esc, fmt, pct, title, questions }) {
  const $ = (id) => document.getElementById(id);
  const rate = (n, d) => (d ? pct(n, d) : '—');
  const pretty = (s) =>
    String(s)
      .replaceAll('_', ' ')
      .replace(/^./, (c) => c.toUpperCase());
  function table(id, rows, empty) {
    $(id).innerHTML =
      rows
        .map(
          ([name, ...cells]) =>
            '<tr><th scope="row">' +
            esc(name) +
            '</th>' +
            cells.map((c) => '<td>' + esc(typeof c === 'number' ? fmt(c) : c) + '</td>').join('') +
            '</tr>'
        )
        .join('') || '<tr><td colspan="6" class="muted">' + esc(empty) + '</td></tr>';
  }
  function refresh() {
    const report = discoverySummary(sessions, $('byPlacement').checked);
    table(
      'sourceRows',
      report.sources.map((r) => [
        pretty(r.key),
        rate(r.clickers.size, r.visitors.size),
        r.visitors.size,
        r.clickers.size,
        r.views,
        r.clicks,
      ]),
      'No reviews viewed in this selection.'
    );
    $('unmatched').textContent = report.unmatched
      ? ' Excluded ' +
        fmt(report.unmatched) +
        (report.unmatched === 1 ? ' outbound click' : ' outbound clicks') +
        ' without a matching review load.'
      : '';
    const q = report.quiz;
    $('quizTotals').textContent =
      fmt(q.answers) +
      ' answers' +
      (q.starts || q.backs ? ' · ' + fmt(q.backs) + ' back actions · ' + fmt(q.restarts) + ' restarts' : '');
    $('quizFunnel').hidden = !q.starts;
    $('quizPending').hidden = !!q.starts;
    $('quizDetails').hidden = !q.starts;
    if (q.starts) {
      $('quizFunnel').innerHTML = [
        ['Attempts', q.starts],
        ['Answered', q.answered],
        ['Got a result', q.completed],
        ['Clicked review', q.clicked],
      ]
        .map(
          ([name, n]) =>
            '<div><small>' +
            name +
            '</small><b>' +
            fmt(n) +
            '</b> ' +
            rate(n, q.starts) +
            '<meter min="0" max="' +
            q.starts +
            '" value="' +
            n +
            '" aria-label="' +
            name +
            '"></meter></div>'
        )
        .join('');
      $('meanSteps').textContent = q.completed
        ? 'Average answers to the first result · ' + (q.steps / q.completed).toFixed(1) + '.'
        : '';
      table(
        'questionRows',
        report.questions.map((r) => [
          Object.hasOwn(questions, r.id) ? questions[r.id] : pretty(r.id),
          r.shown,
          r.answered,
          r.stops,
          rate(r.stops, r.shown),
        ]),
        'No questions shown.'
      );
      table(
        'recommendationRows',
        report.books.map((r) => [title(r.book), r.shown, r.clicked, rate(r.clicked, r.shown)]),
        'No recommendations yet.'
      );
    }
  }
  $('byPlacement').onchange = refresh;
  refresh();
  const views = sessions.reduce((v, s) => v + s.views, 0);
  const raw = sessions.reduce((v, s) => v + s.rawViews, 0);
  const flagged = sessions.filter(suspicious);
  $('qualitySummary').textContent =
    fmt(flagged.length) +
    ' flagged of ' +
    fmt(sessions.length) +
    ' sessions · ' +
    fmt(views) +
    ' page loads from ' +
    fmt(raw) +
    ' raw views';
  table(
    'qualityRows',
    flagged.map((s) => [
      '#' + s.id,
      s.score,
      s.views,
      s.clicks.length,
      s.reasons.map((r) => reasons[r] || pretty(r)).join(', '),
    ]),
    'No flagged sessions in this selection.'
  );
}
