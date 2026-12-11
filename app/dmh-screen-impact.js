/*
 * dmh-screen-impact.js — Data Mapping Hub · Impact analysis (FR-21 to FR-24;
 * US-17, US-18, US-19 AC-1/2, US-20)
 *
 * Start from one or more tables, columns, screens, fields or jobs (picked from
 * the registers or pasted as a list), choose the type of change, and see every
 * affected mapping in three views: BA (mappings, domains, owners to inform),
 * Developer (type at each layer, mismatches, jobs and objects to retest, CSV
 * checklist) and Operations (portal screens, when it shows, a draft message).
 * Only recorded mappings are checked, and the live version of each.
 *
 * An analysis can be saved with a name and a link to a CR, release or
 * incident (FR-25; US-21): it keeps its result as it was, and Re-run shows
 * the current one.
 *
 * Address: #dmh:impact, #dmh:impact/<mapping id> (start from that mapping's columns),
 * #dmh:analysis/<saved analysis id>.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function master() { return state.files.master.doc; }
  function config() { return state.files.config.doc; }
  function mappings() { return state.files.mappings.doc; }

  var VIEWS = [{ id: 'ba', label: 'BA view' }, { id: 'dev', label: 'Developer view' }, { id: 'ops', label: 'Operations view' }];

  function st() {
    if (!state.impact) { state.impact = { keys: [], change: 'type', newType: '', view: 'ba', unmatched: [], from: null }; }
    return state.impact;
  }

  function objects() { return model.impactObjects(master(), config()); }
  function byKey(all) { var o = {}; all.forEach(function (x) { o[x.key] = x; }); return o; }

  /** "See impact" from a mapping page: its recorded columns (FR-11). */
  function fromMapping(id) {
    var m = model.get(mappings(), 'mappings', id);
    var s = st();
    s.from = id;
    s.keys = [];
    if (!m) { return; }
    [].concat(m.app || [], m.dwh || [], m.ext || []).forEach(function (r) {
      if (r && r.table && r.column) {
        var k = 'column:' + r.table + '|' + r.column;
        if (s.keys.indexOf(k) === -1) { s.keys.push(k); }
      }
    });
  }

  function add(text) {
    var s = st();
    var all = objects();
    var t = String(text || '').trim();
    if (!t) { return true; }
    var hit = all.filter(function (o) { return o.label.toLowerCase() === t.toLowerCase(); });
    if (!hit.length) { hit = model.matchObjects(t, all); }
    hit.forEach(function (o) { if (s.keys.indexOf(o.key) === -1) { s.keys.push(o.key); } });
    return hit.length > 0;
  }

  function startLabel(list) {
    if (!list.length) { return ''; }
    return list.length === 1 ? list[0].label : list[0].label + ' and ' + (list.length - 1) + ' more';
  }

  function viaText(r) {
    var seen = {};
    return r.via.map(function (v) {
      var t = v.object + ' ' + v.how;
      if (seen[t]) { return ''; }
      seen[t] = true;
      return '<li data-test="via">' + esc(v.object) + ' <span class="dmh-tag">' + esc(v.how) + '</span></li>';
    }).join('');
  }

  function baView(res) {
    var rows = res.rows.map(function (r) {
      return '<tr data-map="' + esc(r.m.id) + '" data-test="impact-row"><td><a class="dmh-link" href="' + ui.href('mapping', r.m.id) + '">' + esc(r.m.field) + '</a>' +
        '<div class="dmh-muted dmh-mono">' + esc(r.m.id) + '</div></td><td>' + esc(r.domain) + '</td><td><span class="dmh-badge">' + esc(r.status) + '</span></td>' +
        '<td><ul class="dmh-plain">' + viaText(r) + '</ul></td><td data-test="layers">' + esc(r.layers.join(' → ')) + '</td></tr>';
    }).join('');
    var owners = res.owners.map(function (o) { return '<li data-test="owner">' + esc(o.owner) + ' <span class="dmh-muted">(' + esc(o.domain) + ')</span></li>'; }).join('');
    return '<table class="dmh-table" data-test="ba-view"><thead><tr><th>Mapping</th><th>Domain</th><th>Status</th><th>Reached through</th><th>Layers reached</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<h3>Domain owners to inform</h3><ul class="dmh-plain" data-test="owners">' + (owners || '<li class="dmh-muted">None</li>') + '</ul>';
  }

  function devView(res) {
    var top = '<p class="' + (res.mismatchCount ? 'dmh-note dmh-note-bad' : 'dmh-note') + '" data-test="mismatch-count">' +
      (res.mismatchCount ? res.mismatchCount + ' data type mismatch' + (res.mismatchCount > 1 ? 'es' : '') + ' on the affected paths' : 'No data type mismatches on the affected paths') + '</p>';
    var maps = res.rows.map(function (r) {
      var lines = r.dev.map(function (d) {
        return '<tr class="' + (d.mismatch ? 'dmh-mismatch' : '') + (d.changing ? ' dmh-changing' : '') + '" data-test="dev-row"' + (d.changing ? ' data-changing' : '') + (d.mismatch ? ' data-mismatch' : '') + '>' +
          '<td>' + esc({ APP_DB: 'Application DB', DWH: 'DWH DB', EXTRACT: 'Extraction' }[d.layer] || d.layer) + '</td>' +
          '<td class="dmh-mono">' + esc(d.name) + (d.changing ? ' <span class="dmh-tag">changing</span>' : '') + '</td>' +
          '<td class="dmh-mono">' + esc(d.type) + '</td><td>' + esc(d.usedAs) + '</td><td>' + (d.mismatch ? '⚠ ' + esc(d.mismatch) : '') + '</td></tr>';
      }).join('');
      return '<h3><a class="dmh-link" href="' + ui.href('mapping', r.m.id) + '">' + esc(r.m.field) + '</a> <span class="dmh-muted dmh-mono">' + esc(r.m.id) + '</span></h3>' +
        '<table class="dmh-table" data-map="' + esc(r.m.id) + '"><thead><tr><th>Layer</th><th>Column</th><th>Data type</th><th>Used as / rule</th><th></th></tr></thead><tbody>' + lines + '</tbody></table>';
    }).join('');
    var list = res.jobs.map(function (j) { return '<li data-test="retest-job">Re-run job <b>' + esc(j.name) + '</b>' + (j.when ? ' <span class="dmh-muted">(' + esc(j.when) + ')</span>' : '') + '</li>'; })
      .concat(res.retest.map(function (r) { return '<li data-test="retest-object">Check ' + esc(r.kind.toLowerCase()) + ' <span class="dmh-mono">' + esc(r.name) + '</span></li>'; })).join('');
    return top + maps + '<h3>Jobs and objects to change or retest</h3><ul class="dmh-plain" data-test="retest">' + (list || '<li class="dmh-muted">Nothing to retest</li>') + '</ul>' +
      '<button type="button" class="dmh-btn" data-act="export" data-test="export">Export as test checklist</button>';
  }

  function opsView(res, label) {
    if (!res.portal.length) {
      return '<p class="dmh-note" data-test="no-portal">No portal screen is affected: portal users are not affected.</p>';
    }
    var scr = res.portal.map(function (p) {
      return '<li data-test="portal-screen" data-screen="' + esc(p.screen) + '"><b>' + esc(p.screenName) + '</b> <span class="dmh-muted dmh-mono">' + esc(p.screen) + '</span> · ' +
        p.fields.length + ' affected value' + (p.fields.length > 1 ? 's' : '') + ': ' + esc(p.fields.join(', ')) + '</li>';
    }).join('');
    var when = res.jobs.map(function (j) { return '<li>' + esc(j.name) + (j.when ? ': runs ' + esc(j.when) : '') + '</li>'; }).join('');
    return '<h3>Affected portal screens</h3><ul class="dmh-plain" data-test="portal">' + scr + '</ul>' +
      (when ? '<h3>When a fix shows on the portal</h3><p class="dmh-muted">After the next run of:</p><ul class="dmh-plain" data-test="when">' + when + '</ul>' : '') +
      '<h3>Draft message to portal users</h3><textarea class="dmh-wide" rows="8" data-test="message" readonly>' + esc(model.portalMessage(res, label)) + '</textarea>' +
      '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="copy-message" data-test="copy-message">Copy message</button></div>';
  }

  function download(name, text) {
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  /* ---- Saved analyses (FR-25; US-21) ---- */

  function saveBar() {
    return '<div class="dmh-form-actions dmh-save-bar"><span class="dmh-muted">Keep this result on record, linked to a CR, a release or an incident.</span>' +
      '<button type="button" class="dmh-btn dmh-primary" data-act="save" data-write data-test="save-analysis">Save this analysis</button></div>';
  }

  function savedList() {
    var list = model.analyses(config()).slice(0, 10);
    if (!list.length) { return ''; }
    return '<div class="dmh-card" data-test="saved-analyses"><h2>Saved analyses</h2><table class="dmh-table"><thead><tr><th>Name</th><th>Linked to</th>' +
      '<th>Mappings affected</th><th>Saved</th></tr></thead><tbody>' + list.map(function (a) {
        return '<tr data-test="saved-row" data-analysis="' + esc(a.id) + '"><td><a class="dmh-link" href="' + ui.href('analysis', a.id) + '">' + esc(a.name) + '</a></td>' +
          '<td>' + esc(model.linkText(config(), a) || '—') + '</td><td>' + ((a.result && a.result.rows) || []).length + '</td>' +
          '<td>' + esc((a.savedBy || '') + ', ' + ui.when(a.savedAt)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function linkFields(kind, id, cr) {
    var crs = model.crs(config());
    var rels = model.releases(config());
    var radios = model.LINK_KINDS.map(function (k) {
      return '<label class="dmh-choice"><input type="radio" name="linkKind" value="' + k.id + '"' + (k.id === kind ? ' checked' : '') + ' data-link-kind> ' + esc(k.label) + '</label>';
    }).join('');
    return '<div class="dmh-row" data-row="linkKind"><span class="dmh-label">Link it to</span>' + radios + '</div>' +
      '<div data-link="cr"' + (kind === 'cr' ? '' : ' hidden') + '>' + ui.row('CR *', 'linkCr', '<select name="linkCr"><option value="">Choose CR</option>' + crs.map(function (c) {
        return '<option value="' + esc(c.key) + '"' + (c.key === (kind === 'cr' ? id : cr) ? ' selected' : '') + '>' + esc(c.key + (c.title ? ' · ' + c.title : '')) + '</option>';
      }).join('') + '</select>', crs.length ? '' : 'No CRs registered yet: add them on Releases & CRs.') + '</div>' +
      '<div data-link="release"' + (kind === 'release' ? '' : ' hidden') + '>' + ui.row('Release *', 'linkRelease', '<select name="linkRelease"><option value="">Choose release</option>' + rels.map(function (r) {
        return '<option value="' + esc(r.id) + '"' + (kind === 'release' && r.id === id ? ' selected' : '') + '>' + esc(r.name) + '</option>';
      }).join('') + '</select>') + '</div>' +
      '<div data-link="incident"' + (kind === 'incident' ? '' : ' hidden') + '>' + ui.row('Incident *', 'linkIncident', '<input name="linkIncident" value="' + esc(kind === 'incident' ? id : '') + '" placeholder="e.g. INC-20431" autocomplete="off">') + '</div>';
  }

  function saveAnalysis(chosen, label, res) {
    var s = st();
    var change = model.changeType(s.change);
    var kind = s.cr ? 'cr' : '';
    ui.modal('Save this analysis', '<form class="dmh-form" novalidate>' +
      ui.row('Name *', 'name', '<input name="name" value="' + esc(change.label + ': ' + label) + '" autocomplete="off">') +
      linkFields(kind, s.cr || '', s.cr) +
      '<p class="dmh-hint">The result is kept as it is now. Later changes to mappings do not change it; Re-run shows the current result.</p></form>', [
      { label: 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, dlg) {
      if (act !== 'ok') { return true; }
      var f = dlg.querySelector('form');
      var k = (f.querySelector('[name=linkKind]:checked') || {}).value || '';
      var a = {
        id: model.newId('IA', function (id) { return !!model.get(config(), 'analyses', id); }),
        name: f.name.value.trim(),
        link: k ? { kind: k, id: k === 'cr' ? f.linkCr.value : k === 'release' ? f.linkRelease.value : f.linkIncident.value.trim() } : null,
        objects: chosen.map(function (o) { return o.key; }),
        change: s.change, newType: s.change === 'type' ? s.newType : '',
        result: model.analysisSnapshot(res),
        savedBy: state.user, savedAt: new Date().toISOString()
      };
      if (!a.link) { delete a.link; }
      if (!ui.showErrors(f, model.checkAnalysis(config(), a))) { return false; }
      var where = model.linkText(config(), a);
      return ui.save('config', [ui.put('analyses', a)], 'Analysis saved' + (where ? ' · linked to ' + where : ''));
    });
    var d = state.root.querySelector('dialog.dmh-dialog');
    d.onchange = function (e) {
      if (!e.target.hasAttribute('data-link-kind')) { return; }
      d.querySelectorAll('[data-link]').forEach(function (el) { el.hidden = el.getAttribute('data-link') !== e.target.value; });
    };
  }

  screens.impact = {
    render: function (main, route) {
      var s = st();
      if (route.id && s.from !== route.id) { fromMapping(route.id); }
      var all = objects();
      var idx = byKey(all);
      s.keys = s.keys.filter(function (k) { return idx[k]; });
      var chosen = s.keys.map(function (k) { return idx[k]; });
      var label = startLabel(chosen);
      var res = chosen.length ? model.impact(mappings(), master(), config(), { objects: chosen, change: s.change, newType: s.newType }) : null;
      var change = model.changeType(s.change);
      var crs = model.crs(config());

      var chips = chosen.map(function (o) {
        return '<span class="dmh-chip" data-test="start-chip" data-key="' + esc(o.key) + '">' + esc(o.label) +
          ' <button type="button" class="dmh-chip-x" data-act="remove" data-key="' + esc(o.key) + '" aria-label="Remove ' + esc(o.label) + '">×</button></span>';
      }).join('');
      var opts = all.map(function (o) { return '<option value="' + esc(o.label) + '">' + esc(o.kind) + '</option>'; }).join('');
      var types = model.CHANGE_TYPES.map(function (c) { return '<option value="' + c.id + '"' + (c.id === s.change ? ' selected' : '') + '>' + esc(c.label) + '</option>'; }).join('');
      var unmatched = s.unmatched.length
        ? '<p class="dmh-note dmh-note-bad" data-test="unmatched">Not found in the registers, fix and paste again: ' + s.unmatched.map(function (u) { return '<code>' + esc(u) + '</code>'; }).join(', ') + '</p>' : '';

      var head = '<div class="dmh-page-head"><h1>Impact analysis</h1><p>What depends on a table, column, screen, field or job. Only recorded mappings are checked, in their approved version.</p></div>';
      var form = '<div class="dmh-card dmh-impact-form" data-test="impact-form">' +
        '<div class="dmh-impact-grid"><div><label class="dmh-label" for="dmh-imp-pick">Start from</label>' +
        '<div class="dmh-inline"><input id="dmh-imp-pick" list="dmh-imp-list" data-test="pick" placeholder="Table, column, screen, field or job" autocomplete="off">' +
        '<button type="button" class="dmh-btn" data-act="add" data-test="add">Add</button></div><datalist id="dmh-imp-list">' + opts + '</datalist>' +
        '<div class="dmh-chips" data-test="start">' + (chips || '<span class="dmh-muted">Nothing chosen yet</span>') + '</div>' +
        '<details' + (s.unmatched.length ? ' open' : '') + '><summary>Paste several (one TABLE.COLUMN, screen ID or job per line)</summary>' +
        '<textarea rows="4" class="dmh-wide" data-test="paste"></textarea><button type="button" class="dmh-btn" data-act="paste" data-test="paste-add">Add these</button></details>' + unmatched + '</div>' +
        '<div>' + (crs.length ? '<label class="dmh-label" for="dmh-imp-cr">Or start from a CR</label><select id="dmh-imp-cr" data-test="from-cr"><option value="">Choose CR</option>' +
          crs.map(function (c) { return '<option value="' + esc(c.key) + '"' + (c.key === s.cr ? ' selected' : '') + '>' + esc(c.key + (c.title ? ' · ' + c.title : '')) + '</option>'; }).join('') +
          '</select>' + (s.cr ? '<p class="dmh-muted" data-test="cr-loaded">Start list loaded from <a class="dmh-link" href="' + ui.href('cr', s.cr) + '">' + esc(s.cr) + '</a></p>' : '') : '') +
        '<label class="dmh-label" for="dmh-imp-type">Type of change</label><select id="dmh-imp-type" data-test="change">' + types + '</select>' +
        (s.change === 'type' ? '<label class="dmh-label" for="dmh-imp-new">New data type <span class="dmh-muted">(optional)</span></label>' +
          '<input id="dmh-imp-new" data-test="new-type" placeholder="e.g. DECIMAL(20,4)" value="' + esc(s.newType) + '">' +
          (s.newType && !model.parseType(s.newType) ? '<span class="dmh-err">Not a data type the hub knows</span>' : '') : '') +
        (chosen.length ? '<p><button type="button" class="dmh-link" data-act="clear" data-test="clear">Clear and start again</button></p>' : '') + '</div></div></div>';

      var body = '';
      if (res && res.nothing) {
        body = '<div class="dmh-card" data-test="results"><p class="dmh-note" data-test="nothing"><b>Nothing recorded depends on ' + esc(label) + '.</b> ' +
          'Only recorded mappings are checked: something not yet recorded in the hub may still use it.</p>' + saveBar() + '</div>';
      } else if (res) {
        var tabs = VIEWS.map(function (v) {
          return '<button type="button" class="dmh-tab' + (v.id === s.view ? ' dmh-tab-on' : '') + '" data-view="' + v.id + '" data-test="view-' + v.id + '">' + esc(v.label) + '</button>';
        }).join('');
        var view = s.view === 'dev' ? devView(res) : s.view === 'ops' ? opsView(res, label) : baView(res);
        body = '<div class="dmh-card" data-test="results"><div class="dmh-eyebrow" data-test="direction">' + esc(res.direction) + '</div>' +
          '<h2 data-test="headline">' + res.rows.length + ' mapping' + (res.rows.length > 1 ? 's' : '') + ' affected by ' + esc(change.verb) + ' ' + esc(label) + '</h2>' +
          '<p class="dmh-muted" data-test="effect">' + esc(change.effect.charAt(0).toUpperCase() + change.effect.slice(1)) + '.' +
          (res.portal.length ? ' ' + res.portal.length + ' portal screen' + (res.portal.length > 1 ? 's' : '') + ' affected.' : ' No portal screen affected.') + '</p>' +
          '<div class="dmh-tabs dmh-impact-views" data-test="views">' + tabs + '</div><div data-test="view" data-view="' + esc(s.view) + '">' + view + '</div>' + saveBar() + '</div>';
      } else {
        body = '<div class="dmh-placeholder" data-test="impact-empty"><p>Choose what is changing to see what depends on it.</p></div>';
      }
      main.innerHTML = head + form + body + savedList();

      var pick = main.querySelector('[data-test=pick]');
      function addPicked() {
        if (add(pick.value)) { pick.value = ''; DMH.app.render(); }
        else { ui.toast('Not found in the registers: ' + pick.value, true); }
      }
      pick.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addPicked(); } });
      pick.addEventListener('change', function () {
        if (all.some(function (o) { return o.label === pick.value; })) { addPicked(); }
      });
      var fc = main.querySelector('[data-test=from-cr]');
      if (fc) {
        fc.onchange = function () {
          // US-19 AC-3: the CR's objects (listed, and from its mappings) become the start list.
          var c = model.crOf(config(), fc.value);
          s.cr = c ? c.key : '';
          if (c) { s.keys = model.crObjectKeys(c, mappings(), config()); s.unmatched = []; s.from = null; }
          DMH.app.render();
        };
      }
      main.querySelector('[data-test=change]').onchange = function (e) { s.change = e.target.value; DMH.app.render(); };
      var nt = main.querySelector('[data-test=new-type]');
      if (nt) { nt.onchange = function () { s.newType = nt.value.trim(); DMH.app.render(); }; }
      main.onclick = function (e) {
        var v = e.target.closest('[data-view]');
        if (v && v.tagName === 'BUTTON') { s.view = v.getAttribute('data-view'); DMH.app.render(); return; }
        var b = e.target.closest('[data-act]');
        if (!b) { return; }
        var act = b.getAttribute('data-act');
        if (act === 'add') { addPicked(); }
        if (act === 'remove') { s.keys = s.keys.filter(function (k) { return k !== b.getAttribute('data-key'); }); DMH.app.render(); }
        if (act === 'clear') { s.keys = []; s.unmatched = []; s.newType = ''; s.cr = ''; DMH.app.render(); }
        if (act === 'paste') {
          s.unmatched = main.querySelector('[data-test=paste]').value.split(/\r?\n/).map(function (l) { return l.trim(); })
            .filter(function (l) { return l && !add(l); });
          DMH.app.render();
        }
        if (act === 'save') { saveAnalysis(chosen, label, res); }
        if (act === 'export') { download('impact-checklist.csv', model.checklistCsv(res)); ui.toast('Test checklist downloaded'); }
        if (act === 'copy-message') {
          var text = main.querySelector('[data-test=message]').value;
          state.copiedMessage = text;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { ui.toast('Message copied'); }, function () { ui.toast('Select the text and copy it', true); });
          } else { ui.toast('Select the text and copy it', true); }
        }
      };
    }
  };
  /* One saved analysis, as it was saved (US-21 AC-2). Address: #dmh:analysis/<id>. */
  screens.analysis = {
    nav: 'impact',
    render: function (main, route) {
      var a = model.get(config(), 'analyses', route.id);
      if (!a) {
        main.innerHTML = '<div class="dmh-placeholder" data-test="not-found"><h2>Saved analysis ' + esc(route.id || '') + ' not found</h2>' +
          '<p><a class="dmh-link" href="' + ui.href('impact') + '">Impact analysis</a></p></div>';
        return;
      }
      if (!state.analysisView || state.analysisView.id !== a.id) { state.analysisView = { id: a.id, view: 'ba' }; }
      var v = state.analysisView;
      var res = model.clone(a.result || { rows: [], owners: [], portal: [], jobs: [], retest: [], nothing: true });
      res.change = model.changeType(a.change);
      var labels = (a.objects || []).map(function (k) { return model.objectLabel(master(), config(), k); });
      var label = startLabel(labels.map(function (l) { return { label: l }; }));
      var l = a.link || {};
      var linkHtml = l.kind === 'cr' ? '<a class="dmh-link" href="' + ui.href('cr', l.id) + '" data-test="analysis-link">' + esc(l.id) + '</a>'
        : '<span data-test="analysis-link">' + esc(model.linkText(config(), a) || 'nothing') + '</span>';
      var mayDelete = state.canWrite !== false && (String(a.savedBy || '').toLowerCase() === String(state.user).toLowerCase() || state.isAdmin);
      var tabs = VIEWS.map(function (x) {
        return '<button type="button" class="dmh-tab' + (x.id === v.view ? ' dmh-tab-on' : '') + '" data-view="' + x.id + '" data-test="view-' + x.id + '">' + esc(x.label) + '</button>';
      }).join('');
      var view = res.nothing ? '<p class="dmh-note" data-test="nothing">Nothing recorded depended on ' + esc(label) + ' when it was saved.</p>'
        : v.view === 'dev' ? devView(res) : v.view === 'ops' ? opsView(res, label) : baView(res);
      main.innerHTML = '<div class="dmh-card dmh-maphead" data-test="analysis-head"><div>' +
        '<div class="dmh-eyebrow"><a class="dmh-link" href="' + ui.href('impact') + '">Impact analysis</a> · saved analysis</div>' +
        '<h1 data-test="analysis-name">' + esc(a.name) + '</h1>' +
        '<p class="dmh-muted">Linked to ' + linkHtml + ' · saved by ' + esc(a.savedBy || '') + ', ' + esc(ui.when(a.savedAt)) + '</p>' +
        '<p>' + esc(res.change.label) + (a.newType ? ' to ' + esc(a.newType) : '') + ' of ' + labels.map(function (x) { return '<span class="dmh-mono">' + esc(x) + '</span>'; }).join(', ') + '</p></div>' +
        '<div class="dmh-head-actions"><button type="button" class="dmh-btn dmh-primary" data-act="rerun" data-test="rerun">Re-run</button>' +
        (mayDelete ? '<button type="button" class="dmh-btn dmh-danger" data-act="delete" data-write data-test="delete-analysis">Delete</button>' : '') + '</div></div>' +
        '<div class="dmh-note" data-test="frozen-note">This is the result as it was saved. Mappings changed since then are not in it: Re-run shows the current result.</div>' +
        '<div class="dmh-card" data-test="results">' + (res.direction ? '<div class="dmh-eyebrow" data-test="direction">' + esc(res.direction) + '</div>' : '') +
        '<h2 data-test="headline">' + res.rows.length + ' mapping' + (res.rows.length === 1 ? '' : 's') + ' affected</h2>' +
        (res.nothing ? '' : '<div class="dmh-tabs dmh-impact-views" data-test="views">' + tabs + '</div>') +
        '<div data-test="view" data-view="' + esc(v.view) + '">' + view + '</div></div>';
      main.onclick = function (e) {
        var t = e.target.closest('[data-view]');
        if (t && t.tagName === 'BUTTON') { v.view = t.getAttribute('data-view'); DMH.app.render(); return; }
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        var act = b.getAttribute('data-act');
        if (act === 'rerun') {
          state.impact = { keys: (a.objects || []).slice(), change: a.change, newType: a.newType || '', view: v.view, unmatched: [], from: null,
            cr: l.kind === 'cr' ? l.id : '' };
          ui.go('impact');
        }
        if (act === 'export') { download('impact-checklist.csv', model.checklistCsv(res)); ui.toast('Test checklist downloaded'); }
        if (act === 'copy-message') {
          var text = main.querySelector('[data-test=message]').value;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { ui.toast('Message copied'); }, function () { ui.toast('Select the text and copy it', true); });
          } else { ui.toast('Select the text and copy it', true); }
        }
        if (act === 'delete') {
          ui.confirm('Delete this saved analysis?', '<p>' + esc(a.name) + ' is removed' + (l.kind ? ' from ' + esc(model.linkText(config(), a)) : '') + '. This cannot be undone.</p>', 'Delete', 'Cancel', true)
            .then(function (ok) { return ok && ui.save('config', [ui.del('analyses', a)], 'Saved analysis deleted'); })
            .then(function (done) { if (done) { ui.go('impact'); } });
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
