/*
 * dmh-screen-search.js — Data Mapping Hub · search (FR-6 to FR-9; US-05)
 *
 * One box that finds a mapping by business field, description, table,
 * column, screen, menu path or field label, in any layer, including columns
 * used only as join keys or filters. Filters: domain, "Search in" layer and
 * status chips with counts. Each result shows its lineage as chips coloured
 * by layer and expands to its screens and rules.
 *
 * The index is built in memory once per version of the data files, so typing
 * only filters it (FR-6: within 1 second for 2,000 mappings).
 *
 * Address: #dmh:search.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function files() { return state.files; }

  function opts() {
    if (!state.search) { state.search = { q: '', domain: '', layer: 'all', status: '', open: {} }; }
    return state.search;
  }

  /** The index, rebuilt only when one of the data files changed. */
  function index() {
    var f = files();
    var key = ['config', 'master', 'mappings'].map(function (k) { return f[k].meta ? f[k].meta.version : 0; }).join('/') +
      '/' + model.list(f.mappings.doc, 'mappings').length;
    if (!state.searchIndex || state.searchIndex.key !== key) {
      state.searchIndex = { key: key, entries: model.searchIndex(f.mappings.doc, f.master.doc, f.config.doc) };
    }
    return state.searchIndex.entries;
  }

  /** Rows drawn at once: drawing thousands of rows on every key would be slow (FR-6). */
  var PAGE = 100;

  var LAYER_CLASS = { sourceScreens: 'appscreen', app: 'appdb', dwh: 'dwh', ext: 'ext', portalScreens: 'portal' };

  function chipText(i) {
    if (i.kind === 'field') { return i.screenName + ' › ' + i.label; }
    return i.name + (i.usedAs === 'Join key' ? ' (join key)' : i.usedAs === 'Filter' ? ' (filter)' : '');
  }

  /** Lineage chips: up to two items per layer, then "+n" (FR-8). */
  function chips(lin) {
    return ['sourceScreens', 'app', 'dwh', 'ext', 'portalScreens'].filter(function (k) { return lin[k].length; }).map(function (k) {
      var list = lin[k];
      var shown = list.slice(0, 2).map(function (i) {
        return '<span class="dmh-lchip dmh-l-' + LAYER_CLASS[k] + '" data-layer-chip="' + k + '" title="' + esc(chipText(i)) + '">' + esc(chipText(i)) + '</span>';
      }).join('');
      return shown + (list.length > 2 ? '<span class="dmh-lchip dmh-l-' + LAYER_CLASS[k] + ' dmh-lchip-more" data-test="more">+' + (list.length - 2) + '</span>' : '');
    }).join('<span class="dmh-larrow">›</span>');
  }

  function statusBadge(e) {
    var chip = model.statusChip(e.status);
    var cls = chip === 'Complete' ? ' dmh-badge-ok' : chip === 'Has gaps' || chip === 'Needs re-check' ? ' dmh-badge-warn' : '';
    return '<span class="dmh-badge' + cls + '" data-test="status">' + esc(chip === 'Has gaps' ? 'Gap' : chip) + '</span>' +
      (e.status === 'Returned' ? ' <span class="dmh-badge dmh-badge-bad" data-test="returned-tag">Returned</span>' : '');
  }

  function expanded(e) {
    var lin = e.lineage;
    var scr = lin.sourceScreens.concat(lin.portalScreens);
    var rules = [];
    lin.app.forEach(function (i) {
      if (i.usedAs === 'Join key') { rules.push('Join ' + i.name + ' = ' + (i.joinsTo ? i.joinsTo.name : '?')); }
      if (i.usedAs === 'Filter') { rules.push('Filter ' + i.name + ' ' + i.condition); }
    });
    lin.dwh.forEach(function (i) { rules.push('DWH ' + i.name + ': ' + i.transform + (i.rule ? ' · ' + i.rule : '')); });
    lin.ext.forEach(function (i) { rules.push('Extraction ' + i.name + ': ' + (i.rule || 'Direct copy')); });
    return '<div class="dmh-expand" data-test="expanded"><div><h4>Screens</h4><ul>' + (scr.map(function (i) {
      return '<li>' + esc(i.appName) + ' · <b>' + esc(i.screenName) + '</b> › ' + esc(i.label) +
        ' <span class="dmh-muted">(' + esc((i.navPath || []).join(' › ')) + ')</span></li>';
    }).join('') || '<li class="dmh-muted">None recorded</li>') + '</ul></div>' +
      '<div><h4>Rules</h4><ul class="dmh-mono-list">' + (rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') ||
      '<li class="dmh-muted">None recorded</li>') + '</ul></div>' +
      '<a class="dmh-link" href="' + ui.href('mapping', e.m.id) + '" data-test="open-lineage">Open full lineage</a></div>';
  }

  function rowHtml(e) {
    var o = opts();
    var open = !!o.open[e.m.id];
    return '<li class="dmh-result' + (open ? ' dmh-open' : '') + '" data-map="' + esc(e.m.id) + '" data-test="result">' +
      '<div class="dmh-result-head"><button type="button" class="dmh-twisty" data-act="toggle" aria-expanded="' + open + '" title="Show screens and rules">' + (open ? '▾' : '▸') + '</button>' +
      '<a class="dmh-strong" href="' + ui.href('mapping', e.m.id) + '">' + esc(e.m.field) + '</a> ' + statusBadge(e) +
      '<span class="dmh-muted">' + esc(e.domainName) + '</span><span class="dmh-muted dmh-mono">' + esc(e.m.id) + '</span>' +
      '<span class="dmh-muted" data-test="verified">' + (e.m.verifiedRelease ? 'Verified ' + esc(e.m.verifiedRelease) : 'Not verified yet') + '</span></div>' +
      '<div class="dmh-chips" data-test="chips">' + chips(e.lineage) + '</div>' + (open ? expanded(e) : '') + '</li>';
  }

  function results(box) {
    var o = opts();
    var r = model.search(index(), o);
    var chipsHtml = '<button type="button" class="dmh-schip' + (!o.status ? ' dmh-schip-on' : '') + '" data-status="">All <span class="dmh-count">' + r.total + '</span></button>' +
      model.STATUS_CHIPS.map(function (c) {
        return '<button type="button" class="dmh-schip' + (o.status === c ? ' dmh-schip-on' : '') + '" data-status="' + esc(c) + '">' + esc(c) +
          ' <span class="dmh-count" data-count="' + esc(c) + '">' + (r.counts[c] || 0) + '</span></button>';
      }).join('');
    var shown = r.rows.slice(0, o.limit || PAGE);
    var list = r.rows.length
      ? '<div class="dmh-list-head"><p class="dmh-muted" data-test="result-count">' + r.rows.length + ' mapping' + (r.rows.length === 1 ? '' : 's') + '</p>' +
        '<button type="button" class="dmh-btn" data-act="export" data-test="export">Export to Excel</button></div><ul class="dmh-results" data-test="results">' +
        shown.map(rowHtml).join('') + '</ul>' +
        (r.rows.length > shown.length ? '<p class="dmh-muted" data-test="more-results">Showing the first ' + shown.length + '. Type more to narrow the list, or ' +
          '<button type="button" class="dmh-link" data-act="show-more">show ' + Math.min(PAGE, r.rows.length - shown.length) + ' more</button>.</p>' : '')
      : '<div class="dmh-placeholder" data-test="no-results"><h2>' + (o.q ? 'No mapping matches ' + esc(o.q) : 'No mapping matches these filters') + '</h2>' +
        '<p>Record it, or bring many in at once.</p><div class="dmh-inline">' +
        '<a class="dmh-btn dmh-primary" href="' + ui.href('edit', 'new') + '" data-test="add-one" data-write>Add one mapping</a>' +
        '<a class="dmh-btn" href="' + ui.href('import') + '" data-test="import" data-write>Import from Excel</a></div></div>';
    box.innerHTML = '<div class="dmh-schips" data-test="status-chips">' + chipsHtml + '</div>' + list;
    ui.applyReadOnly(box);
  }

  screens.search = {
    render: function (main) {
      var o = opts();
      var domains = model.list(files().config.doc, 'domains').slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      main.innerHTML = '<div class="dmh-page-head"><h1>Search</h1><p>Find a mapping by business field, table, column, screen, menu path or field label.</p></div>' +
        '<div class="dmh-card dmh-searchbar"><input type="search" name="q" value="' + esc(o.q) + '" placeholder="e.g. unfunded, CAPITAL_CALL.COMMITMENT_ID, DWA-COM-01" ' +
        'autocomplete="off" data-test="q" aria-label="Search">' +
        '<select name="domain" data-test="domain" aria-label="Domain"><option value="">All domains</option>' + domains.map(function (d) {
          return '<option value="' + esc(d.id) + '"' + (o.domain === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>';
        }).join('') + '</select>' +
        '<select name="layer" data-test="layer" aria-label="Search in">' + model.SEARCH_IN.map(function (l) {
          return '<option value="' + l.id + '"' + (o.layer === l.id ? ' selected' : '') + '>Search in: ' + esc(l.label) + '</option>';
        }).join('') + '</select></div>' +
        '<div data-test="search-results"></div>';
      var box = main.querySelector('[data-test=search-results]');
      results(box);
      var q = main.querySelector('[name=q]');
      var timer = null;
      q.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () { o.q = q.value; o.limit = PAGE; results(box); }, 60);
      });
      main.querySelector('[name=domain]').onchange = function (e) { o.domain = e.target.value; o.limit = PAGE; results(box); };
      main.querySelector('[name=layer]').onchange = function (e) { o.layer = e.target.value; o.limit = PAGE; results(box); };
      main.onclick = function (e) {
        var s = e.target.closest('[data-status]');
        if (s && s.classList.contains('dmh-schip')) { o.status = s.getAttribute('data-status'); o.limit = PAGE; results(box); return; }
        if (e.target.closest('[data-act=export]')) {
          // US-06 AC-1: every result of the current filters, not only the rows shown
          ui.exportXlsx('dmh-search-' + ui.today() + '.xlsx', 'Search results', model.searchExport(model.search(index(), opts()).rows));
          return;
        }
        if (e.target.closest('[data-act=show-more]')) { o.limit = (o.limit || PAGE) + PAGE; results(box); return; }
        var t = e.target.closest('[data-act=toggle]');
        if (t) {
          var id = t.closest('[data-map]').getAttribute('data-map');
          o.open[id] = !o.open[id];
          results(box);
        }
      };
      if (!o.q) { q.focus(); }
    }
  };
}(window.DMH = window.DMH || {}));
