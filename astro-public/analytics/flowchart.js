// The quiz starts with a single continue button before its first real decision.
const openingQuestion = 'd_will_you_die';
// Inspired by CMasher cosmic. Lift the low end for the dark dashboard and spread out the busiest range of shares.
const popularityStops = [
  [0, '#6c2cbd'],
  [0.05, '#6a4ae8'],
  [0.16, '#4979f2'],
  [0.35, '#29afe9'],
  [0.58, '#26e8d3'],
  [1, '#b5ffe6'],
];

function popularityColour(share) {
  const upper = Math.max(1, popularityStops.findIndex(([stop]) => stop >= share));
  const [from, low] = popularityStops[upper - 1];
  const [to, high] = popularityStops[upper];
  const mix = (100 * (share - from)) / (to - from);
  return `color-mix(in oklab, ${low}, ${high} ${mix.toFixed(2)}%)`;
}

export function mapVisits(sessions) {
  let visits = 0;
  let dragged = 0;
  let clicked = 0;
  for (const { ev } of sessions) {
    // Document numbers are local to a session. Tabs can interleave.
    const loads = new Set();
    const pans = new Set();
    const clicks = new Set();
    for (const event of ev) {
      const { doc } = event;
      if (doc == null || !/^\/reviews\/flowchart\/?$/.test(event.path)) continue;
      if (event.event === 'page_view' && event.map_tracking === 1) loads.add(doc);
      if (event.event === 'flowchart_map_pan' && loads.has(doc)) pans.add(doc);
      if (
        event.event === 'review_discovery' &&
        event.discovery_source === 'flowchart_node' &&
        event.placement === 'map' &&
        pans.has(doc)
      ) clicks.add(doc);
    }
    visits += loads.size;
    dragged += pans.size;
    clicked += clicks.size;
  }
  return { visits, dragged, clicked };
}

export function firstChoiceTree(sessions, rules) {
  const node = (id) => ({ id, total: 0, choices: new Map() });
  const root = node(openingQuestion);
  const catalogue = new Map();
  for (const [question, answer, book, target] of rules) {
    if (!catalogue.has(question)) catalogue.set(question, new Map());
    catalogue.get(question).set(answer, { book, target });
  }
  const counted = new Set();
  // The export orders sessions and their events chronologically for each browser.
  for (const { browser, ev } of sessions) {
    if (counted.has(browser)) continue;
    const first = ev.findIndex((e) => e.event === 'flowchart_step' && e.question === openingQuestion && e.answer);
    if (first < 0) continue;
    counted.add(browser);
    const { doc } = ev[first];
    let current = root;
    let depth = ev[first].step;
    current.total++;

    for (let i = first; i < ev.length; i++) {
      const event = ev[i];
      if (event.doc !== doc) continue;
      // Keep the original branch when someone backtracks, tries again or opens a different tab.
      if (['quiz_back', 'quiz_start', 'quiz_restart'].includes(event.event)) break;
      if (event.event !== 'flowchart_step' || !event.answer) continue;
      if (depth && event.step && event.step < depth) break;
      if (event.question !== current.id || (depth && event.step && event.step !== depth)) continue;

      const { answer } = event;
      const rule = catalogue.get(current.id)?.get(answer);
      // Current events identify the next question. The catalogue fills gaps in older events.
      const next = event.next_question || (rule && !rule.book ? rule.target : null);
      const book = next ? null : rule?.book;
      const key = JSON.stringify([answer, next || book || null]);
      if (!current.choices.has(key)) {
        current.choices.set(key, { answer, book, next: next ? node(next) : null, count: 0 });
      }
      const branch = current.choices.get(key);
      branch.count++;
      if (!branch.next) break;
      current = branch.next;
      current.total++;
      if (depth) depth++;
    }
  }
  return root;
}

const columnWidth = 246;
const labelWidth = 216;
const railWidth = 9;
const columnEnd = labelWidth + railWidth + 12;

