/*
 * dmh-screen-browse.js — Data Mapping Hub · Browse every field and find what
 * is not mapped (FR-32; US-25)
 *
 * A source switch (the screens of each application, then Application DB, DWH
 * and Extraction) shows the screens or tables on the left with "n fields ·
 * m not mapped". The chosen screen or table lists every field or column with
 * its kind or "Used as", its status and the mappings that use it, or a Map it
 * button that opens the wizard with that field already filled. Status chips
 * filter the list; Technical fields are listed but not counted. Export to
 * Excel downloads the rows of the chosen chip (US-06).
 *
 * "All fields" and "all mapped fields" are different lists (1 Dec 2026): this
 * screen starts from the registers, so a field nobody mapped still shows.
 *
 * Address: #dmh:browse, #dmh:browse/<source id>, #dmh:browse/<source id>|<screen or table id>.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function master() { return state.files.master.doc; }
  function mappings() { return state.files.mappings.doc; }
  function config() { return state.files.config.doc; }

  var cache = { maps: null, master: null, config: null, index: null };
  function index() {
    if (cache.maps !== mappings() || cache.master !== master() || cache.config !== config()) {
      cache = { maps: mappings(), master: master(), config: config(), index: model.browseIndex(mappings(), master(), config()) };
    }
    return cache.index;
  }

  function st() {
    if (!state.browse) { state.browse = { chip: 'all' }; }
    return state.browse;
  }

  function parse(routeId, sources) {
    var parts = String(routeId || '').split('|');
    var source = sources.filter(function (x) { return x.id === parts[0]; })[0] || sources[0];
    return { source: source, item: parts[0] === source.id ? parts.slice(1).join('|') || null : null };
  }

  var GROUP_BADGE = {
    complete: ['Traced', 'dmh-badge-ok'], gap: ['Has gaps', 'dmh-badge-warn'], progress: ['In progress', ''],
    notMapped: ['Not mapped', 'dmh-badge-bad'], technical: ['Technical', 'dmh-badge-muted']
  };

  function countsText(c, noun) {
    return c.counted + ' ' + noun + (c.counted === 1 ? '' : 's') + (c.notMapped ? ' · <span class="dmh-warn-text">' + c.notMapped + ' not mapped</span>' : ' · all mapped');
  }

  function left(src, items, sel) {
    var noun = src.kind === 'screens' ? 'field' : 'column';
    if (!items.length) {
      return '<p class="dmh-empty" data-test="browse-empty">' + (src.kind === 'screens' ? 'No screens registered for this application yet.' : 'No tables registered in this layer yet.') + '</p>';
    }
    return '<ul class="dmh-list" data-test="browse-items">' + items.map(function (it) {
      return '<li><a href="' + ui.href('browse', src.id + '|' + it.id) + '" class="' + (it.id === sel ? 'dmh-sel' : '') + '" data-item="' + esc(it.id) + '">' +
        '<span class="dmh-strong">' + esc(it.name) + '</span>' +
        (src.kind === 'screens' ? '<span class="dmh-muted dmh-mono">' + esc(it.id) + '</span><span class="dmh-muted">' + esc(it.path.join(' › ')) + '</span>' : '') +
        '<span class="dmh-muted" data-test="item-counts">' + countsText(it.counts, noun) + '</span></a></li>';
    }).join('') + '</ul>';
  }

  function mappingCell(r) {
    if (r.group === 'technical' && !r.mappings.length) { return '<span class="dmh-muted">Not counted</span>'; }
    if (!r.mappings.length) {
      return '<button type="button" class="dmh-btn dmh-btn-sm dmh-primary" data-act="map-it" data-row="' + esc(r.id) + '" data-test="map-it" data-write>Map it</button>';
    }
    return r.mappings.map(function (m) {
      return '<a class="dmh-link" href="' + ui.href('mapping', m.id) + '" title="' + esc(model.statusChip(m.status)) + '">' + esc(m.field) +
        ' <span class="dmh-muted dmh-mono">' + esc(m.id) + '</span></a>';
    }).join('<br>');
  }

  function detail(src, item, rows, s) {
    var noun = src.kind === 'screens' ? 'field' : 'column';
    var c = model.browseCounts(rows);
    var chips = model.BROWSE_CHIPS.map(function (ch) {
      return '<button type="button" class="dmh-tab' + (s.chip === ch.id ? ' dmh-tab-on' : '') + '" data-chip="' + ch.id + '" data-test="chip-' + ch.id + '">' +
        esc(ch.label) + ' <span class="dmh-count" data-count="' + ch.id + '">' + c[ch.id] + '</span></button>';
    }).join('');
    var shown = rows.filter(function (r) { return s.chip === 'all' || r.group === s.chip; });
    var head = src.kind === 'screens' ? '<th>#</th><th>Field</th><th>Kind</th>' : '<th>Column</th><th>Data type</th><th>Used as</th>';
    var body = shown.map(function (r) {
      var b = GROUP_BADGE[r.group];
      // in progress: show the mapping's own status (Requested, Draft, In review), not one label for all
      if (r.group === 'progress') {
        b = r.mappings[0].status === 'Returned' ? ['Returned', 'dmh-badge-bad'] : [model.statusChip(r.mappings[0].status), ''];
      }
      if (r.mappings.length && r.mappings[0].status === 'Needs re-check') { b = ['Needs re-check', 'dmh-badge-warn']; }
      var first = src.kind === 'screens'
        ? '<td>' + esc(r.position == null ? '' : r.position) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.kind || '') + '</td>'
        : '<td class="dmh-mono">' + esc(r.name) + (r.key ? ' <span class="dmh-muted">key</span>' : '') + '</td><td class="dmh-mono">' + esc(r.type || '') + '</td><td>' + esc(r.usedAs || '') + '</td>';
      return '<tr data-row="' + esc(r.id) + '" data-group="' + r.group + '" data-test="browse-row">' + first +
        '<td><span class="dmh-badge ' + b[1] + '">' + esc(b[0]) + '</span></td><td>' + mappingCell(r) + '</td></tr>';
    }).join('');
    return '<div class="dmh-card" data-test="browse-detail"><div class="dmh-card-head"><div>' +
      '<div class="dmh-eyebrow">' + esc(src.label) + '</div>' +
      '<h2' + (src.kind === 'tables' ? ' class="dmh-mono"' : '') + '>' + esc(item.name) + (src.kind === 'screens' ? ' <span class="dmh-muted dmh-mono">' + esc(item.id) + '</span>' : '') + '</h2>' +
      (item.path.length ? '<p class="dmh-muted">' + esc(item.path.join(' › ')) + '</p>' : '') +
      '<p data-test="browse-summary"><b data-test="traced-pct">' + c.tracedPct + '%</b> of ' + noun + 's traced end to end · ' + countsText(c, noun) +
      (c.technical ? ' · ' + c.technical + ' technical, not counted' : '') + '</p></div>' +
      '<div class="dmh-head-actions"><button type="button" class="dmh-btn" data-act="export" data-test="export">Export to Excel</button>' +
      '<a class="dmh-btn" href="' + ui.href(src.kind === 'screens' ? 'screens' : 'tables', item.id) + '" data-test="open-register">Open in ' +
      (src.kind === 'screens' ? 'Screen registry' : 'Tables') + '</a></div></div>' +
      '<div class="dmh-tabs" data-test="browse-chips">' + chips + '</div>' +
      '<div class="dmh-scroll"><table class="dmh-table" data-test="browse-rows"><thead><tr>' + head + '<th>Status</th><th>Mapping</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="6" class="dmh-empty">' + (rows.length ? 'Nothing with this status.' : 'No ' + noun + 's registered here yet.') + '</td></tr>') +
      '</tbody></table></div></div>';
  }

  screens.browse = {
    render: function (main, route) {
      var s = st();
      var sources = model.browseSources(config());
      var r = parse(route.id, sources);
      var src = r.source;
      var idx = index();
      var items = model.browseItems(idx, master(), src);
      var item = r.item ? items.filter(function (x) { return x.id === r.item; })[0] : null;
      var rows = item ? model.browseRows(idx, master(), src, item.id) : null;

      var switcher = '<div class="dmh-tabs dmh-wrap" data-test="browse-sources">' + sources.map(function (x) {
        return '<a class="dmh-tab' + (x.id === src.id ? ' dmh-tab-on' : '') + '" href="' + ui.href('browse', x.id) + '" data-source="' + esc(x.id) + '">' + esc(x.label) + '</a>';
      }).join('') + '</div>';
      var total = model.browseCounts([].concat.apply([], items.map(function (it) { return model.browseRows(idx, master(), src, it.id); })));
      var right = item ? detail(src, item, rows, s)
        : '<div class="dmh-placeholder" data-test="browse-overview"><h2>' + esc(src.label) + '</h2>' +
          '<p><b>' + total.tracedPct + '%</b> of ' + total.counted + ' ' + (src.kind === 'screens' ? 'fields' : 'columns') + ' traced end to end · ' +
          '<span class="dmh-warn-text">' + total.notMapped + ' not mapped</span>.</p>' +
          '<p>Choose a ' + (src.kind === 'screens' ? 'screen' : 'table') + ' on the left to see every ' + (src.kind === 'screens' ? 'field' : 'column') +
          ', mapped or not. Fields nobody has mapped yet show a Map it button.</p></div>';

      main.innerHTML = '<div class="dmh-page-head"><h1>Browse fields</h1><p>Every field and column the registers know, with its status. Use it to find what is not mapped yet.</p></div>' +
        switcher + '<div class="dmh-split"><aside class="dmh-side">' + left(src, items, item && item.id) + '</aside><section class="dmh-detail">' + right + '</section></div>';

      main.onclick = function (e) {
        var ch = e.target.closest('[data-chip]');
        if (ch) { s.chip = ch.getAttribute('data-chip'); DMH.app.render(); return; }
        if (e.target.closest('[data-act=export]') && item) {
          // US-06 AC-2: the rows of the chosen chip only
          var shown = rows.filter(function (x) { return s.chip === 'all' || x.group === s.chip; });
          var fname = String(item.id).replace(/[^A-Za-z0-9._-]+/g, '_');
          ui.exportXlsx('dmh-browse-' + fname + '-' + ui.today() + '.xlsx', (src.kind === 'screens' ? 'Fields' : 'Columns'), model.browseExport(shown, src));
          return;
        }
        var b = e.target.closest('[data-act=map-it]');
        if (b && !b.disabled && item) {
          state.prefill = model.prefillMapping(master(), src, item.id, b.getAttribute('data-row'));
          ui.go('edit', 'new');
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
