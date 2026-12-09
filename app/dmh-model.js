/*
 * dmh-model.js — Data Mapping Hub · data model and rules (PRD v0.2)
 *
 * Holds the data shapes of the hub's JSON files, the checks on master data
 * (tables and columns, screens and fields, jobs, domains: FR-1 to FR-5,
 * FR-41), which mappings use a table, column, screen or field (FR-1, FR-3),
 * and the record-level merge used by every save (FR-38).
 * No DOM and no network code, so it runs in the browser (window.DMH.model)
 * and in Node for the automated tests (tests/test-model.js).
 *
 * Every data file has the same shape:
 *   { "schema": 1, "collections": { "<name>": [ record, ... ] } }
 * and every record has an "id" and a "rev" (record revision). A save never
 * writes a whole file blindly: it sends a list of changes, each saying which
 * revision of the record it started from, so two people editing different
 * records never overwrite each other (FR-38).
 */
(function (root) {
  'use strict';

  var DMH = root.DMH = root.DMH || {};
  var model = DMH.model = {};

  /* ------------------------------------------------------------------ */
  /* Names used everywhere                                               */
  /* ------------------------------------------------------------------ */

  /** The data files on the hub page (PRD File Structure). */
  model.FILES = {
    config: 'dmh-config.json',
    master: 'dmh-master.json',
    mappings: 'dmh-mappings.json'
  };

  /** Database layers, in lineage order. Short codes are used in table IDs. */
  model.LAYERS = [
    { id: 'APP_DB', code: 'APP', label: 'Application DB' },
    { id: 'DWH', code: 'DWH', label: 'DWH DB' },
    { id: 'EXTRACT', code: 'EXT', label: 'Extraction' }
  ];

  /** Applications that have screens. */
  model.APPS = [
    { id: 'APP_A', label: 'Application A' },
    { id: 'DWA_PORTAL', label: 'Data Web Analytics portal' }
  ];

  /** Kinds of field on a screen (FR-3). Technical fields are not counted in coverage. */
  model.FIELD_KINDS = ['Input', 'Read-only', 'Column', 'Filter', 'Total', 'Technical'];

  /** Screenshot limits (FR-2). */
  model.IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg' };
  model.IMAGE_MAX_BYTES = 2 * 1024 * 1024;

  model.layer = function (id) {
    return model.LAYERS.filter(function (l) { return l.id === id; })[0] || null;
  };
  model.app = function (id) {
    return model.APPS.filter(function (a) { return a.id === id; })[0] || null;
  };

  /* ------------------------------------------------------------------ */
  /* Documents and records                                               */
  /* ------------------------------------------------------------------ */

  model.emptyDoc = function () {
    return { schema: 1, collections: {} };
  };

  function clone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }
  model.clone = clone;

  /** A document that always has a collections object (null or junk gives an empty one). */
  model.normalise = function (doc) {
    if (!doc || typeof doc !== 'object' || !doc.collections || typeof doc.collections !== 'object') {
      return model.emptyDoc();
    }
    return doc;
  };

  /** Records of a collection (never null). */
  model.list = function (doc, coll) {
    var c = doc && doc.collections && doc.collections[coll];
    return Array.isArray(c) ? c : [];
  };

  /** One record by id, or null. */
  model.get = function (doc, coll, id) {
    return model.list(doc, coll).filter(function (r) { return r.id === id; })[0] || null;
  };

  /** The settings record of the config file (FR-41), with defaults for anything unset. */
  model.settings = function (configDoc) {
    var s = model.get(configDoc, 'settings', 'main') || {};
    return {
      id: 'main',
      rev: s.rev || 0,
      admins: Array.isArray(s.admins) ? s.admins : [],
      governance: Array.isArray(s.governance) ? s.governance : [],
      syncMinutes: typeof s.syncMinutes === 'number' && s.syncMinutes > 0 ? s.syncMinutes : 5,
      currentRelease: s.currentRelease || ''
    };
  };

  /** Same content, ignoring the bookkeeping fields (rev, updatedBy, updatedAt). */
  function sameContent(a, b) {
    function strip(r) {
      var o = clone(r) || {};
      delete o.rev; delete o.updatedBy; delete o.updatedAt;
      return JSON.stringify(o, Object.keys(o).sort());
    }
    return strip(a) === strip(b);
  }

  /**
   * Apply a list of changes to the current document (FR-38).
   *
   * change = { coll, id, op: 'put' | 'delete', record, baseRev, force }
   *   baseRev  the record's rev when the user started editing (0 = new record)
   *   force    true after the user chose "keep mine" in a conflict
   *
   * A change applies when the record is still at baseRev (nobody else saved it
   * in between), or when force is set, or when the other person made exactly
   * the same change. Otherwise it is returned as a conflict with the other
   * person's version, and NOTHING of that change is applied.
   *
   * Returns { doc, conflicts: [{ change, theirs }], applied: n }. The input is not modified.
   */
  model.applyChanges = function (current, changes, who, now) {
    var doc = clone(model.normalise(current));
    var conflicts = [];
    var applied = 0;
    (changes || []).forEach(function (ch) {
      var list = doc.collections[ch.coll] = model.list(doc, ch.coll).slice();
      var idx = -1;
      for (var i = 0; i < list.length; i++) { if (list[i].id === ch.id) { idx = i; break; } }
      var theirs = idx === -1 ? null : list[idx];
      var theirRev = theirs ? (theirs.rev || 0) : 0;
      var base = ch.baseRev || 0;
      if (!ch.force && theirRev !== base) {
        var same = ch.op === 'delete' ? !theirs : (theirs && sameContent(theirs, ch.record));
        if (!same) { conflicts.push({ change: ch, theirs: clone(theirs) }); }
        return;
      }
      if (ch.op === 'delete') {
        if (idx !== -1) { list.splice(idx, 1); applied++; }
        return;
      }
      var rec = clone(ch.record);
      rec.id = ch.id;
      rec.rev = theirRev + 1;
      if (who) { rec.updatedBy = who; }
      if (now) { rec.updatedAt = now; }
      if (idx === -1) { list.push(rec); } else { list[idx] = rec; }
      applied++;
    });
    return { doc: doc, conflicts: conflicts, applied: applied };
  };

  /* ------------------------------------------------------------------ */
  /* IDs                                                                 */
  /* ------------------------------------------------------------------ */

  function upper(s) { return String(s || '').trim().toUpperCase(); }
  function lower(s) { return String(s || '').trim().toLowerCase(); }

  /** Table ID: T-<layer code>-<SCHEMA>.<NAME>, fixed at creation; a rename keeps it (FR-4). */
  model.tableId = function (layer, schema, name) {
    var l = model.layer(layer);
    return 'T-' + (l ? l.code : 'X') + '-' + (schema ? upper(schema) + '.' : '') + upper(name);
  };

  /** A new short random ID with a prefix, e.g. C-7KQ2M9 for a column. */
  model.newId = function (prefix, taken) {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (;;) {
      var s = prefix + '-';
      for (var i = 0; i < 6; i++) { s += chars.charAt(Math.floor(Math.random() * chars.length)); }
      if (!taken || !taken(s)) { return s; }
    }
  };

  /** Screen field ID: <screen ID>-F<nn>, as on the Data model artboard. */
  model.fieldId = function (master, screenId) {
    var used = {};
    model.list(master, 'screenFields').forEach(function (f) { if (f.screen === screenId) { used[f.id] = true; } });
    for (var n = 1; ; n++) {
      var id = screenId + '-F' + (n < 10 ? '0' + n : n);
      if (!used[id]) { return id; }
    }
  };

  /** Attachment name for a screen's screenshot (FR-2). */
  model.screenshotName = function (screenId, mime) {
    var ext = model.IMAGE_TYPES[mime] || 'png';
    return 'dmh-scr-' + String(screenId).replace(/[^A-Za-z0-9_.-]/g, '_') + '.' + ext;
  };

  /* ------------------------------------------------------------------ */
  /* Data types (FR-1; compared between layers later, FR-24)             */
  /* ------------------------------------------------------------------ */

  var TYPE_BASES = {
    CHAR: 'text', NCHAR: 'text', VARCHAR: 'text', VARCHAR2: 'text', NVARCHAR: 'text', NVARCHAR2: 'text',
    TEXT: 'text', CLOB: 'text', NCLOB: 'text', STRING: 'text',
    NUMBER: 'number', NUMERIC: 'number', DECIMAL: 'number', DEC: 'number', INT: 'number', INTEGER: 'number',
    BIGINT: 'number', SMALLINT: 'number', TINYINT: 'number', FLOAT: 'number', DOUBLE: 'number', REAL: 'number', MONEY: 'number',
    DATE: 'date', DATETIME: 'date', DATETIME2: 'date', TIMESTAMP: 'date', TIME: 'date',
    BOOLEAN: 'other', BOOL: 'other', BIT: 'other', BLOB: 'other', BINARY: 'other', VARBINARY: 'other',
    RAW: 'other', UUID: 'other', UNIQUEIDENTIFIER: 'other', XML: 'other', JSON: 'other'
  };

  /**
   * "DECIMAL(18,2)" -> { base: 'DECIMAL', family: 'number', size: 18, scale: 2, text: 'DECIMAL(18,2)' }.
   * Returns null when the type is not recognised (an import or form error, FR-1).
   */
  model.parseType = function (raw) {
    var s = upper(raw).replace(/\s+/g, ' ');
    var m = /^([A-Z][A-Z0-9_]*(?: VARYING| PRECISION)?)(?: ?\( ?(\d+|MAX)(?: ?(?:,|\s) ?(\d+))?(?: (?:BYTE|CHAR))? ?\))?(?: WITH(?:OUT)? TIME ZONE)?$/.exec(s);
    if (!m) { return null; }
    var base = m[1].replace(' VARYING', '').replace(' PRECISION', '');
    if (base === 'CHARACTER') { base = 'CHAR'; }
    var family = TYPE_BASES[base];
    if (!family) { return null; }
    var out = { base: base, family: family, size: null, scale: null, text: s };
    if (m[2]) { out.size = m[2] === 'MAX' ? Infinity : Number(m[2]); }
    if (m[3]) { out.scale = Number(m[3]); }
    if (out.scale !== null && out.size !== null && out.scale > out.size) { return null; }
    return out;
  };

  /* ------------------------------------------------------------------ */
  /* Checks on master data. Each returns { field: message }; {} = valid.  */
  /* ------------------------------------------------------------------ */

  var DB_NAME = /^[A-Za-z_][A-Za-z0-9_$#]*$/;
  var SCREEN_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

  function isEmpty(o) { return !Object.keys(o).length; }
  model.isValid = isEmpty;

  /** Table and its columns (FR-1, US-01 AC-2). */
  model.checkTable = function (master, t) {
    var e = {};
    if (!model.layer(t.layer)) { e.layer = 'Choose a layer'; }
    if (!String(t.name || '').trim()) { e.name = 'Enter the table name'; }
    else if (!DB_NAME.test(String(t.name).trim())) { e.name = 'Letters, digits and _ only, not starting with a digit'; }
    if (t.schema && !DB_NAME.test(String(t.schema).trim())) { e.schema = 'Letters, digits and _ only'; }
    if (isEmpty(e)) {
      var dup = model.list(master, 'tables').filter(function (x) {
        return x.id !== t.id && x.layer === t.layer && lower(x.schema) === lower(t.schema) && lower(x.name) === lower(t.name);
      })[0];
      if (dup) { e.name = 'Already registered in ' + model.layer(t.layer).label + ': ' + (dup.schema ? dup.schema + '.' : '') + dup.name; }
    }
    var seen = {};
    (t.columns || []).forEach(function (c, i) {
      var ce = model.checkColumn(c);
      if (!ce.name && seen[lower(c.name)]) { ce.name = 'Column ' + c.name + ' is listed twice'; }
      seen[lower(c.name)] = true;
      Object.keys(ce).forEach(function (k) { e['columns.' + i + '.' + k] = ce[k]; });
    });
    return e;
  };

  /** One column (FR-1). */
  model.checkColumn = function (c) {
    var e = {};
    if (!String(c.name || '').trim()) { e.name = 'Enter the column name'; }
    else if (!DB_NAME.test(String(c.name).trim())) { e.name = 'Letters, digits and _ only, not starting with a digit'; }
    if (!String(c.type || '').trim()) { e.type = 'Enter the data type, e.g. DECIMAL(18,2)'; }
    else if (!model.parseType(c.type)) { e.type = 'Not a data type the hub knows: ' + c.type; }
    return e;
  };

  /** Screen (FR-2, US-02 AC-2 and AC-3). isNew: the ID must not exist yet. */
  model.checkScreen = function (master, s, isNew) {
    var e = {};
    if (!model.app(s.app)) { e.app = 'Choose the application'; }
    var path = (s.navPath || []).map(function (p) { return String(p || '').trim(); });
    if (!path.length || path.some(function (p) { return !p; })) { e.navPath = 'Add each menu level, none empty'; }
    if (!String(s.name || '').trim()) { e.name = 'Enter the screen name'; }
    if (!String(s.id || '').trim()) { e.id = 'Enter the screen ID'; }
    else if (!SCREEN_ID.test(String(s.id).trim())) { e.id = 'Letters, digits, _ . - only, no spaces'; }
    else if (isNew && model.list(master, 'screens').some(function (x) { return lower(x.id) === lower(s.id); })) {
      e.id = 'Screen ID ' + s.id + ' is already registered';
    }
    return e;
  };

  /** Field on a screen (FR-3). */
  model.checkField = function (master, f) {
    var e = {};
    if (!String(f.label || '').trim()) { e.label = 'Enter the field label'; }
    if (model.FIELD_KINDS.indexOf(f.kind) === -1) { e.kind = 'Choose the kind of field'; }
    if (!e.label && model.list(master, 'screenFields').some(function (x) {
      return x.id !== f.id && x.screen === f.screen && lower(x.label) === lower(f.label);
    })) { e.label = 'This screen already has a field called ' + f.label; }
    return e;
  };

  /** Screenshot file (FR-2, US-02 AC-4): null when fine, else the message. */
  model.checkImage = function (file) {
    if (!file || !model.IMAGE_TYPES[file.type] || file.size > model.IMAGE_MAX_BYTES) {
      return 'PNG or JPG up to 2 MB';
    }
    return null;
  };

  function checkNames(list) {
    return (list || []).every(function (n) { return String(n || '').trim(); });
  }

  /** Domain with owner and reviewers (FR-41, US-04 AC-1). */
  model.checkDomain = function (config, d) {
    var e = {};
    if (!String(d.name || '').trim()) { e.name = 'Enter the domain name'; }
    else if (model.list(config, 'domains').some(function (x) { return x.id !== d.id && lower(x.name) === lower(d.name); })) {
      e.name = 'Domain ' + d.name + ' exists';
    }
    if (!String(d.owner || '').trim()) { e.owner = 'Enter the domain owner'; }
    if (!(d.reviewers || []).length || !checkNames(d.reviewers)) { e.reviewers = 'Enter at least one reviewer'; }
    return e;
  };

  var HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

  /** Extraction job and its schedule (FR-5, US-04 AC-3). */
  model.checkJob = function (config, j) {
    var e = {};
    if (!String(j.name || '').trim()) { e.name = 'Enter the job name'; }
    else if (model.list(config, 'jobs').some(function (x) { return x.id !== j.id && lower(x.name) === lower(j.name); })) {
      e.name = 'Job ' + j.name + ' exists';
    }
    var s = j.schedule || {};
    if (s.type === 'daily') {
      if (!(s.times || []).length || !s.times.every(function (t) { return HHMM.test(t); })) { e.schedule = 'Enter run times as hh:mm, e.g. 06:00'; }
      else if (!(s.days || []).length) { e.schedule = 'Choose at least one day'; }
    } else if (s.type === 'interval') {
      if (!(s.minutes > 0 && s.minutes <= 1440)) { e.schedule = 'Enter minutes between runs, 1 to 1440'; }
    } else if (s.type !== 'none') {
      e.schedule = 'Choose how the job is scheduled';
    }
    if (!(j.loads || []).length) { e.loads = 'Choose at least one table the job loads'; }
    return e;
  };

  /** "06:00 Mon-Fri" style text for a schedule. */
  model.scheduleText = function (s) {
    s = s || {};
    if (s.type === 'interval') { return 'every ' + s.minutes + ' min'; }
    if (s.type !== 'daily') { return 'no schedule'; }
    var names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var d = (s.days || []).slice().sort();
    var days = d.join(',') === '1,2,3,4,5' ? 'Mon-Fri' : d.length === 7 ? 'daily' : d.map(function (x) { return names[x]; }).join(' ');
    return (s.times || []).join(', ') + ' ' + days;
  };

  /* ------------------------------------------------------------------ */
  /* Who may do what (FR-39, FR-41)                                      */
  /* ------------------------------------------------------------------ */

  function hasName(list, name) {
    return (list || []).some(function (n) { return lower(n) === lower(name); });
  }

  /**
   * Hub admin? While no admin is set, everyone who may edit the page is one,
   * so the first person can set up the hub and name the admins.
   */
  model.isAdmin = function (configDoc, user) {
    var admins = model.settings(configDoc).admins;
    return !admins.length || hasName(admins, user);
  };

  /**
   * Who reviews a submission in this domain (US-04 AC-1, AC-2): the domain's
   * reviewers other than the submitter; when that leaves nobody, the data
   * governance team (other than the submitter).
   */
  model.reviewersFor = function (configDoc, domainId, submitter) {
    var d = model.get(configDoc, 'domains', domainId);
    var others = ((d && d.reviewers) || []).filter(function (n) { return lower(n) !== lower(submitter); });
    if (others.length) { return { reviewers: others, via: 'domain' }; }
    var gov = model.settings(configDoc).governance.filter(function (n) { return lower(n) !== lower(submitter); });
    return { reviewers: gov, via: 'governance' };
  };

  /** Jobs to offer for an extraction target table: those that load it first, then the rest (US-04 AC-3). */
  model.jobsFor = function (configDoc, tableId) {
    var jobs = model.list(configDoc, 'jobs').slice().sort(function (a, b) { return lower(a.name) < lower(b.name) ? -1 : 1; });
    var first = jobs.filter(function (j) { return (j.loads || []).indexOf(tableId) !== -1; });
    var rest = jobs.filter(function (j) { return (j.loads || []).indexOf(tableId) === -1; });
    return first.concat(rest);
  };

  /* ------------------------------------------------------------------ */
  /* Where master data is used (FR-1, FR-3, US-01 AC-4/5, US-03 AC-4)    */
  /* Mappings refer to tables by table ID, to columns by column ID, and  */
  /* to screen fields by field ID, never by name (FR-4).                  */
  /* ------------------------------------------------------------------ */

  function refs(m) {
    return [].concat(m.app || [], m.dwh || [], m.ext || []);
  }

  /** Mappings with any reference to this table (as source, target, or the other side of a join). */
  model.mappingsUsingTable = function (mapDoc, tableId) {
    return model.list(mapDoc, 'mappings').filter(function (m) {
      return refs(m).some(function (r) { return r.table === tableId || (r.joinsTo && r.joinsTo.table === tableId); });
    });
  };

  /** Mappings using this column, including as a join key or filter. */
  model.mappingsUsingColumn = function (mapDoc, tableId, columnId) {
    return model.list(mapDoc, 'mappings').filter(function (m) {
      return refs(m).some(function (r) {
        return (r.table === tableId && r.column === columnId) ||
          (r.joinsTo && r.joinsTo.table === tableId && r.joinsTo.column === columnId);
      });
    });
  };

  /** Mappings that show on this screen field. */
  model.mappingsUsingField = function (mapDoc, fieldId) {
    return model.list(mapDoc, 'mappings').filter(function (m) {
      return (m.appFields || []).indexOf(fieldId) !== -1 || (m.portalFields || []).indexOf(fieldId) !== -1;
    });
  };

  /** Fields of a screen, in position order. */
  model.fieldsOf = function (master, screenId) {
    return model.list(master, 'screenFields').filter(function (f) { return f.screen === screenId; })
      .sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
  };

  /** "n fields · m not mapped" for a screen: Technical fields are listed but not counted (FR-3). */
  model.screenCounts = function (master, mapDoc, screenId) {
    var fields = model.fieldsOf(master, screenId).filter(function (f) { return f.kind !== 'Technical'; });
    var missing = fields.filter(function (f) { return !model.mappingsUsingField(mapDoc, f.id).length; }).length;
    return { fields: fields.length, notMapped: missing };
  };

  /** Next free position number on a screen. */
  model.nextPosition = function (master, screenId) {
    return model.fieldsOf(master, screenId).reduce(function (n, f) { return Math.max(n, f.position || 0); }, 0) + 1;
  };

  /** Short name of a table: SCHEMA.NAME. */
  model.tableName = function (t) {
    return t ? (t.schema ? t.schema + '.' : '') + t.name : '';
  };

  /* Node export for the automated tests. */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = model;
  }
}(typeof window !== 'undefined' ? window : globalThis));