function layoutChoices(root) {
  const nodes = [];
  const scale = 252 / root.total;
  const gap = 10;
  let columns = 1;

  function add(depth, count, detail, incoming) {
    const node = { depth, count, ...detail, incoming, x: depth * columnWidth, width: count * scale, children: [] };
    columns = Math.max(columns, depth + 1);
    nodes.push(node);
    return node;
  }

  function walk(question, node) {
    const choices = [...question.choices.values()].sort(
      (a, b) => b.count - a.count || a.answer.localeCompare(b.answer)
    );
    const missing = question.total - choices.reduce((total, choice) => total + choice.count, 0);
    if (missing) choices.push({ answer: 'No next answer recorded', count: missing, stopped: true });
    let offset = 0;
    for (const choice of choices) {
      const child = add(
        node.depth + 1,
        choice.count,
        { answer: choice.answer, question: choice.next?.id, book: choice.book, stopped: choice.stopped },
        { parent: node, offset }
      );
      node.children.push(child);
      if (choice.next) walk(choice.next, child);
      offset += child.width;
    }
  }

  // Pack whole subtrees together so later columns keep their lanes as earlier branches end.
  function pack(node, spreadOpening = false) {
    const padding = Math.max(0, (58 - node.width) / 2);
    const bounds = [{ top: -padding, bottom: node.width + padding }];
    for (const child of node.children) {
      const childBounds = pack(child);
      if (spreadOpening && child === node.children[0] && node.children.length > 1) {
        // Fan the first group above the opening split so the two main choices stay close together.
        child.mirrored = true;
        child.laneOffset = 0;
        for (const { top, bottom } of childBounds) {
          bounds.push({ top: child.width - bottom, bottom: child.width - top });
        }
        continue;
      }
      let offset = child.incoming.offset;
      for (let i = 0; i < childBounds.length && i + 1 < bounds.length; i++) {
        offset = Math.max(offset, bounds[i + 1].bottom + gap - childBounds[i].top);
      }
      child.laneOffset = offset;
      for (let i = 0; i < childBounds.length; i++) {
        const { top, bottom } = childBounds[i];
        bounds[i + 1] = { top: bounds[i + 1]?.top ?? offset + top, bottom: offset + bottom };
      }
    }
    return bounds;
  }

  const first = add(0, root.total, { question: root.id });
  walk(root, first);
  const bounds = pack(first, true);
  const top = Math.min(...bounds.map((column) => column.top));
  const height = Math.max(...bounds.map((column) => column.bottom)) - top;
  first.y = -top;
  for (const node of nodes.slice(1)) {
    const { parent } = node.incoming;
    if (parent.mirrored) {
      node.mirrored = true;
      node.y = parent.y + parent.width - node.laneOffset - node.width;
      node.incoming.offset = parent.width - node.incoming.offset - node.width;
    } else node.y = parent.y + node.laneOffset;
  }
  const opening = bounds.slice(0, 2);
  const openingTop = Math.min(...opening.map((column) => column.top));
  const openingBottom = Math.max(...opening.map((column) => column.bottom));
  return {
    nodes,
    total: root.total,
    columns,
    spacing: columnWidth,
    width: (columns - 1) * columnWidth + columnEnd,
    height,
    openingHeight: openingBottom - openingTop,
    openingCentre: (openingTop + openingBottom) / 2 - top,
  };
}

function ribbon(node) {
  const { parent, offset } = node.incoming;
  const x = parent.x + railWidth;
  const y = parent.y + offset;
  const endX = node.x;
  const endY = node.y;
  const mid = (x + endX) / 2;
  const width = node.width;
  return `M${x} ${y} C${mid} ${y} ${mid} ${endY} ${endX} ${endY}
    v${width} C${mid} ${endY + width} ${mid} ${y + width} ${x} ${y + width} Z`;
}

