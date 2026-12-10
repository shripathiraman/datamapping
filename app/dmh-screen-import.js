/*
 * dmh-screen-import.js — Data Mapping Hub · Bulk import (FR-28 to FR-31;
 * US-13, US-14)
 *
 * Four steps: 1 pick a template and download it, 2 upload a filled file
 * (.xlsx or .csv) with "Update existing mappings", 3 check every row and
 * fix what the hub can guess, 4 submit the importable rows as one batch for
 * review. Error rows are left out and can be downloaded as an error report.
 *
 * Address: #dmh:import.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var imp = model.imports;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function master() { return state.files.master.doc; }
  function config() { return state.files.config.doc; }
  function mappings() { return state.files.mappings.doc; }
  function ctx(s) { return { master: master(), config: config(), mappings: mappings(), update: !!s.update }; }

  function st() {
    if (!state.imp) { state.imp = { step: 1, kind: 'mappings', update: false, rows: null, file: '', filter: 'all', error: '' }; }
    return state.imp;
  }

  function download(name, data, mime) {
    var blob = mime ? new Blob([data], { type: mime }) : new Blob(['﻿' + data], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  var LEVEL = { valid: 'Valid', warn: 'Warning', error: 'Error' };

  function stepper(s) {
    return '<ol class="dmh-impsteps" data-test="import-steps">' + ['Pick a template', 'Upload the file', 'Check and fix', 'Submit'].map(function (l, i) {
      var n = i + 1;
      return '<li class="' + (n === s.step ? 'dmh-on' : n < s.step ? 'dmh-done' : '') + '"><span class="dmh-step-n">' + n + '</span> ' + esc(l) + '</li>';
    }).join('') + '</ol>';
  }

  function step1(s) {
    var cards = imp.KINDS.map(function (k) {
      return '<label class="dmh-impkind' + (s.kind === k.id ? ' dmh-on' : '') + '"><input type="radio" name="kind" value="' + k.id + '"' + (s.kind === k.id ? ' checked' : '') +
        ' data-test="kind-' + k.id + '"> <b>' + esc(k.label) + '</b><span class="dmh-muted">' + esc(k.help) + '</span></label>';
    }).join('');
    return '<div class="dmh-card"><h2>1 · Pick a template</h2><div class="dmh-impkinds">' + cards + '</div>' +
      '<p class="dmh-muted">The Excel template has the columns, one example row, and drop-down lists taken from the current registers (domains, layers, registered tables and screens, Used as, jobs). A CSV template is there for other tools.</p>' +
      '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="template" data-test="download-template">Download Excel template</button>' +
      '<button type="button" class="dmh-btn" data-act="template-csv" data-test="download-template-csv">CSV template</button>' +
      '<button type="button" class="dmh-btn dmh-primary" data-act="next" data-test="next">Next</button></div></div>';
  }

  function step2(s) {
    var k = imp.kind(s.kind);
    return '<div class="dmh-card"><h2>2 · Upload the ' + esc(k.label) + ' file</h2>' +
      '<p><input type="file" accept=".xlsx,.csv,text/csv,' + DMH.xlsx.MIME + '" data-test="file"></p>' +
      (s.kind === 'mappings' ? '<label class="dmh-check"><input type="checkbox" data-test="update"' + (s.update ? ' checked' : '') + '> Update existing mappings when the business field already exists</label>' : '') +
      (s.error ? '<p class="dmh-note dmh-note-bad" data-test="file-error">' + esc(s.error) + '</p>' : '') +
      '<p class="dmh-muted">Up to ' + imp.MAX_ROWS + ' rows. Nothing is saved until you submit, and nothing goes live until a reviewer approves the batch.</p>' +
      '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="back" data-test="back">Back</button></div></div>';
  }

  function step3(s) {
    var k = imp.kind(s.kind);
    var c = imp.counts(s.rows);
    var tabs = [['all', 'All', c.all], ['valid', 'Valid', c.valid], ['warn', 'Warning', c.warn], ['error', 'Error', c.error]].map(function (t) {
      return '<button type="button" class="dmh-tab' + (s.filter === t[0] ? ' dmh-tab-on' : '') + '" data-filter="' + t[0] + '" data-test="filter-' + t[0] + '">' +
        esc(t[1]) + ' <span class="dmh-count" data-count="' + t[0] + '">' + t[2] + '</span></button>';
    }).join('');
    var show = k.columns.slice(0, s.kind === 'mappings' ? 10 : k.columns.length).filter(function (col) {
      return s.kind !== 'mappings' || ['Description', 'Business owner', 'CR', 'Target release'].indexOf(col) === -1;
    });
    var rows = s.rows.filter(function (r) { return s.filter === 'all' || r.level === s.filter; }).slice(0, 500).map(function (r) {
      return '<tr data-line="' + r.line + '" data-level="' + r.level + '" data-test="import-row"><td>' + r.line + '</td>' +
        '<td><span class="dmh-badge ' + (r.level === 'valid' ? 'dmh-badge-ok' : r.level === 'warn' ? 'dmh-badge-warn' : 'dmh-badge-bad') + '">' + LEVEL[r.level] + '</span></td>' +
        '<td>' + esc(r.reason) + (r.fix ? ' <button type="button" class="dmh-btn dmh-btn-sm" data-act="fix" data-line="' + r.line + '" data-test="fix">' + esc(r.fix.label) + '</button>' : '') + '</td>' +
        show.map(function (col) { return '<td>' + esc(r[col]) + '</td>'; }).join('') + '</tr>';
    }).join('');
    return '<div class="dmh-card"><h2>3 · Check and fix · <span class="dmh-muted" data-test="import-file">' + esc(s.file) + (s.sheet ? ' · sheet ' + esc(s.sheet) : '') + '</span></h2>' +
      '<p data-test="import-summary">' + c.all + ' rows: ' + c.valid + ' valid, ' + c.warn + ' with a warning, ' + c.error + ' with an error. ' +
      (c.error ? 'Rows with an error are left out.' : '') + '</p>' +
      '<div class="dmh-tabs" data-test="filters">' + tabs + '</div>' +
      '<div class="dmh-scroll"><table class="dmh-table dmh-imptable" data-test="import-rows"><thead><tr><th>Line</th><th>Result</th><th>Reason</th>' +
      show.map(function (col) { return '<th>' + esc(col) + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows || '<tr><td colspan="9" class="dmh-muted">No rows here.</td></tr>') + '</tbody></table></div>' +
      '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="back" data-test="back">Back</button>' +
      (c.error ? '<button type="button" class="dmh-btn" data-act="errors" data-test="error-report">Download error report (' + c.error + ')</button>' : '') +
      '<button type="button" class="dmh-btn dmh-primary" data-act="submit" data-test="submit-import" data-write' + (c.importable ? '' : ' disabled') + '>Submit ' + c.importable + ' row' + (c.importable === 1 ? '' : 's') + ' for review</button></div></div>';
  }

  function readFile(file) {
    var s = st();
    s.file = file.name;
    s.error = '';
    s.sheet = '';
    // a later file (or another template kind) makes this read stale: its result is dropped
    s.readId = (s.readId || 0) + 1;
    var readId = s.readId, kind = s.kind;
    function current() { return state.imp === s && s.readId === readId && s.kind === kind; }
    function fail(msg) { if (!current()) { return; } s.error = msg; DMH.app.render(); }
    function use(cells) {
      if (!current()) { return; }
      var parsed = imp.rowsOf(s.kind, cells);
      if (parsed.error) { return fail(parsed.error); }
      if (!parsed.rows.length) { return fail('The file has no rows under the header'); }
      s.rows = parsed.rows;
      imp.check(s.kind, s.rows, ctx(s));
      s.filter = 'all';
      s.step = 3;
      DMH.app.render();
    }
    if (/\.(xls|xlsm|xlsb|ods)$/i.test(file.name)) {
      return fail('Only .xlsx and .csv files can be read. In Excel use Save as, Excel Workbook (.xlsx), and upload that file.');
    }
    var isXlsx = /\.xlsx$/i.test(file.name);
    var reader = new FileReader();
    reader.onload = function () {
      if (!isXlsx) { return use(imp.parseCsv(reader.result)); }
      DMH.xlsx.read(new Uint8Array(reader.result)).then(function (sheets) {
        var picked = imp.pickSheet(s.kind, sheets);
        if (picked.error) { return fail(picked.error); }
        if (!current()) { return; }
        s.sheet = picked.sheet;
        use(picked.cells);
      }, function (e) { fail(e.message || 'The file could not be read'); });
    };
    reader.onerror = function () { fail('The file could not be read'); };
    if (isXlsx) { reader.readAsArrayBuffer(file); } else { reader.readAsText(file); }
  }

  function submit() {
    var s = st();
    var k = imp.kind(s.kind);
    var c = ctx(s);
    imp.check(s.kind, s.rows, c);   // the registers may have changed since the check
    var docs = [mappings(), master()];
    var now = new Date().toISOString();
    var b = imp.batch(s.kind, s.rows, c, { id: imp.nextBatchId(docs), file: s.file, user: state.user, now: now });
    b.reviewers = imp.reviewersFor(s.kind, b.items || [], config(), state.user);
    var fileKey = k.target;
    ui.save(fileKey, [ui.put('imports', b, null)], b.id + ' submitted for review: ' + b.counts.importable + ' rows').then(function (ok) {
      if (!ok) { return; }
      state.imp = null;
      ui.go('review', b.id);
    });
  }

  screens['import'] = {
    render: function (main) {
      var s = st();
      var body = s.step === 1 ? step1(s) : s.step === 2 ? step2(s) : step3(s);
      main.innerHTML = '<div class="dmh-page-head"><h1>Bulk import</h1><p>Load existing mapping sheets and register lists from a file. Every row is checked before anything is sent for review.</p></div>' +
        stepper(s) + body;
      main.onchange = function (e) {
        if (e.target.name === 'kind') { s.kind = e.target.value; s.rows = null; DMH.app.render(); }
        if (e.target.getAttribute('data-test') === 'update') {
          s.update = e.target.checked;
          if (s.rows) { imp.check(s.kind, s.rows, ctx(s)); DMH.app.render(); }
        }
        if (e.target.getAttribute('data-test') === 'file' && e.target.files[0]) { readFile(e.target.files[0]); }
      };
      main.onclick = function (e) {
        var f = e.target.closest('[data-filter]');
        if (f) { s.filter = f.getAttribute('data-filter'); DMH.app.render(); return; }
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        var act = b.getAttribute('data-act');
        var k = imp.kind(s.kind);
        if (act === 'template') {
          download('dmh-template-' + k.file + '.xlsx', DMH.xlsx.template(imp.templateSpec(s.kind, master(), config())), DMH.xlsx.MIME);
          ui.toast('Excel template downloaded');
        }
        if (act === 'template-csv') {
          download('dmh-template-' + k.file + '.csv', imp.toCsv(imp.template(s.kind, master(), config())));
          ui.toast('CSV template downloaded');
        }
        if (act === 'next') { s.step = 2; DMH.app.render(); }
        if (act === 'back') { s.step = Math.max(1, s.step - 1); s.error = ''; DMH.app.render(); }
        if (act === 'fix') {
          var line = Number(b.getAttribute('data-line'));
          var row = s.rows.filter(function (r) { return r.line === line; })[0];
          if (row) { imp.applyFix(s.kind, row, ctx(s)); DMH.app.render(); }
        }
        if (act === 'errors') {
          download(k.file + '-errors.csv', imp.toCsv(imp.errorReport(s.kind, s.rows)));
          ui.toast('Error report downloaded');
        }
        if (act === 'submit') { submit(); }
      };
    }
  };
}(window.DMH = window.DMH || {}));
