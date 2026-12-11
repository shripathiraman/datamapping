/*
 * dmh-screen-dashboard.js — Data Mapping Hub · Coverage dashboard (FR-33; US-26)
 *
 * Key figures for the current release: mappings recorded (and added this
 * month), portal fields traced against the portal field inventory, portal
 * fields not mapped at all, mappings with gaps, needing re-check, and in
 * draft or review (with what waits for the current user). Coverage by domain
 * is a stacked bar per domain; choosing a domain lists its open gaps with
 * what is missing. Portal screens show "n of m traced". Recent activity lists
 * the last 10 changes. Technical fields are not counted anywhere.
 *
 * Coverage is always worked out now, from the data: the hub keeps no copy of
 * past figures, so there is no release picker (11 Dec 2026).
 *
 * Address: #dmh:dashboard, #dmh:dashboard/<domain id>.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function mappings() { return state.files.mappings.doc; }
  function master() { return state.files.master.doc; }
  function config() { return state.files.config.doc; }

  var SEG = { complete: 'dmh-seg-ok', gap: 'dmh-seg-gap', recheck: 'dmh-seg-recheck', progress: 'dmh-seg-progress' };

  function kpi(test, label, value, sub, tone) {
    return '<div class="dmh-kpi' + (tone ? ' dmh-kpi-' + tone : '') + '" data-test="' + test + '"><span class="dmh-kpi-label">' + esc(label) + '</span>' +
      '<span class="dmh-kpi-value" data-test="' + test + '-value">' + esc(value) + '</span><span class="dmh-kpi-sub">' + sub + '</span></div>';
  }

  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  function domainRow(d, on) {
    var segs = model.DASH_GROUPS.filter(function (g) { return d[g.id]; }).map(function (g) {
      return '<span class="dmh-seg ' + SEG[g.id] + '" style="flex:' + d[g.id] + ' 1 0" data-seg="' + g.id + '"></span>';
    }).join('');
    var text = model.DASH_GROUPS.map(function (g) { return g.label + ' ' + d[g.id]; }).join(' · ');
    return '<li><button type="button" class="dmh-domain' + (on ? ' dmh-domain-on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') +
      '" data-domain="' + esc(d.id) + '" data-test="domain">' +
      '<span class="dmh-domain-head"><b>' + esc(d.name) + '</b><span class="dmh-muted" data-test="domain-pct">' + d.pct + '% complete · ' + plural(d.total, 'mapping') + '</span></span>' +
      '<span class="dmh-stack" role="img" aria-label="' + esc(d.name + ': ' + text) + '">' + (segs || '<span class="dmh-seg dmh-seg-empty" style="flex:1 1 0"></span>') + '</span>' +
      '<span class="dmh-muted dmh-small" data-test="domain-text">' + esc(text) + '</span></button></li>';
  }

  function gapsHtml(d) {
    if (!d) { return ''; }
    var list = d.gaps.length ? d.gaps.map(function (g) {
      return '<li class="dmh-gap-row" data-test="gap" data-map="' + esc(g.id) + '"><a class="dmh-strong" href="' + ui.href('mapping', g.id) + '">' + esc(g.field) + '</a> ' +
        '<span class="dmh-mono dmh-muted">' + esc(g.id) + '</span><span class="dmh-warn-text" data-test="gap-missing">Missing: ' + esc(g.missing.join(', ')) + '</span></li>';
    }).join('') : '<li class="dmh-empty" data-test="no-gaps">No open gaps in ' + esc(d.name) + '.</li>';
    return '<h3 data-test="gaps-head">Open gaps in ' + esc(d.name) + '</h3><ul class="dmh-list dmh-gap-list" data-test="gaps">' + list + '</ul>';
  }

  function screensHtml(list) {
    if (!list.length) { return '<p class="dmh-empty">No portal screens are registered yet.</p>'; }
    return list.map(function (s) {
      var w = s.counted ? Math.round(100 * s.traced / s.counted) : 0;
      return '<div class="dmh-meter-row" data-test="portal-screen" data-screen="' + esc(s.id) + '">' +
        '<span class="dmh-domain-head"><a href="' + ui.href('browse', s.source + '|' + s.id) + '">' + esc(s.name) + '</a>' +
        '<span class="dmh-muted" data-test="screen-traced">' + s.traced + ' of ' + s.counted + '</span></span>' +
        '<span class="dmh-meter" role="img" aria-label="' + esc(s.traced + ' of ' + s.counted + ' fields traced') + '"><span style="width:' + w + '%"></span></span></div>';
    }).join('');
  }

  function activityHtml(list) {
    if (!list.length) { return '<p class="dmh-empty">No changes yet.</p>'; }
    return '<ul class="dmh-activity" data-test="activity">' + list.map(function (e) {
      var what = e.text;
      return '<li data-test="activity-row"><b>' + esc(e.who || 'Someone') + '</b> ' +
        (e.link ? esc(what) + ' <a class="dmh-mono" href="' + ui.href('mapping', e.link) + '">' + esc(e.link) + '</a>' : esc(what)) +
        ' <span class="dmh-muted">· ' + esc(ui.when(e.at)) + '</span></li>';
    }).join('') + '</ul>';
  }

  screens.dashboard = {
    render: function (main, route) {
      var dash = model.dashboard(mappings(), master(), config(), new Date());
      var waiting = screens.review && screens.review.count ? screens.review.count() : 0;
      var sel = dash.domains.filter(function (d) { return d.id === (route.id || ''); })[0] ||
        dash.domains.filter(function (d) { return d.gaps.length; })[0] || dash.domains[0];
      var p = dash.portal;
      var portalApp = model.apps(config()).filter(function (a) { return a.role === 'portal'; })[0];

      main.innerHTML = '<div class="dmh-page-head"><h1>Coverage dashboard</h1><p>Coverage is measured against the field inventory, so portal fields nobody has mapped count against it. ' +
        'Technical fields are not counted. Current release: <b data-test="release">' + esc(dash.release || 'none yet') + '</b>.</p></div>' +
        '<section class="dmh-kpis" aria-label="Key figures">' +
          kpi('kpi-mappings', 'Mappings recorded', String(dash.mappings), esc('+' + dash.newThisMonth + ' this month')) +
          kpi('kpi-traced', 'Portal fields traced', p.pct + '%', '<span data-test="kpi-traced-text">' + esc(p.traced + ' of ' + p.counted + ' fields in the inventory') + '</span>', 'ok') +
          kpi('kpi-notmapped', 'Not mapped at all', String(p.notMapped), portalApp
            ? '<button type="button" class="dmh-link" data-act="unmapped" data-test="browse-unmapped">Browse unmapped fields</button>' : 'portal fields', 'warn') +
          kpi('kpi-gap', 'Has gaps', String(dash.counts.gap), '<button type="button" class="dmh-link" data-act="status" data-status="Has gaps" data-test="see-gaps">See the list</button>', 'gap') +
          kpi('kpi-recheck', 'Needs re-check', String(dash.counts.recheck), '<button type="button" class="dmh-link" data-act="status" data-status="Needs re-check">See the list</button>', 'bad') +
          kpi('kpi-progress', 'Draft or in review', String(dash.counts.progress), '<a href="' + ui.href('review') + '" data-test="waiting-you">' + esc(waiting + ' waiting for you') + '</a>', 'muted') +
        '</section>' +
        '<div class="dmh-dash-cols">' +
          '<section class="dmh-card dmh-dash-main" aria-labelledby="dmh-dh"><div class="dmh-card-head"><h2 id="dmh-dh">Coverage by domain</h2>' +
            '<span class="dmh-legend">' + model.DASH_GROUPS.map(function (g) { return '<span><i class="dmh-seg ' + SEG[g.id] + '"></i>' + esc(g.label) + '</span>'; }).join('') + '</span></div>' +
            (dash.domains.length ? '<ul class="dmh-domains" data-test="domains">' + dash.domains.map(function (d) { return domainRow(d, d === sel); }).join('') + '</ul>'
              : '<p class="dmh-empty">No domains yet. A hub admin adds them in Admin settings.</p>') +
            '<div class="dmh-dash-gaps">' + gapsHtml(sel) + '</div></section>' +
          '<div class="dmh-dash-side">' +
            '<section class="dmh-card" aria-labelledby="dmh-ph" data-test="portal-screens"><h2 id="dmh-ph">Portal screens: fields traced</h2>' + screensHtml(dash.screens) + '</section>' +
            '<section class="dmh-card" aria-labelledby="dmh-rh"><h2 id="dmh-rh">Recent activity</h2>' + activityHtml(dash.activity) + '</section>' +
          '</div>' +
        '</div>';

      main.onclick = function (e) {
        var b = e.target.closest('[data-domain],[data-act]');
        if (!b) { return; }
        if (b.hasAttribute('data-domain')) { ui.go('dashboard', b.getAttribute('data-domain') || null); return; }
        if (b.getAttribute('data-act') === 'unmapped') {
          // the first portal screen with unmapped fields, on the Not mapped chip
          var first = dash.screens.filter(function (x) { return x.notMapped; })[0];
          state.browse = { chip: 'notMapped' };
          ui.go('browse', first ? first.source + '|' + first.id : 'app:' + portalApp.id);
        }
        if (b.getAttribute('data-act') === 'status') {
          state.search = { q: '', domain: '', layer: 'all', status: b.getAttribute('data-status'), open: {} };
          ui.go('search');
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