export function attachFlowchartChoices({ rules, questions, title, esc, fmt, pct }) {
  const $ = (id) => document.getElementById(id);
  const board = $('choiceBoard');
  const world = $('choiceWorld');
  const tip = $('choiceTip');
  const minus = $('choiceMinus');
  const plus = $('choicePlus');
  const colourToggle = $('choiceColour');
  $('choiceRamp').style.background = `linear-gradient(90deg in oklab, ${popularityStops
    .map(([share, color]) => `${color} ${Math.round(100 * share)}%`)
    .join(', ')})`;
  const questionLabel = (id) => (Object.hasOwn(questions, id) && questions[id]) || title(id.replace(/^d_/, ''));
  const browserCount = (count) => `${fmt(count)} ${count === 1 ? 'browser' : 'browsers'}`;
  let graph, detail;
  let zoom = 1;
  let x = 0;
  let y = 0;
  let w = 0;
  let h = 0;
  let framing = 'fit';
  let colourBy = 'split';

  function drawGraph() {
    detail = [];
    const paths = [];
    const labels = [];
    for (const node of graph.nodes) {
      const question = node.question && questionLabel(node.question);
      const recommendation = node.book && title(node.book);
      const heading = node.answer || question;
      const subhead = node.answer && (question || recommendation);
      const { parent } = node.incoming ?? {};
      const previousShare = parent ? pct(node.count, parent.count) : '';
      const overallShare = pct(node.count, graph.total);
      const count = browserCount(node.count);
      const colourTotal = colourBy === 'overall' ? graph.total : (parent?.count ?? graph.total);
      const color = node.stopped ? '#8e98b3' : popularityColour(node.count / colourTotal);
      const tooltip = [heading, subhead, count, `${overallShare} of opening group`];
      if (parent) tooltip.push(`${previousShare} of previous group`);
      const item = detail.push(tooltip.filter(Boolean).join('\n')) - 1;
      if (node.incoming) {
        paths.push(
          `<path class="choice-ribbon${node.stopped ? ' stopped' : ''}" d="${ribbon(node)}" fill="${color}" data-choice-item="${item}"/>`
        );
      }
      const labelY = node.y + node.width / 2 - 27;
      const labelX = node.x + railWidth + 11;
      labels.push(`<g style="--flow-color:${color}" data-choice-item="${item}">
        <rect class="choice-rail" x="${node.x}" y="${node.y}" height="${node.width}" width="${railWidth}" rx="2"/>
        <g class="${node.depth > 1 ? 'choice-deep-label' : ''}">
          <rect class="choice-label-hit" x="${labelX}" y="${labelY}" width="${labelWidth}" height="54"/>
          <foreignObject x="${labelX}" y="${labelY}" width="${labelWidth}" height="54">
            <div class="choice-label"><strong>${esc(heading)}</strong>${subhead ? `<span>${esc(subhead)}</span>` : ''}
              <b>${esc(previousShare ? `${fmt(node.count)} · ${previousShare}` : count)}</b>
            </div>
          </foreignObject>
        </g>
      </g>`);
    }
    world.innerHTML = paths.join('') + labels.join('');
  }

  const margin = () => Math.min(20, w / 4, h / 4);
  const verticalFit = () => Math.min(1.25, (h - 2 * margin()) / graph.height);
  const fitScale = () => Math.min(verticalFit(), (w - 2 * margin()) / graph.width);
  const maxZoom = 4;
  const hideTip = () => (tip.hidden = true);

  function spreadColumns() {
    // Use spare horizontal room for wider column gaps while preserving ribbon thickness and label proportions.
    const gaps = graph.columns - 1;
    const availableWidth = (w - 2 * margin()) / verticalFit();
    const spacing = Math.max(columnWidth, (availableWidth - columnEnd) / gaps);
    if (spacing === graph.spacing) return false;
    graph.spacing = spacing;
    graph.width = gaps * spacing + columnEnd;
    for (const node of graph.nodes) node.x = node.depth * spacing;
    return true;
  }

  function view() {
    // Leave part of the diagram in reach while panning.
    const inset = margin();
    x = Math.min(w - inset, Math.max(inset - graph.width * zoom, x));
    y = Math.min(h - inset, Math.max(inset - graph.height * zoom, y));
    world.setAttribute('transform', `translate(${x} ${y}) scale(${zoom})`);
    board.classList.toggle('choice-overview', zoom < 0.55);
    $('choiceScale').textContent = Math.round(zoom * 100) + '%';
    minus.disabled = zoom <= fitScale() + 0.001;
    plus.disabled = zoom >= maxZoom - 0.001;
  }

  function frame(mode) {
    framing = mode;
    hideTip();
    if (!w || !h || !graph) return;
    if (mode === 'fit') {
      zoom = fitScale();
      x = (w - graph.width * zoom) / 2;
    } else {
      const inset = margin();
      const openingWidth = Math.min(graph.width, (w < 540 ? 1 : 2.6) * graph.spacing + labelWidth);
      zoom = Math.max(
        fitScale(),
        Math.min(1.16, (w - 2 * inset) / openingWidth, (h - 2 * inset) / graph.openingHeight)
      );
      x = Math.max(inset, (w - graph.width * zoom) / 2);
    }
    const centre = mode === 'fit' ? graph.height / 2 : graph.openingCentre;
    y = h / 2 - centre * zoom;
    view();
  }

  new ResizeObserver(() => {
    const width = board.clientWidth;
    const height = board.clientHeight;
    if (!width || !height) {
      w = h = 0;
      framing = 'fit';
      return;
    }
    if (!graph || (w === width && h === height)) return;
    const centreX = w / 2 - x;
    const previousSpacing = graph.spacing;
    y += (height - h) / 2;
    w = width;
    h = height;
    if (spreadColumns()) drawGraph();
    if (framing || zoom < fitScale()) frame(framing ?? 'fit');
    else {
      x = w / 2 - (centreX * graph.spacing) / previousSpacing;
      view();
    }
  }).observe(board);

  function magnify(factor, from = { x: w / 2, y: h / 2 }, to = from) {
    framing = null;
    hideTip();
    const next = Math.min(maxZoom, Math.max(fitScale(), zoom * factor));
    x = to.x - ((from.x - x) * next) / zoom;
    y = to.y - ((from.y - y) * next) / zoom;
    zoom = next;
    view();
  }

  $('choiceStart').onclick = () => frame('start');
  $('choiceFit').onclick = () => frame('fit');
  colourToggle.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.value === colourBy) return;
    colourBy = button.value;
    for (const option of colourToggle.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', option === button);
    }
    $('choiceLegendLabel').textContent = colourBy === 'overall' ? 'Share of opening group' : 'Share at each split';
    if (graph) drawGraph();
  };
  minus.onclick = () => magnify(1 / 1.28);
  plus.onclick = () => magnify(1.28);
  const position = (event) => {
    const rect = board.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  board.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rate = event.deltaMode === 1 ? 0.055 : event.ctrlKey ? 0.012 : 0.0025;
      magnify(Math.exp(-event.deltaY * rate), position(event));
    },
    { passive: false }
  );

  board.onkeydown = (event) => {
    const pan = { ArrowLeft: [64, 0], ArrowRight: [-64, 0], ArrowUp: [0, 64], ArrowDown: [0, -64] }[event.key];
    if (pan) magnify(1, { x: 0, y: 0 }, { x: pan[0], y: pan[1] });
    else if (['+', '='].includes(event.key)) magnify(1.28);
    else if (['-', '_'].includes(event.key)) magnify(1 / 1.28);
    else if (event.key === 'Home') frame('fit');
    else if (event.key === 'Escape') hideTip();
    else return;
    event.preventDefault();
  };

  function showTip(item, point) {
    if (item === undefined) {
      hideTip();
      return;
    }
    tip.textContent = detail[item];
    tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(w - tip.offsetWidth - 8, point.x + 14)) + 'px';
    tip.style.top = Math.max(8, Math.min(h - tip.offsetHeight - 8, point.y + 14)) + 'px';
  }

  const pointers = new Map();
  let moved = false;
  const itemAt = (event) => event.target.closest('[data-choice-item]')?.dataset.choiceItem;

  function centre() {
    const [a, b] = pointers.values();
    return b
      ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
      : { ...a, span: 1 };
  }

  board.onpointerdown = (event) => {
    if (!graph || event.button !== 0 || pointers.size === 2) return;
    moved = pointers.size > 0;
    pointers.set(event.pointerId, { ...position(event), item: itemAt(event) });
    board.setPointerCapture(event.pointerId);
    board.classList.add('dragging');
    hideTip();
  };
  board.onpointermove = (event) => {
    const point = position(event);
    if (pointers.has(event.pointerId)) {
      const before = centre();
      const previous = pointers.get(event.pointerId);
      if (!moved && pointers.size === 1 && Math.hypot(point.x - previous.x, point.y - previous.y) < 4) return;
      moved = true;
      pointers.set(event.pointerId, { ...previous, ...point });
      const after = centre();
      magnify(after.span / before.span, before, after);
    } else if (!pointers.size && event.pointerType !== 'touch') showTip(itemAt(event), point);
  };
  board.onlostpointercapture = (event) => {
    pointers.delete(event.pointerId);
    if (!pointers.size) board.classList.remove('dragging');
  };
  board.onpointerup = (event) => {
    const pointer = pointers.get(event.pointerId);
    if (pointer && !moved) showTip(pointer.item, position(event));
  };
  board.onpointerleave = () => {
    if (!pointers.size) hideTip();
  };

  return (sessions) => {
    const { visits, dragged, clicked } = mapVisits(sessions);
    $('mapVisits').textContent = visits
      ? `Map drags on ${fmt(dragged)} of ${fmt(visits)} tracked visits (${pct(dragged, visits)})` +
        ` · ${fmt(clicked)} followed by a map review click` + (dragged ? ` (${pct(clicked, dragged)})` : '')
      : 'No visits with map tracking in this selection.';
    const root = firstChoiceTree(sessions, rules);
    $('choiceEmpty').hidden = !!root.total;
    $('choiceTools').hidden = $('choiceBody').hidden = !root.total;
    $('choiceCount').textContent = root.total ? browserCount(root.total) + ' answered the opening question' : '';
    if (!root.total) {
      graph = null;
      world.replaceChildren();
      return;
    }
    $('choiceSummary').textContent = [...root.choices.values()]
      .map(({ answer, count }) => `${answer}: ${browserCount(count)}, ${pct(count, root.total)}`)
      .join('. ');
    graph = layoutChoices(root);
    w = board.clientWidth;
    h = board.clientHeight;
    if (w && h) spreadColumns();
    drawGraph();
    frame('fit');
  };
}
