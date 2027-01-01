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

export function attachFlowchartChoices({ fmt, pct }) {
  const output = document.getElementById('mapVisits');
  return (sessions) => {
    const { visits, dragged, clicked } = mapVisits(sessions);
    output.textContent = visits
      ? `Map drags on ${fmt(dragged)} of ${fmt(visits)} tracked visits (${pct(dragged, visits)})` +
        ` · ${fmt(clicked)} followed by a map review click` + (dragged ? ` (${pct(clicked, dragged)})` : '')
      : 'No visits with map tracking in this selection.';
  };
}
