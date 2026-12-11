/*
 * dmh-import-model.js — Data Mapping Hub · bulk import rules (FR-28 to FR-31;
 * US-13, US-14). No DOM or network code, so it is tested alone.
 *
 * Three templates: Mappings (one row per column or screen field a mapping
 * uses, grouped by business field), Tables & columns, Screens & fields. A
 * file is read as CSV, each row checked (Valid, Warning with a one-click fix,
 * Error), and the importable rows become one batch that waits in the review
 * queue. A batch is kept in the file it changes (mapping batches in
 * dmh-mappings.json, register batches in dmh-master.json), so approving it is
 * one save of one file: nothing is half applied.
 */
(function (root) {
  'use strict';

  var DMH = root.DMH = root.DMH || {};
  var model = DMH.model || (typeof require !== 'undefined' ? require('./dmh-model.js') : null);
  var imp = model.imports = {};

  function lower(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function upper(s) { return String(s == null ? '' : s).trim().toUpperCase(); }
  function trim(s) { return String(s == null ? '' : s).trim(); }

  imp.MAX_ROWS = 5000;

  /* ------------------------------------------------------------------ */
  /* CSV (RFC 4180, comma or semicolon, BOM tolerated)                   */
  /* ------------------------------------------------------------------ */

  imp.parseCsv = function (text) {
    text = String(text || '').replace(/^﻿/, '');
    var firstLine = text.split(/\r?\n/)[0] || '';
    var sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (q) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else { q = false; }
        } else { cell += ch; }
      } else if (ch === '"') { q = true; }
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text.charAt(i + 1) === '\n') { i++; }
        row.push(cell); rows.push(row); row = []; cell = '';
      } else { cell += ch; }
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return trim(c) !== ''; }); });
  };

  imp.toCsv = function (rows) {
    return rows.map(function (r) {
      return r.map(function (v) {
        var s = String(v == null ? '' : v);
        return /[",;\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n') + '\r\n';
  };

  /* ------------------------------------------------------------------ */
  /* Templates (FR-29)                                                   */
  /* ------------------------------------------------------------------ */

  var LAYER_WORDS = { 'application db': 'APP_DB', 'app db': 'APP_DB', 'app_db': 'APP_DB', 'dwh db': 'DWH', 'dwh': 'DWH',
    'extraction': 'EXTRACT', 'extract': 'EXTRACT', 'screen': 'SCREEN' };
  var USED_AS = ['Value shown', 'Calc input', 'Join key', 'Filter'];

  imp.KINDS = [
    { id: 'mappings', label: 'Mappings', file: 'mappings', target: 'mappings',
      columns: ['Business field', 'Domain', 'Description', 'Business owner', 'CR', 'Target release', 'Layer', 'Table or screen ID',
        'Column or field label', 'Used as', 'Joins to', 'Condition', 'Transformation', 'Rule', 'Job'],
      help: 'One row per column or screen field a mapping uses; rows with the same business field make one mapping.' },
    { id: 'tables', label: 'Tables & columns', file: 'tables-and-columns', target: 'master',
      columns: ['Layer', 'Schema', 'Table', 'Column', 'Data type', 'Key', 'Nullable'],
      help: 'One row per column. New tables are created; new columns are added to registered tables.' },
    { id: 'fields', label: 'Screens & fields', file: 'screens-and-fields', target: 'master',
      columns: ['Screen ID', 'Field label', 'Kind', 'Position'],
      help: 'One row per field of a registered screen.' }
  ];
  imp.kind = function (id) { return imp.KINDS.filter(function (k) { return k.id === id; })[0] || null; };

  /** Template rows: header, the allowed values as a comment row, and one example (FR-29). */
  imp.template = function (kindId, master, configDoc) {
    var k = imp.kind(kindId);
    var domains = model.list(configDoc, 'domains').map(function (d) { return d.name; });
    var tables = model.list(master, 'tables').filter(function (t) { return !t.retired; });
    var out = [k.columns];
    if (k.id === 'mappings') {
      var t = tables.filter(function (x) { return x.layer === 'APP_DB'; })[0] || tables[0];
      var c = t && (t.columns || [])[0];
      out.push(['# Allowed: Domain = ' + domains.join(' | '), 'Layer = Application DB | DWH DB | Extraction | Screen',
        'Used as = ' + USED_AS.join(' | '), 'Tables = see Tables & columns', '', '', '', '', '', '', '', '', '', '', '']);
      out.push(['Example field', domains[0] || '', 'What it means', '', '', '', 'Application DB', t ? model.tableName(t) : 'SCHEMA.TABLE',
        c ? c.name : 'COLUMN', 'Value shown', '', '', '', '', '']);
    } else if (k.id === 'tables') {
      out.push(['# Allowed: Layer = Application DB | DWH DB | Extraction', 'Key and Nullable = Y | N', '', '', '', '', '']);
      out.push(['DWH DB', 'DWH', 'EXAMPLE_TABLE', 'EXAMPLE_COLUMN', 'DECIMAL(18,2)', 'N', 'Y']);
    } else {
      var s = model.list(master, 'screens')[0];
      out.push(['# Allowed: Kind = ' + model.FIELD_KINDS.join(' | '), '', '', '']);
      out.push([s ? s.id : 'SCREEN-ID', 'Example field', 'Column', '1']);
    }
    return out;
  };

  function sorted(list) { return list.filter(function (v, i) { return v && list.indexOf(v) === i; }).sort(function (a, b) { return lower(a) < lower(b) ? -1 : lower(a) > lower(b) ? 1 : 0; }); }

  /**
   * The drop-down lists of the Excel template (FR-29): [{ column, title, values }],
   * taken from the current registers. A list with no values gets no drop-down.
   */
  imp.templateLists = function (kindId, master, configDoc) {
    var domains = model.list(configDoc, 'domains').map(function (d) { return d.name; });
    var tables = model.list(master, 'tables').filter(function (t) { return !t.retired; });
    var screens = model.list(master, 'screens').filter(function (x) { return !x.retired; }).map(function (x) { return x.id; });
    var yn = ['Y', 'N'];
    if (kindId === 'mappings') {
      return [
        { column: 'Domain', values: sorted(domains) },
        { column: 'Layer', values: ['Application DB', 'DWH DB', 'Extraction', 'Screen'] },
        { column: 'Table or screen ID', title: 'Table or screen ID (registered)', values: sorted(tables.map(model.tableName)).concat(sorted(screens)) },
        { column: 'Used as', values: USED_AS.slice() },
        { column: 'Job', values: sorted(model.list(configDoc, 'jobs').map(function (j) { return j.name; })) }
      ];
    }
    if (kindId === 'tables') {
      return [
        { column: 'Layer', values: ['Application DB', 'DWH DB', 'Extraction'] },
        { column: 'Key', values: yn },
        { column: 'Nullable', values: yn }
      ];
    }
    return [
      { column: 'Screen ID', title: 'Screen ID (registered)', values: sorted(screens) },
      { column: 'Kind', values: model.FIELD_KINDS.slice() }
    ];
  };

  /** The Excel template: the header and example row of template(), the lists, and a short how-to. */
  imp.templateSpec = function (kindId, master, configDoc) {
    var k = imp.kind(kindId);
    var rows = imp.template(kindId, master, configDoc).filter(function (r) { return !/^#/.test(String(r[0])); });
    return {
      sheet: k.label,
      rows: rows,
      lists: imp.templateLists(kindId, master, configDoc),
      help: [
        k.label + ' template · Data Mapping Hub',
        k.help,
        'Fill the first sheet. Row 2 is an example: change it or delete it.',
        'Columns with a drop-down take a value from the Allowed values sheet. Pasted values are not checked by Excel; the hub checks every row when you upload.',
        'Up to ' + imp.MAX_ROWS + ' rows. Upload the file as it is (.xlsx). Nothing goes live until a reviewer approves the batch.'
      ]
    };
  };

  /**
   * The sheet of a workbook to import: the one named like the template, else the first
   * visible sheet whose header fits. sheets: [{ name, hidden, cells }]. Returns { cells, sheet } or { error }.
   */
  imp.pickSheet = function (kindId, sheets) {
    var k = imp.kind(kindId);
    var visible = sheets.filter(function (s) { return !s.hidden; });
    if (!visible.length) { return { error: 'The workbook has no sheets' }; }
    var named = visible.filter(function (s) { return lower(s.name) === lower(k.label); })[0];
    var fits = visible.filter(function (s) { return !imp.rowsOf(kindId, s.cells).error; })[0];
    var s = named || fits || visible[0];
    return { cells: s.cells, sheet: s.name };
  };

  /* ------------------------------------------------------------------ */
  /* Reading and checking rows (FR-30)                                   */
  /* ------------------------------------------------------------------ */

  /** Rows of a parsed file as objects by template column. Comment rows (#...) are skipped. */
  imp.rowsOf = function (kindId, cells) {
    var k = imp.kind(kindId);
    if (!cells.length || !cells[0] || !cells[0].length) { return { error: 'The file is empty' }; }
    var head = cells[0].map(function (h) { return lower(h).replace(/\s*\*$/, ''); });
    var idx = {};
    k.columns.forEach(function (c) { idx[c] = head.indexOf(lower(c)); });
    var missing = k.columns.filter(function (c, i) { return i < 2 && idx[c] === -1; });
    if (missing.length) { return { error: 'This is not the ' + k.label + ' template: column ' + missing.join(', ') + ' is missing' }; }
    var rows = [];
    for (var i = 1; i < cells.length; i++) {
      if (!cells[i] || /^#/.test(trim(cells[i][0])) || !cells[i].some(function (c) { return trim(c) !== ''; })) { continue; }
      var o = { line: i + 1 };
      k.columns.forEach(function (c) { o[c] = idx[c] === -1 ? '' : trim(cells[i][idx[c]]); });
      rows.push(o);
    }
    if (rows.length > imp.MAX_ROWS) { return { error: 'The file has ' + rows.length + ' rows; the limit is ' + imp.MAX_ROWS + '. Split it into smaller files.' }; }
    return { rows: rows };
  };

  /** A registered table by a typed name, exact or ignoring case: { table, exact } or null. */
  function findTable(master, layer, name) {
    var q = trim(name);
    var list = model.list(master, 'tables').filter(function (t) { return t.layer === layer; });
    function forms(t) { return [model.tableName(t), t.name]; }
    var exact = list.filter(function (t) { return forms(t).indexOf(q) !== -1; })[0];
    if (exact) { return { table: exact, exact: true }; }
    var loose = list.filter(function (t) { return forms(t).some(function (f) { return lower(f) === lower(q); }); })[0];
    return loose ? { table: loose, exact: false } : null;
  }

  function findColumn(t, name) {
    var exact = (t.columns || []).filter(function (c) { return c.name === trim(name); })[0];
    if (exact) { return { column: exact, exact: true }; }
    var loose = (t.columns || []).filter(function (c) { return lower(c.name) === lower(name); })[0];
    return loose ? { column: loose, exact: false } : null;
  }

  function findDomain(configDoc, name) {
    return model.list(configDoc, 'domains').filter(function (d) { return lower(d.name) === lower(name) || lower(d.id) === lower(name); })[0] || null;
  }

  function findJob(configDoc, name) {
    return model.list(configDoc, 'jobs').filter(function (j) { return lower(j.name) === lower(name) || lower(j.id) === lower(name); })[0] || null;
  }

  function result(row, level, reason, fix) {
    row.level = level;
    row.reason = reason || '';
    row.fix = fix || null;
    return row;
  }

  /** Check one Mappings row. ctx: { master, config, mappings, update }. */
  function checkMappingRow(r, ctx) {
    r.ref = null;
    if (!r['Business field']) { return result(r, 'error', 'Business field is empty'); }
    var dom = findDomain(ctx.config, r['Domain']);
    if (!dom) { return result(r, 'error', r['Domain'] ? 'Domain ' + r['Domain'] + ' is not set up' : 'Domain is empty'); }
    r.domainId = dom.id;
    var existing = model.duplicateOf(ctx.mappings, r['Business field'], null);
    r.existing = existing ? existing.id : null;
    if (existing && !ctx.update) {
      return result(r, 'error', 'A mapping called ' + existing.field + ' already exists (' + existing.id + '); turn on "Update existing mappings" to change it');
    }
    if (existing && existing.pending) {
      return result(r, 'error', existing.id + ' already has a change waiting; finish that first');
    }
    var layer = LAYER_WORDS[lower(r['Layer'])];
    if (!layer) { return result(r, 'error', r['Layer'] ? 'Layer ' + r['Layer'] + ' is not one of Application DB, DWH DB, Extraction, Screen' : 'Layer is empty'); }
    r.layerId = layer;
    var tname = r['Table or screen ID'], cname = r['Column or field label'];
    if (layer === 'SCREEN') {
      var scr = model.list(ctx.master, 'screens').filter(function (s) { return lower(s.id) === lower(tname); })[0];
      if (!scr) { return result(r, 'error', 'Screen ' + (tname || '(empty)') + ' is not registered'); }
      var f = model.list(ctx.master, 'screenFields').filter(function (x) { return x.screen === scr.id && lower(x.label) === lower(cname); })[0];
      if (!f) { return result(r, 'error', 'Screen ' + scr.id + ' has no field called ' + (cname || '(empty)')); }
      r.ref = { field: f.id };
      return result(r, 'valid', existing ? 'Updates ' + existing.id : '');
    }
    var ft = findTable(ctx.master, layer, tname);
    if (!ft) { return result(r, 'error', 'Table ' + (tname || '(empty)') + ' is not registered in ' + model.layer(layer).label); }
    var fc = findColumn(ft.table, cname);
    if (!fc) { return result(r, 'error', 'Table ' + model.tableName(ft.table) + ' has no column ' + (cname || '(empty)')); }
    var ref = { table: ft.table.id, column: fc.column.id };
    if (layer === 'APP_DB') {
      var used = USED_AS.filter(function (u) { return lower(u) === lower(r['Used as']); })[0];
      if (!used) { return result(r, 'error', r['Used as'] ? 'Used as ' + r['Used as'] + ' is not one of ' + USED_AS.join(', ') : 'Used as is empty'); }
      ref.usedAs = used;
      if (used === 'Filter' && r['Condition']) { ref.condition = r['Condition']; }
      if (used === 'Join key' && r['Joins to']) {
        var parts = r['Joins to'].split('.');
        var jc = parts.pop();
        var jt = findTable(ctx.master, 'APP_DB', parts.join('.'));
        var jcol = jt && findColumn(jt.table, jc);
        if (!jcol) { return result(r, 'error', 'Joins to ' + r['Joins to'] + ' is not a registered Application DB column'); }
        ref.joinsTo = { table: jt.table.id, column: jcol.column.id };
      }
    } else if (layer === 'DWH') {
      ref.transform = model.TRANSFORMS.filter(function (t) { return lower(t) === lower(r['Transformation']); })[0] || 'Direct copy';
      ref.rule = r['Rule'] || '';
    } else {
      ref.rule = r['Rule'] || 'Direct copy';
      if (r['Job']) {
        var job = findJob(ctx.config, r['Job']);
        if (!job) { return result(r, 'error', 'Job ' + r['Job'] + ' is not set up'); }
        ref.job = job.id;
      }
    }
    r.ref = ref;
    if (!ft.exact || !fc.exact) {
      var right = model.tableName(ft.table) + (fc.exact ? '' : '.' + fc.column.name);
      return result(r, 'warn', 'Written differently from the register', {
        label: 'Use ' + (ft.exact ? fc.column.name : model.tableName(ft.table) + (fc.exact ? '' : '.' + fc.column.name)),
        set: { 'Table or screen ID': model.tableName(ft.table), 'Column or field label': fc.column.name }, right: right
      });
    }
    return result(r, 'valid', existing ? 'Updates ' + existing.id : '');
  }

  function checkTableRow(r, ctx) {
    var layer = LAYER_WORDS[lower(r['Layer'])];
    if (!layer || layer === 'SCREEN') { return result(r, 'error', r['Layer'] ? 'Layer ' + r['Layer'] + ' is not one of Application DB, DWH DB, Extraction' : 'Layer is empty'); }
    r.layerId = layer;
    var e = model.checkColumn({ name: r['Column'], type: r['Data type'] });
    if (!r['Table'] || !/^[A-Za-z_][A-Za-z0-9_$#]*$/.test(r['Table'])) { return result(r, 'error', r['Table'] ? 'Table name ' + r['Table'] + ' is not valid' : 'Table is empty'); }
    if (e.name) { return result(r, 'error', 'Column: ' + e.name); }
    if (e.type) { return result(r, 'error', r['Data type'] ? 'Data type ' + r['Data type'] + ' is not one the hub knows' : 'Data type is empty'); }
    var ft = findTable(ctx.master, layer, (r['Schema'] ? r['Schema'] + '.' : '') + r['Table']);
    var fc = ft && findColumn(ft.table, r['Column']);
    if (fc && upper(fc.column.type) !== upper(r['Data type'])) {
      return result(r, 'warn', 'Changes the data type of ' + model.tableName(ft.table) + '.' + fc.column.name + ' from ' + fc.column.type);
    }
    if (fc) { return result(r, 'warn', 'Already registered; nothing changes'); }
    return result(r, 'valid', ft ? 'New column on ' + model.tableName(ft.table) : '');
  }

  function checkFieldRow(r, ctx) {
    var scr = model.list(ctx.master, 'screens').filter(function (s) { return lower(s.id) === lower(r['Screen ID']); })[0];
    if (!scr) { return result(r, 'error', 'Screen ' + (r['Screen ID'] || '(empty)') + ' is not registered'); }
    r.screenId = scr.id;
    if (!r['Field label']) { return result(r, 'error', 'Field label is empty'); }
    var kind = model.FIELD_KINDS.filter(function (k) { return lower(k) === lower(r['Kind']); })[0];
    if (!kind) { return result(r, 'error', r['Kind'] ? 'Kind ' + r['Kind'] + ' is not one of ' + model.FIELD_KINDS.join(', ') : 'Kind is empty'); }
    r.kindId = kind;
    if (model.list(ctx.master, 'screenFields').some(function (f) { return f.screen === scr.id && lower(f.label) === lower(r['Field label']); })) {
      return result(r, 'warn', 'Already on ' + scr.id + '; left as it is');
    }
    return result(r, 'valid', '');
  }

  /** Check every row (FR-30). Rows are changed in place and returned with counts. */
  imp.check = function (kindId, rows, ctx) {
    var fn = kindId === 'mappings' ? checkMappingRow : kindId === 'tables' ? checkTableRow : checkFieldRow;
    var seen = {};
    rows.forEach(function (r) {
      fn(r, ctx);
      if (kindId === 'fields' && r.level !== 'error') {
        var k = lower(r.screenId) + '|' + lower(r['Field label']);
        if (seen[k]) { result(r, 'error', 'Listed twice in the file (line ' + seen[k] + ')'); } else { seen[k] = r.line; }
      }
    });
    return imp.counts(rows);
  };

  imp.counts = function (rows) {
    var c = { all: rows.length, valid: 0, warn: 0, error: 0 };
    rows.forEach(function (r) { c[r.level] += 1; });
    c.importable = c.valid + c.warn;
    return c;
  };

  /** Apply a row's one-click fix and check it again (US-13 AC-3). */
  imp.applyFix = function (kindId, row, ctx) {
    if (!row.fix) { return row; }
    Object.keys(row.fix.set).forEach(function (k) { row[k] = row.fix.set[k]; });
    var fn = kindId === 'mappings' ? checkMappingRow : kindId === 'tables' ? checkTableRow : checkFieldRow;
    return fn(row, ctx);
  };

  /** Error report rows (FR-30): line, reason and the row as it was. */
  imp.errorReport = function (kindId, rows) {
    var k = imp.kind(kindId);
    var out = [['Line', 'Reason'].concat(k.columns)];
    rows.filter(function (r) { return r.level === 'error'; }).forEach(function (r) {
      out.push([r.line, r.reason].concat(k.columns.map(function (c) { return r[c]; })));
    });
    return out;
  };

  /* ------------------------------------------------------------------ */
  /* Batches (FR-31)                                                     */
  /* ------------------------------------------------------------------ */

  function blankMapping() { var m = model.newMapping(); m.app = []; m.dwh = []; m.ext = []; return m; }

  /** Mappings proposed by the importable rows: [{ field, existing, record }]. */
  imp.proposedMappings = function (rows, mapDoc) {
    var groups = {}, order = [];
    rows.filter(function (r) { return r.level !== 'error'; }).forEach(function (r) {
      var key = lower(r['Business field']).replace(/\s+/g, ' ');
      if (!groups[key]) {
        var base = r.existing ? model.get(mapDoc, 'mappings', r.existing) : null;
        var m = blankMapping();
        m.field = r['Business field'];
        if (base) { m.description = base.description || ''; m.owner = base.owner || ''; m.cr = base.cr || ''; m.targetRelease = base.targetRelease || ''; }
        groups[key] = { field: r['Business field'], existing: r.existing, record: m, lines: [] };
        order.push(key);
      }
      var g = groups[key];
      var m2 = g.record;
      m2.domain = m2.domain || r.domainId;
      ['Description', 'Business owner', 'CR', 'Target release'].forEach(function (c, i) {
        var keyName = ['description', 'owner', 'cr', 'targetRelease'][i];
        if (r[c]) { m2[keyName] = r[c]; }
      });
      g.lines.push(r.line);
      var ref = r.ref;
      if (r.layerId === 'APP_DB') { m2.app.push(ref); }
      else if (r.layerId === 'DWH') { m2.dwh.push(ref); }
      else if (r.layerId === 'EXTRACT') { m2.ext.push(ref); }
      else if (r.layerId === 'SCREEN') { m2.portalFields.push(ref.field); }   // sorted into app/portal by role on saving
      g.layers = g.layers || {};
      g.layers[r.layerId] = true;
    });
    // An update changes only the layers the file has rows for; the others keep the approved values.
    order.forEach(function (k) {
      var g = groups[k];
      var base = g.existing ? model.get(mapDoc, 'mappings', g.existing) : null;
      if (!base) { return; }
      if (!g.layers.APP_DB) { g.record.app = model.clone(base.app || []); }
      if (!g.layers.DWH) { g.record.dwh = model.clone(base.dwh || []); }
      if (!g.layers.EXTRACT) { g.record.ext = model.clone(base.ext || []); g.record.notExtracted = !!base.notExtracted; }
      if (!g.layers.SCREEN) { g.record.appFields = model.clone(base.appFields || []); g.record.portalFields = model.clone(base.portalFields || []); }
      else { g.record.portalFields = g.record.portalFields.concat([]); }
      g.record.domain = g.record.domain || base.domain;
    });
    return order.map(function (k) { return groups[k]; });
  };

  /** Next batch ID: IMP-nnn over both files. */
  imp.nextBatchId = function (docs) {
    var max = 0;
    docs.forEach(function (d) {
      model.list(d, 'imports').forEach(function (b) { var x = /^IMP-(\d+)$/.exec(b.id || ''); if (x) { max = Math.max(max, Number(x[1])); } });
    });
    var n = max + 1;
    return 'IMP-' + (n < 10 ? '00' + n : n < 100 ? '0' + n : n);
  };

  /**
   * The batch record (FR-31). For mappings, `items` are proposed records; for
   * the registers, the checked rows. Nothing is live until approval.
   */
  imp.batch = function (kindId, rows, ctx, info) {
    var counts = imp.counts(rows);
    var b = {
      id: info.id, kind: kindId, file: info.file, workflow: 'review', submittedBy: info.user, submittedAt: info.now,
      reviewers: info.reviewers || [], update: !!ctx.update,
      counts: { rows: counts.all, importable: counts.importable, leftOut: counts.error, newItems: 0, updates: 0 },
      errors: rows.filter(function (r) { return r.level === 'error'; }).map(function (r) { return { line: r.line, reason: r.reason }; })
    };
    if (kindId === 'mappings') {
      var props = imp.proposedMappings(rows, ctx.mappings);
      b.items = props.map(function (p) {
        var rec = model.toRecord(model.toWorking(p.record, ctx.master, ctx.config), ctx.master, ctx.config);
        model.FLOW_KEYS.forEach(function (k) { delete rec[k]; });
        delete rec.version;
        return { field: p.field, existing: p.existing || null, lines: p.lines, record: rec };
      });
      b.counts.updates = b.items.filter(function (i) { return i.existing; }).length;
      b.counts.newItems = b.items.length - b.counts.updates;
    } else {
      b.items = rows.filter(function (r) { return r.level !== 'error'; }).map(function (r) {
        var o = { line: r.line };
        imp.kind(kindId).columns.forEach(function (c) { o[c] = r[c]; });
        o.layerId = r.layerId; o.screenId = r.screenId; o.kindId = r.kindId;
        return o;
      });
      b.counts.newItems = b.items.length;
    }
    return b;
  };

  /** Who reviews a batch: the reviewers of its domains (mappings) or the governance team, never the submitter. */
  imp.reviewersFor = function (kindId, items, configDoc, submitter) {
    var names = [];
    if (kindId === 'mappings') {
      items.forEach(function (i) {
        var d = model.get(configDoc, 'domains', i.record.domain);
        ((d && d.reviewers) || []).forEach(function (n) { if (names.indexOf(n) === -1 && lower(n) !== lower(submitter)) { names.push(n); } });
      });
    }
    if (!names.length) {
      names = model.settings(configDoc).governance.concat(model.settings(configDoc).admins).filter(function (n, i, a) { return a.indexOf(n) === i && lower(n) !== lower(submitter); });
    }
    return names;
  };

  /** Batches waiting for review that this user may decide on or submitted, oldest first. */
  imp.queue = function (docs, user) {
    var out = [];
    docs.forEach(function (d) {
      model.list(d, 'imports').forEach(function (b) {
        if (b.workflow === 'review' && (lower(b.submittedBy) === lower(user) || b.reviewers.some(function (n) { return lower(n) === lower(user); }))) { out.push(b); }
      });
    });
    return out.sort(function (a, b) { return String(a.submittedAt) < String(b.submittedAt) ? -1 : 1; });
  };

  imp.canDecide = function (b, user) {
    if (b.workflow !== 'review') { return { ok: false, why: 'It is not waiting for review' }; }
    if (lower(b.submittedBy) === lower(user)) { return { ok: false, why: 'You submitted this batch, so another reviewer has to approve it' }; }
    if (!b.reviewers.some(function (n) { return lower(n) === lower(user); })) { return { ok: false, why: 'Only the reviewers named on the batch can decide on it' }; }
    return { ok: true, why: '' };
  };

  /**
   * Changes that approve a batch (FR-31), all in the batch's own file:
   * [{ coll, record, original }] for ui.put, plus the batch itself.
   * Mappings: new ones become approved version 1, updates a new version of
   * the live record. Registers: tables, columns and fields are added.
   */
  imp.approveChanges = function (b, docs, user, now) {
    var out = [];
    if (b.kind === 'mappings') {
      var mapDoc = docs.mappings;
      var release = docs.config ? model.settings(docs.config).currentRelease : '';
      var taken = {};
      b.items.forEach(function (it) {
        if (it.existing) {
          var live = model.get(mapDoc, 'mappings', it.existing);
          if (!live) { return; }
          var withChange = model.withPending(live, Object.assign({}, it.record, { workflow: 'review', submittedBy: b.submittedBy, submittedAt: b.submittedAt, reviewers: b.reviewers }));
          var rec = model.approve(withChange, user, now, release);
          rec.importBatch = b.id;
          out.push({ coll: 'mappings', record: rec, original: live });
        } else {
          var id = model.nextMappingId(mapDoc, function (x) { return taken[x] || !!model.get(mapDoc, 'mappings', x); });
          taken[id] = true;
          var n = model.clone(it.record);
          n.id = id;
          n.workflow = 'approved';
          n.version = 1;
          n.createdBy = b.submittedBy; n.createdAt = b.submittedAt;
          n.submittedBy = b.submittedBy; n.submittedAt = b.submittedAt;
          n.reviewers = b.reviewers.slice();
          n.approvedBy = user; n.approvedAt = now;
          if (release) { n.verifiedRelease = release; }
          n.importBatch = b.id;
          n.history = [{ version: 1, approvedBy: user, approvedAt: now, submittedBy: b.submittedBy, submittedAt: b.submittedAt, content: model.snapshot(n) }];
          out.push({ coll: 'mappings', record: n, original: null });
        }
      });
    } else if (b.kind === 'tables') {
      var master = docs.master;
      var tables = {};
      b.items.forEach(function (r) {
        var ft = findTable(master, r.layerId, (r['Schema'] ? r['Schema'] + '.' : '') + r['Table']);
        var key = ft ? ft.table.id : model.tableId(r.layerId, r['Schema'], r['Table']);
        if (!tables[key]) {
          tables[key] = { original: ft ? ft.table : null,
            record: ft ? model.clone(ft.table) : { id: key, layer: r.layerId, schema: upper(r['Schema']), name: upper(r['Table']), retired: false, columns: [] } };
        }
        var t = tables[key].record;
        var c = (t.columns || []).filter(function (x) { return lower(x.name) === lower(r['Column']); })[0];
        if (c) { c.type = upper(r['Data type']); return; }
        t.columns.push({ id: model.newId('C', function (id) { return t.columns.some(function (x) { return x.id === id; }); }), name: upper(r['Column']),
          type: upper(r['Data type']), key: upper(r['Key']) === 'Y', nullable: upper(r['Nullable']) !== 'N', retired: false });
      });
      Object.keys(tables).forEach(function (k) { out.push({ coll: 'tables', record: tables[k].record, original: tables[k].original }); });
    } else {
      var m = model.clone(docs.master);
      b.items.forEach(function (r) {
        if (model.list(m, 'screenFields').some(function (f) { return f.screen === r.screenId && lower(f.label) === lower(r['Field label']); })) { return; }
        var f = { id: model.fieldId(m, r.screenId), screen: r.screenId, label: r['Field label'], kind: r.kindId,
          position: Number(r['Position']) || model.nextPosition(m, r.screenId) };
        m.collections.screenFields = (m.collections.screenFields || []).concat([f]);
        out.push({ coll: 'screenFields', record: f, original: null });
      });
    }
    var done = model.clone(b);
    done.workflow = 'approved';
    done.approvedBy = user;
    done.approvedAt = now;
    out.push({ coll: 'imports', record: done, original: b });
    return out;
  };

  imp.returnWith = function (b, user, text, now) {
    var t = trim(text);
    if (!t) { return null; }
    var r = model.clone(b);
    r.workflow = 'returned';
    r.reviewComment = { by: user, at: now, text: t };
    return r;
  };

  imp.withdraw = function (b) { var r = model.clone(b); r.workflow = 'withdrawn'; return r; };

  if (typeof module !== 'undefined' && module.exports) { module.exports = imp; }
}(typeof window !== 'undefined' ? window : globalThis));
