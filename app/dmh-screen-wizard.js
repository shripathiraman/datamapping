/*
 * dmh-screen-wizard.js — Data Mapping Hub · add / edit mapping wizard
 * (FR-19, FR-20; US-08 to US-12)
 *
 * Five steps: 1 Business field, 2 Application DB → DWH DB, 3 DWH DB →
 * Extraction, 4 Screens & navigation, 5 Review & submit. Everything is picked
 * from the registers (tables, columns, screens, fields, jobs), so a mapping
 * holds IDs, never typed names (FR-4).
 *
 * The working copy lives in state.wiz until it is saved: Save draft at any
 * step, Submit for review at step 5. Leaving with unsaved changes asks
 * first, in a dialog inside the page (FR-20).
 *
 * Address: #dmh:edit/new, #dmh:edit/<mapping id>.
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
  function ctx() { return { master: master(), mappings: mappings(), config: config() }; }
  function wiz() { return state.wiz; }

  /* ------------------------------------------------------------------ */
  /* Working copy                                                        */
  /* ------------------------------------------------------------------ */

  function start(route) {
    var rec = route.id === 'new' ? null : model.get(mappings(), 'mappings', route.id);
    var live = model.isLive(rec);
    var m = rec ? model.toWorking(model.proposed(rec), master(), config()) : model.newMapping();
    if (live && !rec.pending) {
      // A new change to an approved mapping starts from the live version, as a draft (decided 9 Dec 2026).
      m.workflow = 'draft';
      m.reviewers = [];
      ['reviewComment', 'submittedBy', 'submittedAt', 'approvedBy', 'approvedAt'].forEach(function (k) { delete m[k]; });
    }
    delete m.isChange;
    state.wiz = {
      routeId: route.id, id: rec ? rec.id : null, base: rec, m: m, isChange: live,
      step: 1, reached: rec ? 5 : 1, dirty: false, savedAt: null, marking: null
    };
    if (rec && m.workflow === 'returned') { state.wiz.step = 5; }
    if (state.openStep && state.openStep.id === route.id) { state.wiz.step = state.openStep.step; state.openStep = null; }
    // "Map it" on the Browse screen (FR-32): a new mapping with the field or column filled in
    if (route.id === 'new' && state.prefill) {
      state.wiz.m = state.prefill.m;
      state.wiz.step = state.wiz.reached = state.prefill.step;
      state.wiz.dirty = true;
      state.prefill = null;
    }
  }

  /** Set a value by its form name, e.g. "app.1.joinsTo.table". */
  function setPath(obj, path, value) {
    var keys = path.split('.');
    var o = obj;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      // Form names are ours, but never let one reach an object's prototype.
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') { return; }
      if (i === keys.length - 1) { o[k] = value; return; }
      if (!Object.prototype.hasOwnProperty.call(o, k) || o[k] === undefined || o[k] === null) { o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {}; }
      o = o[k];
    }
  }

  function changed() {
    wiz().dirty = true;
    var s = state.root.querySelector('[data-test=saved-at]');
    if (s) { s.textContent = 'Unsaved changes'; }
  }

  /* ------------------------------------------------------------------ */
  /* Pickers                                                             */
  /* ------------------------------------------------------------------ */

  function opt(value, label, sel, extra) {
    return '<option value="' + esc(value) + '"' + (String(value) === String(sel || '') ? ' selected' : '') + (extra || '') + '>' + esc(label) + '</option>';
  }

  /** Tables of a layer, active ones plus the one already chosen. */
  function tableSelect(name, layer, sel) {
    var list = model.list(master(), 'tables').filter(function (t) { return t.layer === layer && (!t.retired || t.id === sel); })
      .sort(function (a, b) { return model.tableName(a) < model.tableName(b) ? -1 : 1; });
    return '<select name="' + esc(name) + '" data-rerender>' + opt('', 'Choose table', sel) + list.map(function (t) {
      return opt(t.id, model.tableName(t) + (t.retired ? ' (retired)' : ''), sel);
    }).join('') + '</select>';
  }

  /** Columns of the chosen table with their data types (US-09 AC-1). */
  function columnSelect(name, tableId, sel) {
    var t = model.get(master(), 'tables', tableId);
    var cols = t ? (t.columns || []).filter(function (c) { return !c.retired || c.id === sel; }) : [];
    return '<select name="' + esc(name) + '"' + (t ? '' : ' disabled') + ' data-test="column-select">' +
      opt('', t ? 'Choose column' : 'Choose the table first', sel) + cols.map(function (c) {
        return opt(c.id, c.name + ' · ' + c.type + (c.retired ? ' (retired)' : ''), sel);
      }).join('') + '</select>';
  }

  function err(name) { return '<span class="dmh-err" data-err="' + esc(name) + '"></span>'; }

  function cell(control, name) { return '<div class="dmh-cell">' + control + err(name) + '</div>'; }

  /** A link to the Tables register in a new tab, so the wizard keeps its entries (US-09 AC-6). */
  function missingColumnLink(tableId) {
    var href = location.href.split('#')[0] + ui.href('tables', tableId || null);
    return '<p class="dmh-hint"><a class="dmh-link" href="' + esc(href) + '" target="_blank" rel="noopener" data-test="missing-column">Column missing from the list?</a> ' +
      'Add it in the Tables register (opens in a new tab), then <button type="button" class="dmh-link" data-act="refresh-lists" data-test="refresh-lists">refresh the lists</button>. Your entries here are kept.</p>';
  }

  /* ------------------------------------------------------------------ */
  /* Steps                                                               */
  /* ------------------------------------------------------------------ */

  function step1(m) {
    var domains = model.list(config(), 'domains').slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var dom = model.get(config(), 'domains', m.domain);
    var rel = model.settings(config()).currentRelease;
    return '<h2>1 · Business field</h2>' +
      ui.row('Business field name *', 'field', '<input name="field" value="' + esc(m.field) + '" autocomplete="off" data-live-dup>',
        'The name business users know, e.g. Unfunded commitment') +
      '<div class="dmh-note dmh-note-bad" data-test="dup" hidden></div>' +
      ui.row('Domain *', 'domain', '<select name="domain" data-rerender>' + opt('', 'Choose domain', m.domain) +
        domains.map(function (d) { return opt(d.id, d.name, m.domain); }).join('') + '</select>',
        domains.length ? '' : 'No domains yet: a hub admin adds them under Admin.') +
      ui.row('Description', 'description', '<textarea name="description" rows="3">' + esc(m.description) + '</textarea>') +
      ui.row('Business owner', 'owner', '<input name="owner" value="' + esc(m.owner) + '" placeholder="' + esc(dom ? dom.owner : '') + '" autocomplete="off">',
        dom ? 'Leave empty to use the domain owner, ' + dom.owner : '') +
      ui.row('Tags', 'tags', '<input name="tags" value="' + esc((m.tags || []).join(', ')) + '" autocomplete="off">', 'Separated by commas') +
      '<div class="dmh-cols">' +
      ui.row('Linked CR', 'cr', '<input name="cr" value="' + esc(m.cr) + '" placeholder="e.g. CR-2481" autocomplete="off" list="dmh-cr-list" data-test="cr">' +
        '<datalist id="dmh-cr-list">' + model.crs(config()).map(function (c) {
          var r = model.get(config(), 'releases', c.release);
          return '<option value="' + esc(c.key) + '">' + esc((c.title || '') + (r ? ' · ' + r.name : '')) + '</option>';
        }).join('') + '</datalist>',
        'When the mapping is created or changed for a CR. Pick one from Releases & CRs, or type it. Leave empty when documenting an existing field.') +
      ui.row('Target release', 'targetRelease', '<input name="targetRelease" value="' + esc(m.targetRelease) + '" placeholder="' + esc(rel || 'e.g. R25.2') + '" autocomplete="off" list="dmh-rel-list" data-test="target-release">' +
        '<datalist id="dmh-rel-list">' + model.releases(config()).filter(function (r) { return r.status !== 'Live'; }).map(function (r) {
          return '<option value="' + esc(r.name) + '">' + esc('go-live ' + r.goLive) + '</option>';
        }).join('') + '</datalist>') +
      '</div>' +
      '<label class="dmh-check" data-test="requested-only"><input type="checkbox" name="requestedOnly"' + (m.requestedOnly ? ' checked' : '') + ' data-rerender> ' +
      '<span><b>Requested only</b> — the field is needed but its sources are not known yet. Steps 2 and 3 become optional and it saves with status Requested.</span></label>';
  }

  function sourceRow(r, i) {
    var p = 'app.' + i + '.';
    return '<tr data-row-i="' + i + '" data-test="source-row">' +
      '<td>' + cell(tableSelect(p + 'table', 'APP_DB', r.table), p + 'table') + '</td>' +
      '<td>' + cell(columnSelect(p + 'column', r.table, r.column), p + 'column') + '</td>' +
      '<td>' + cell('<select name="' + p + 'usedAs">' + model.USED_AS.map(function (u) { return opt(u.id, u.label, r.usedAs); }).join('') + '</select>', p + 'usedAs') + '</td>' +
      '<td><button type="button" class="dmh-link dmh-link-bad" data-act="drop-row" data-list="app" data-i="' + i + '" title="Remove">Remove</button></td></tr>';
  }

  function joinRow(r, i) {
    var p = 'app.' + i + '.';
    var isJoin = r.usedAs === 'Join key';
    var other = isJoin
      ? '<span class="dmh-muted">joins to</span>' + cell(tableSelect(p + 'joinsTo.table', 'APP_DB', (r.joinsTo || {}).table), p + 'joinsTo') +
        cell(columnSelect(p + 'joinsTo.column', (r.joinsTo || {}).table, (r.joinsTo || {}).column), p + 'joinsTo.column')
      : '<span class="dmh-muted">where</span>' + cell('<input name="' + p + 'condition" value="' + esc(r.condition || '') + '" placeholder="<> \'CANCELLED\'" autocomplete="off">', p + 'condition');
    return '<div class="dmh-joinrow" data-row-i="' + i + '" data-test="' + (isJoin ? 'join-row' : 'filter-row') + '">' +
      '<span class="dmh-badge">' + (isJoin ? 'Join key' : 'Filter') + '</span>' +
      cell(tableSelect(p + 'table', 'APP_DB', r.table), p + 'table') + cell(columnSelect(p + 'column', r.table, r.column), p + 'column') + other +
      '<button type="button" class="dmh-link dmh-link-bad" data-act="drop-row" data-list="app" data-i="' + i + '">Remove</button></div>';
  }

  function step2(m) {
    var rows = '';
    var joins = '';
    (m.app || []).forEach(function (r, i) {
      if (r.usedAs === 'Join key' || r.usedAs === 'Filter') { joins += joinRow(r, i); } else { rows += sourceRow(r, i); }
    });
    var d = m.dwh[0] || {};
    var firstTable = ((m.app || []).filter(function (r) { return r.table; })[0] || {}).table;
    return '<h2>2 · Application DB → DWH DB</h2>' + (m.requestedOnly ? '<p class="dmh-note">Requested only: this step is optional.</p>' : '') +
      '<h3>Source columns</h3><table class="dmh-table dmh-formtable" data-test="sources"><thead><tr><th>Table</th><th>Column · data type</th><th>Used as</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="4" class="dmh-empty">No source column yet.</td></tr>') + '</tbody></table>' +
      '<button type="button" class="dmh-btn" data-act="add-source" data-test="add-source">+ Add another source column</button>' +
      missingColumnLink(firstTable) +
      '<h3>Join keys &amp; filters</h3><p class="dmh-hint">Columns the users never see but the value depends on. Impact analysis finds the mapping through them too.</p>' +
      '<div data-test="joins">' + (joins || '<p class="dmh-empty">None recorded.</p>') + '</div>' +
      '<div class="dmh-inline"><button type="button" class="dmh-btn" data-act="add-join" data-test="add-join">+ Add join key</button>' +
      '<button type="button" class="dmh-btn" data-act="add-filter" data-test="add-filter">+ Add filter</button></div>' +
      '<h3>DWH target</h3><div class="dmh-cols">' +
      ui.row('DWH table *', 'dwh.0.table', tableSelect('dwh.0.table', 'DWH', d.table)) +
      ui.row('DWH column *', 'dwh.0.column', columnSelect('dwh.0.column', d.table, d.column)) + '</div>' +
      ui.row('Transformation *', 'dwh.0.transform', '<select name="dwh.0.transform">' + model.TRANSFORMS.map(function (t) { return opt(t, t, d.transform); }).join('') + '</select>') +
      ui.row('Calculation rule', 'dwh.0.rule', '<textarea name="dwh.0.rule" rows="2" placeholder="e.g. AMOUNT - SUM(CALLED_AMT)">' + esc(d.rule || '') + '</textarea>',
        'Required when there is more than one source column.');
  }

  function jobSelect(name, tableId, sel) {
    var jobs = model.jobsFor(config(), tableId);
    if (!jobs.length) { return '<select name="' + esc(name) + '" disabled><option value="">No jobs registered yet</option></select>'; }
    var first = jobs.filter(function (j) { return tableId && (j.loads || []).indexOf(tableId) !== -1; });
    var rest = jobs.filter(function (j) { return first.indexOf(j) === -1; });
    function o(j) { return opt(j.id, j.name + ' · ' + model.scheduleText(j.schedule), sel); }
    return '<select name="' + esc(name) + '" data-test="job-select">' + opt('', 'Choose job', sel) +
      (first.length ? '<optgroup label="Loads this table">' + first.map(o).join('') + '</optgroup>' : '') +
      (rest.length ? '<optgroup label="' + (first.length ? 'Other jobs' : 'All jobs') + '">' + rest.map(o).join('') + '</optgroup>' : '') + '</select>';
  }

  function step3(m) {
    var rows = (m.ext || []).map(function (r, i) {
      var p = 'ext.' + i + '.';
      return '<tr data-row-i="' + i + '" data-test="ext-row"><td>' + cell(tableSelect(p + 'table', 'EXTRACT', r.table), p + 'table') + '</td>' +
        '<td>' + cell(columnSelect(p + 'column', r.table, r.column), p + 'column') + '</td>' +
        '<td>' + cell('<input name="' + p + 'rule" value="' + esc(r.rule || '') + '" autocomplete="off">', p + 'rule') + '</td>' +
        '<td>' + cell(jobSelect(p + 'job', r.table, r.job), p + 'job') + '</td>' +
        '<td><button type="button" class="dmh-link dmh-link-bad" data-act="drop-row" data-list="ext" data-i="' + i + '">Remove</button></td></tr>';
    }).join('');
    var dw = m.dwh[0] || {};
    var from = model.refName(master(), dw.table, dw.column);
    return '<h2>3 · DWH DB → Extraction</h2>' + (m.requestedOnly ? '<p class="dmh-note">Requested only: this step is optional.</p>' : '') +
      (from ? '<p class="dmh-muted">From DWH <span class="dmh-mono">' + esc(from) + '</span></p>' : '') +
      '<label class="dmh-check" data-test="not-extracted"><input type="checkbox" name="notExtracted"' + (m.notExtracted ? ' checked' : '') + ' data-rerender> ' +
      '<span>Not extracted yet - record as a gap</span></label>' +
      (m.notExtracted ? '<p class="dmh-note">Once approved, the mapping shows as Gap until an extraction target is added.</p>'
        : '<table class="dmh-table dmh-formtable" data-test="ext"><thead><tr><th>Extraction table</th><th>Column · data type</th><th>Rule</th><th>Job</th><th></th></tr></thead><tbody>' +
          (rows || '<tr><td colspan="5" class="dmh-empty">No extraction target yet.</td></tr>') + '</tbody></table>' +
          '<button type="button" class="dmh-btn" data-act="add-ext" data-test="add-ext">+ Add another extraction target</button>' +
          missingColumnLink(((m.ext || [])[0] || {}).table));
  }

  function screenRow(r, i) {
    var p = 'screens.' + i + '.';
    var list = model.list(master(), 'screens').filter(function (s) { return s.app === r.app; })
      .sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var scr = model.get(master(), 'screens', r.screen);
    var fields = scr ? model.fieldsOf(master(), scr.id) : [];
    var fld = r.field ? model.get(master(), 'screenFields', r.field) : null;
    var mark = scr && scr.screenshot && fld
      ? '<button type="button" class="dmh-link" data-act="mark" data-i="' + i + '" data-test="mark" data-write>' + (fld.pin ? 'Move marker' : 'Place marker') + '</button>' : '';
    return '<div class="dmh-screenrow" data-row-i="' + i + '" data-test="screen-row"><div class="dmh-cols">' +
      cell('<select name="' + p + 'app" data-rerender>' + model.apps(config()).map(function (a) { return opt(a.id, a.name, r.app); }).join('') + '</select>', p + 'app') +
      cell('<select name="' + p + 'screen" data-rerender data-test="screen-select">' + opt('', 'Choose screen', r.screen) + list.map(function (s) {
        return opt(s.id, s.name + ' · ' + s.id, r.screen);
      }).join('') + '</select>', p + 'screen') +
      cell('<select name="' + p + 'field" data-rerender data-test="field-select"' + (scr ? '' : ' disabled') + '>' +
        opt('', scr ? 'Choose field on screen' : 'Choose the screen first', r.field) + fields.map(function (f) {
          return opt(f.id, f.position + ' · ' + f.label + (f.kind === 'Technical' ? ' (technical)' : ''), r.field);
        }).join('') + '</select>', p + 'field') +
      '</div><div class="dmh-inline">' + mark +
      (scr ? '<span class="dmh-muted">Field not listed?</span><input name="newField" data-i="' + i + '" placeholder="New field label" autocomplete="off" data-test="new-field">' +
        '<select name="newKind" data-i="' + i + '">' + model.FIELD_KINDS.map(function (k) { return opt(k, k, 'Column'); }).join('') + '</select>' +
        '<button type="button" class="dmh-btn" data-act="add-field" data-i="' + i + '" data-test="add-field-btn" data-write>Add to screen</button>' : '') +
      '<button type="button" class="dmh-link dmh-link-bad" data-act="drop-row" data-list="screens" data-i="' + i + '">Remove</button></div>' +
      '<span class="dmh-err" data-err="newField.' + i + '"></span></div>';
  }

  function markerPanel(m) {
    var w = wiz();
    if (w.marking === null || !m.screens[w.marking]) { return ''; }
    var r = m.screens[w.marking];
    var scr = model.get(master(), 'screens', r.screen);
    var fld = model.get(master(), 'screenFields', r.field);
    if (!scr || !scr.screenshot || !fld) { return ''; }
    var pins = model.fieldsOf(master(), scr.id).filter(function (f) { return f.pin; }).map(function (f) {
      return '<span class="dmh-pin' + (f.id === fld.id ? ' dmh-pin-on' : '') + '" data-test="pin" data-pin="' + esc(f.id) + '" style="left:' +
        (f.pin.x * 100) + '%;top:' + (f.pin.y * 100) + '%">' + f.position + '</span>';
    }).join('');
    return '<div class="dmh-card" data-test="marker-panel"><p class="dmh-hint">Click the screenshot where field ' + fld.position + ' "' + esc(fld.label) +
      '" is. <button type="button" class="dmh-link" data-act="stop-mark">Done</button></p>' +
      '<div class="dmh-shot dmh-marking" data-test="shot"><img alt="Screenshot of ' + esc(scr.name) + '" data-shot="' + esc(scr.screenshot.file) +
      '" data-ver="' + esc(scr.screenshot.version) + '">' + pins + '</div></div>';
  }

  function step4(m) {
    return '<h2>4 · Screens &amp; navigation</h2><p class="dmh-hint">Each screen where users see this value, in any application, and the field on it.</p>' +
      '<div data-test="screen-rows">' + ((m.screens || []).map(screenRow).join('') || '<p class="dmh-empty">No screen yet.</p>') + '</div>' +
      '<button type="button" class="dmh-btn" data-act="add-screen" data-test="add-screen">+ Add a screen</button>' + markerPanel(m);
  }

  function reviewerChoice(m) {
    var submitter = (!wiz().isChange && wiz().base && wiz().base.createdBy) || state.user;
    var d = model.get(config(), 'domains', m.domain);
    var names = ((d && d.reviewers) || []).filter(function (n) { return n.toLowerCase() !== String(submitter).toLowerCase(); });
    var gov = model.settings(config()).governance;
    var cur = (m.reviewers || []).join('|');
    var govSel = gov.length && cur === gov.join('|');
    var html = '<select name="reviewer" data-test="reviewer">' + opt('', 'Choose reviewer', govSel ? '__gov__' : cur) +
      names.map(function (n) { return opt(n, n + (d && d.owner === n ? ' (domain owner)' : ''), cur); }).join('') +
      (gov.length ? opt('__gov__', 'Data governance team (' + gov.join(', ') + ')', govSel ? '__gov__' : '') : '') + '</select>';
    return html;
  }

  /** Default reviewer: the domain owner, else the first domain reviewer, else governance (US-04). */
  function defaultReviewers(m) {
    if ((m.reviewers || []).length) { return; }
    var submitter = (!wiz().isChange && wiz().base && wiz().base.createdBy) || state.user;
    var r = model.reviewersFor(config(), m.domain, submitter);
    var d = model.get(config(), 'domains', m.domain);
    if (r.via === 'domain') { m.reviewers = [d && r.reviewers.indexOf(d.owner) !== -1 ? d.owner : r.reviewers[0]]; }
    else { m.reviewers = r.reviewers.slice(); }
  }

  function summary(m) {
    var mm = master();
    function ref(r) { return '<span class="dmh-mono">' + esc(model.refName(mm, r.table, r.column) || '(not chosen)') + '</span>'; }
    var vals = model.valueSources(m).filter(function (r) { return r.table; });
    var dom = model.get(config(), 'domains', m.domain);
    var dw = m.dwh[0] || {};
    var ext = (m.ext || []).filter(function (r) { return r.table; });
    var scr = (m.screens || []).filter(function (s) { return s.field; });
    function job(id) { var j = model.get(config(), 'jobs', id); return j ? j.name : ''; }
    return '<div class="dmh-summary" data-test="summary">' +
      '<div data-layer-sum="field"><h3>Business field</h3><p><b>' + esc(m.field) + '</b> · ' + esc(dom ? dom.name : '') +
      (m.cr ? ' · ' + esc(m.cr) + (m.targetRelease ? ' → ' + esc(m.targetRelease) : '') : '') + (m.requestedOnly ? ' · <span class="dmh-badge">Requested only</span>' : '') + '</p>' +
      (m.description ? '<p class="dmh-muted">' + esc(m.description) + '</p>' : '') + '</div>' +
      '<div data-layer-sum="app"><h3>Application DB (' + vals.length + ')</h3><ul>' + vals.map(function (r) {
        return '<li>' + ref(r) + ' · ' + esc(r.usedAs === 'Calc input' ? 'Calculation input' : r.usedAs) + '</li>';
      }).join('') + model.joins(m).map(function (r) {
        return '<li>' + ref(r) + ' · Join key → ' + ref(r.joinsTo || {}) + '</li>';
      }).join('') + model.filters(m).map(function (r) {
        return '<li>' + ref(r) + ' · Filter ' + esc(r.condition || '') + '</li>';
      }).join('') + '</ul></div>' +
      '<div data-layer-sum="dwh"><h3>DWH DB (' + (dw.table ? 1 : 0) + ')</h3><ul>' + (dw.table ? '<li>' + ref(dw) + ' · ' + esc(dw.transform) +
        (dw.rule ? ' · <span class="dmh-mono">' + esc(dw.rule) + '</span>' : '') + '</li>' : '') + '</ul></div>' +
      '<div data-layer-sum="ext"><h3>Extraction (' + ext.length + ')</h3><ul>' + (m.notExtracted ? '<li>Not extracted yet (gap)</li>' : ext.map(function (r) {
        return '<li>' + ref(r) + ' · ' + esc(r.rule || '') + (r.job ? ' · ' + esc(job(r.job)) : '') + '</li>';
      }).join('')) + '</ul></div>' +
      '<div data-layer-sum="screens"><h3>Screens (' + scr.length + ')</h3><ul>' + scr.map(function (s) {
        var sc = model.get(mm, 'screens', s.screen);
        var f = model.get(mm, 'screenFields', s.field);
        return '<li>' + esc(sc ? sc.name + ' · ' + sc.id : s.screen) + ' › ' + esc(f ? f.label : s.field) + '</li>';
      }).join('') + '</ul></div></div>';
  }

  function step5(m) {
    var checks = model.reviewChecks(model.toRecord(m, master(), config()), ctx());
    var comment = m.workflow === 'returned' && m.reviewComment
      ? '<div class="dmh-note dmh-note-bad" data-test="review-comment"><b>Returned by ' + esc(m.reviewComment.by || 'the reviewer') +
        (m.reviewComment.at ? ', ' + esc(ui.when(m.reviewComment.at)) : '') + ':</b> ' + esc(m.reviewComment.text) + '</div>' : '';
    var icons = { ok: '✓', warn: '!', error: '✕' };
    return '<h2>5 · Review &amp; submit</h2>' + comment + summary(m) +
      '<h3>Checks</h3><ul class="dmh-checks" data-test="checks">' + checks.map(function (c) {
        return '<li class="dmh-check-' + c.level + '" data-check="' + esc(c.check) + '" data-level="' + c.level + '"><span>' + icons[c.level] + '</span> ' + esc(c.text) + '</li>';
      }).join('') + '</ul>' +
      (m.requestedOnly ? '<p class="dmh-note">Requested only: saving records the request with status Requested. Untick it in step 1 to submit the full mapping for review.</p>'
        : ui.row('Reviewer *', 'reviewers', reviewerChoice(m), 'The domain owner by default, or the data governance team.'));
  }

  /* ------------------------------------------------------------------ */
  /* Page                                                                */
  /* ------------------------------------------------------------------ */

  function readOnlyView(rec) {
    var st = model.status(rec, master(), config());
    var p = model.proposed(rec);
    var why = (p.isChange ? 'A change to this mapping is waiting for review' : 'It is waiting for review') +
      ((p.reviewers || []).length ? ' by ' + p.reviewers.join(', ') : '') + '. Withdraw it from My work to change it.';
    return '<div class="dmh-page-head"><h1>' + esc(rec.id) + ' · ' + esc(rec.field) + ' <span class="dmh-badge" data-test="status">' + esc(st) + '</span></h1></div>' +
      '<div class="dmh-card" data-test="read-only-mapping"><p class="dmh-note">' + esc(why) +
      ' <a class="dmh-link" href="' + ui.href('mapping', rec.id) + '" data-test="open-mapping">Open the mapping page</a></p>' + summary(model.toWorking(p, master(), config())) + '</div>';
  }

  function page(m) {
    var w = wiz();
    var steps = model.STEPS.map(function (label, i) {
      var n = i + 1;
      var cls = n === w.step ? ' dmh-step-on' : n < w.step || n <= w.reached ? ' dmh-step-done' : '';
      var optional = m.requestedOnly && (n === 2 || n === 3) ? ' <span class="dmh-muted">(optional)</span>' : '';
      return '<li><button type="button" class="dmh-step' + cls + '" data-goto="' + n + '"' + (n > w.reached ? ' disabled' : '') + '>' +
        '<span class="dmh-step-n">' + n + '</span> ' + esc(label) + optional + '</button></li>';
    }).join('');
    var body = [step1, step2, step3, step4, step5][w.step - 1](m);
    var title = w.isChange ? 'Change ' + w.id + (w.base && w.base.field ? ' · ' + w.base.field : '') : w.id ? 'Edit ' + w.id + (w.base && w.base.field ? ' · ' + w.base.field : '') : 'New mapping';
    var st = w.base ? model.status(w.base, master(), config()) : '';
    var saved = w.dirty ? 'Unsaved changes' : w.savedAt ? 'Draft saved at ' + w.savedAt : w.base ? 'Saved' : '';
    var last = w.step === 5;
    var primary = last
      ? (m.requestedOnly ? '<button type="button" class="dmh-btn dmh-primary" data-act="save-request" data-test="save-request" data-write>Save request</button>'
        : '<button type="button" class="dmh-btn dmh-primary" data-act="submit" data-test="submit" data-write>Submit for review</button>')
      : '<button type="button" class="dmh-btn dmh-primary" data-act="next" data-test="next">Next</button>';
    return '<div class="dmh-page-head"><h1>' + esc(title) + (st ? ' <span class="dmh-badge" data-test="status">' + esc(st) + '</span>' : '') + '</h1>' +
      '<p class="dmh-muted" data-test="saved-at">' + esc(saved) + '</p>' +
      (w.isChange ? '<p class="dmh-note" data-test="change-note">You are changing an approved mapping. Everyone keeps seeing the approved version until a reviewer approves this change.</p>' : '') + '</div>' +
      '<div class="dmh-split"><aside class="dmh-side"><ol class="dmh-steps" data-test="steps">' + steps + '</ol></aside>' +
      '<section class="dmh-detail"><form class="dmh-card dmh-form dmh-wizard" data-test="wizard" data-step="' + w.step + '" novalidate>' +
      '<p class="dmh-form-sum" data-test="form-summary" hidden></p>' + body +
      '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="cancel" data-test="cancel">Cancel</button>' +
      (w.step > 1 ? '<button type="button" class="dmh-btn" data-act="back" data-test="back">Back</button>' : '') +
      '<button type="button" class="dmh-btn" data-act="save-draft" data-test="save-draft" data-write>Save draft</button>' + primary + '</div></form></section></div>';
  }

  /* ------------------------------------------------------------------ */
  /* Reading the form                                                    */
  /* ------------------------------------------------------------------ */

  function readControl(el) {
    var m = wiz().m;
    var name = el.name;
    if (!name || name === 'newField' || name === 'newKind') { return false; }
    if (name === 'tags') { m.tags = ui.names(el.value); return true; }
    if (name === 'cr') {
      // A registered CR brings its release (US-22 AC-1).
      m.cr = el.value;
      var c = model.crOf(config(), el.value);
      var r = c ? model.get(config(), 'releases', c.release) : null;
      if (r) {
        m.cr = c.key;
        m.targetRelease = r.name;
        var tr = el.form && el.form.querySelector('[name=targetRelease]');
        if (tr) { tr.value = r.name; }
      }
      return true;
    }
    if (name === 'reviewer') {
      m.reviewers = el.value === '__gov__' ? model.settings(config()).governance.slice() : el.value ? [el.value] : [];
      return true;
    }
    var v = el.type === 'checkbox' ? el.checked : el.value;
    setPath(m, name, v);
    // Choosing another table or screen clears what hung off the old one.
    var parts = name.split('.');
    var last = parts[parts.length - 1];
    var row = parts.length > 2 ? m[parts[0]][Number(parts[1])] : null;
    if (row && last === 'table') {
      if (parts[2] === 'joinsTo') { row.joinsTo.column = ''; } else { row.column = ''; }
    }
    if (row && parts[0] === 'screens' && last === 'app') { row.screen = ''; row.field = ''; }
    if (row && parts[0] === 'screens' && last === 'screen') { row.field = ''; }
    if (row && parts[0] === 'screens') { wiz().marking = null; }
    if (name === 'domain') { m.reviewers = []; }
    return true;
  }

  function showDuplicate(form) {
    var box = form.querySelector('[data-test=dup]');
    if (!box) { return; }
    var dup = model.duplicateOf(mappings(), wiz().m.field, wiz().id);
    box.hidden = !dup;
    box.innerHTML = dup ? 'A mapping called ' + esc(dup.field) + ' already exists: <a class="dmh-link" href="' + ui.href('mapping', dup.id) +
      '" data-test="dup-link">' + esc(dup.id) + '</a>' : '';
  }

  /* ------------------------------------------------------------------ */
  /* Saving                                                              */
  /* ------------------------------------------------------------------ */

  function nowHHMM() {
    var d = new Date();
    function two(n) { return n < 10 ? '0' + n : '' + n; }
    return two(d.getHours()) + ':' + two(d.getMinutes());
  }

  /**
   * Save the working copy with this workflow. A new mapping takes the next free
   * MAP number; if someone else took that number in the meantime, it takes the
   * next one and tries again (no conflict dialog for a number clash).
   */
  function persist(workflow, okText, tries) {
    var w = wiz();
    var rec = model.toRecord(w.m, master(), config());
    var isNew = !w.id;
    rec.id = w.id || model.nextMappingId(mappings());
    rec.workflow = workflow;
    if (isNew) { rec.createdBy = state.user; rec.createdAt = new Date().toISOString(); }
    if (workflow === 'review') {
      rec.submittedBy = state.user;
      rec.submittedAt = new Date().toISOString();
    }
    if (model.isLive(w.base)) {
      // The live version stays as it is; the change waits beside it.
      rec.editedBy = state.user;
      rec.editedAt = new Date().toISOString();
      rec = model.withPending(w.base, rec);
    }
    var clash = false;
    function resolver(conflicts) {
      if (isNew && conflicts.some(function (c) { return !c.change.baseRev && c.theirs; })) {
        clash = true;
        var e = new Error('Mapping number taken');
        e.quiet = true;
        return Promise.reject(e);
      }
      return ui.resolveConflicts(conflicts);
    }
    w.saving = true;
    return ui.save('mappings', [ui.put('mappings', rec, w.base)], okText(rec), resolver).then(function (ok) {
      w.saving = false;
      if (!ok && clash && (tries || 0) < 5) {
        return DMH.store.load(model.FILES.mappings).then(function (r) {
          state.files.mappings = { doc: model.normalise(r.data), meta: r.meta };
          return persist(workflow, okText, (tries || 0) + 1);
        });
      }
      if (!ok) { return null; }
      var saved = model.get(mappings(), 'mappings', rec.id);
      w.id = rec.id;
      w.base = saved;
      w.m.workflow = workflow;
      w.dirty = false;
      w.savedAt = nowHHMM();
      if (w.routeId !== rec.id) {
        w.routeId = rec.id;
        history.replaceState(null, '', location.href.split('#')[0] + ui.href('edit', rec.id));
      }
      return saved;
    });
  }

  function draftWorkflow() {
    var m = wiz().m;
    if (m.requestedOnly) { return 'requested'; }
    return m.workflow === 'returned' ? 'returned' : 'draft';
  }

  function saveDraft() {
    return persist(draftWorkflow(), function (r) { return 'Draft saved at ' + nowHHMM() + ' · ' + r.id; }).then(function (saved) {
      if (saved) { DMH.app.render(); }
      return !!saved;
    });
  }

  /** Check steps from..to; on the first with errors, show it with its errors. */
  function validate(from, to) {
    var w = wiz();
    for (var s = from; s <= to; s++) {
      var e = model.checkStep(s, w.m, ctx());
      if (!model.isValid(e)) {
        if (w.step !== s) { w.step = s; DMH.app.render(); }
        ui.showErrors(state.root.querySelector('[data-test=wizard]'), e, 'continue');
        if (s === 1) { showDuplicate(state.root.querySelector('[data-test=wizard]')); }
        return false;
      }
    }
    return true;
  }

  function submit() {
    var w = wiz();
    if (!validate(1, 5)) { return; }
    var blocking = model.reviewChecks(model.toRecord(w.m, master(), config()), ctx()).filter(function (c) { return c.level === 'error'; });
    if (blocking.length) {
      ui.toast('Fix the checks marked ✕ before you submit', true);
      return;
    }
    var who = w.m.reviewers.join(', ');
    persist('review', function (r) { return r.id + ' submitted for review to ' + who; }).then(function (saved) {
      if (saved) { finish('#dmh:mywork'); }
    });
  }

  function saveRequest() {
    if (!validate(1, 4)) { return; }
    persist('requested', function (r) { return r.id + ' saved as Requested'; }).then(function (saved) {
      if (saved) { finish('#dmh:mywork'); }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Leaving (FR-20)                                                     */
  /* ------------------------------------------------------------------ */

  function finish(hash) {
    state.wiz = null;
    if (location.hash === hash) { DMH.app.render(); } else { location.hash = hash; }
  }

  function askLeave(target) {
    var w = wiz();
    var name = w.m.field ? '"' + w.m.field + '"' : 'this mapping';
    return ui.modal('Leave without saving?', '<p data-test="leave-msg">Your changes to ' + esc(name) + ' are not saved.</p>', [
      { label: 'Save draft & leave', act: 'save-leave', primary: true },
      { label: 'Discard changes', act: 'discard', danger: true },
      { label: 'Keep editing', act: 'keep' }
    ]).then(function (act) {
      if (act === 'discard') { finish(target); }
      if (act === 'save-leave') {
        persist(draftWorkflow(), function (r) { return 'Draft saved at ' + nowHHMM() + ' · ' + r.id; }).then(function (saved) {
          if (saved) { finish(target); }
        });
      }
    });
  }

  /** Called on every address change while the wizard is open: true = stay and ask. */
  function leaving(e) {
    var w = wiz();
    var to = ui.route();
    if (!w) { state.leaving = null; return false; }
    if (to.screen === 'edit' && to.id === w.routeId) { return false; }
    if (!w.dirty || w.saving) { state.wiz = null; return false; }
    var target = location.hash;
    history.replaceState(null, '', e.oldURL);
    askLeave(target);
    return true;
  }

  state.unsaved = function () { return !!(state.wiz && state.wiz.dirty); };

  /* ------------------------------------------------------------------ */
  /* Screen                                                              */
  /* ------------------------------------------------------------------ */

  function addRow(list, row) {
    var m = wiz().m;
    m[list] = m[list] || [];
    m[list].push(row);
    changed();
    DMH.app.render();
  }

  function addField(i) {
    var form = state.root.querySelector('[data-test=wizard]');
    var r = wiz().m.screens[i];
    var label = form.querySelector('[name=newField][data-i="' + i + '"]').value.trim();
    var kind = form.querySelector('[name=newKind][data-i="' + i + '"]').value;
    var f = { screen: r.screen, label: label, kind: kind, id: model.fieldId(master(), r.screen), position: model.nextPosition(master(), r.screen) };
    var e = model.checkField(master(), f);
    if (!model.isValid(e)) {
      var out = {};
      out['newField.' + i] = e.label || e.kind;
      ui.showErrors(form, out);
      return;
    }
    ui.save('master', [ui.put('screenFields', f)], 'Field "' + f.label + '" added to ' + r.screen).then(function (ok) {
      if (ok) { r.field = f.id; changed(); DMH.app.render(); }
    });
  }

  function placePin(e, img) {
    var w = wiz();
    var r = w.m.screens[w.marking];
    var f = r && model.get(master(), 'screenFields', r.field);
    if (!f) { return; }
    var box = img.getBoundingClientRect();
    var n = model.clone(f);
    n.pin = {
      x: Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * 1000) / 1000,
      y: Math.round(Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) * 1000) / 1000
    };
    ui.save('master', [ui.put('screenFields', n, f)], 'Marker placed for "' + f.label + '"');
  }

  function refreshLists() {
    DMH.store.load(model.FILES.master).then(function (r) {
      var before = state.files.master.meta ? state.files.master.meta.version : 0;
      state.files.master = { doc: model.normalise(r.data), meta: r.meta };
      if (state.wiz) { DMH.app.render(); }
      ui.toast((r.meta ? r.meta.version : 0) !== before ? 'Lists refreshed' : 'Lists are up to date');
    }, function (e) { ui.toast('Could not refresh: ' + e.message, true); });
  }

  screens.edit = {
    render: function (main, route) {
      if (!state.wiz || state.wiz.routeId !== route.id) {
        var rec = route.id === 'new' ? null : model.get(mappings(), 'mappings', route.id);
        if (route.id !== 'new' && !rec) {
          state.wiz = null;
          main.innerHTML = '<div class="dmh-placeholder" data-test="not-found"><h2>Mapping ' + esc(route.id) + ' not found</h2></div>';
          return;
        }
        if (rec && !model.canEdit(rec)) {
          state.wiz = null;
          main.innerHTML = readOnlyView(rec);
          return;
        }
        start(route);
      }
      state.leaving = leaving;
      var w = wiz();
      var m = w.m;
      if (w.step === 5) { defaultReviewers(m); }
      main.innerHTML = page(m);
      var form = main.querySelector('[data-test=wizard]');
      if (w.step === 1) { showDuplicate(form); }

      main.querySelectorAll('img[data-shot]').forEach(function (img) {
        DMH.store.imageUrl(img.getAttribute('data-shot'), Number(img.getAttribute('data-ver'))).then(function (u) { img.src = u; },
          function () { img.alt = 'Screenshot could not be loaded'; });
        img.onclick = function (e) { placePin(e, img); };
      });

      form.addEventListener('input', function (e) {
        if (e.target.matches('select, [type=checkbox]')) { return; }
        if (readControl(e.target)) { changed(); }
        if (e.target.hasAttribute('data-live-dup')) { showDuplicate(form); }
      });
      form.addEventListener('change', function (e) {
        if (!e.target.matches('select, [type=checkbox]')) { return; }
        if (readControl(e.target)) { changed(); }
        if (e.target.hasAttribute('data-rerender')) { DMH.app.render(); }
      });
      form.addEventListener('submit', function (e) { e.preventDefault(); });
      form.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
          e.preventDefault();
          if (e.target.name === 'newField') { addField(Number(e.target.getAttribute('data-i'))); }
        }
      });

      main.onclick = function (e) {
        var b = e.target.closest('[data-act], [data-goto]');
        if (!b || b.disabled) { return; }
        if (b.hasAttribute('data-goto')) {
          var n = Number(b.getAttribute('data-goto'));
          if (n > w.step && !validate(w.step, n - 1)) { return; }
          w.step = n;
          DMH.app.render();
          return;
        }
        var act = b.getAttribute('data-act');
        var i = Number(b.getAttribute('data-i'));
        if (act === 'next') {
          if (!validate(w.step, w.step)) { return; }
          w.step++;
          w.reached = Math.max(w.reached, w.step);
          DMH.app.render();
          state.root.scrollIntoView({ block: 'start' });
        }
        if (act === 'back') { w.step--; DMH.app.render(); }
        if (act === 'save-draft') {
          if (!String(m.field || '').trim()) {
            // A draft needs a name, so it can be found again in My work.
            if (w.step !== 1) { w.step = 1; DMH.app.render(); }
            ui.showErrors(state.root.querySelector('[data-test=wizard]'), { field: 'Enter the business field name before you save a draft' });
            return;
          }
          saveDraft();
        }
        if (act === 'submit') { submit(); }
        if (act === 'save-request') { saveRequest(); }
        if (act === 'cancel') {
          if (w.dirty) { askLeave('#dmh:mywork'); } else { finish('#dmh:mywork'); }
        }
        if (act === 'add-source') { addRow('app', { table: '', column: '', usedAs: 'Value shown' }); }
        if (act === 'add-join') { addRow('app', { table: '', column: '', usedAs: 'Join key', joinsTo: { table: '', column: '' } }); }
        if (act === 'add-filter') { addRow('app', { table: '', column: '', usedAs: 'Filter', condition: '' }); }
        if (act === 'add-ext') { addRow('ext', { table: '', column: '', rule: 'Direct copy', job: '' }); }
        if (act === 'add-screen') { addRow('screens', { app: model.defaultScreenApp(config()), screen: '', field: '' }); }
        if (act === 'drop-row') {
          m[b.getAttribute('data-list')].splice(i, 1);
          w.marking = null;
          changed();
          DMH.app.render();
        }
        if (act === 'add-field') { addField(i); }
        if (act === 'mark') { w.marking = i; DMH.app.render(); }
        if (act === 'stop-mark') { w.marking = null; DMH.app.render(); }
        if (act === 'refresh-lists') { refreshLists(); }
      };
    }
  };
}(window.DMH = window.DMH || {}));
