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

  /**
   * Applications that have screens are configured by hub admins (config file,
   * collection "apps"): any number, each with a name and a role. The role is
   * what lineage and coverage need: a source application is where users enter
   * data (its screens go in a mapping's appFields), a reporting portal shows
   * extracted data (portalFields). Until an admin saves applications, these
   * two defaults are used.
   */
  model.ROLES = [
    { id: 'source', label: 'Source application', hint: 'users enter or see data that is stored in the Application DB' },
    { id: 'portal', label: 'Reporting portal', hint: 'shows data that comes from the extraction layer' }
  ];
  model.DEFAULT_APPS = [
    { id: 'APP_A', name: 'Application A', role: 'source' },
    { id: 'DWA_PORTAL', name: 'Data Web Analytics portal', role: 'portal' }
  ];

  /** Kinds of field on a screen (FR-3). Technical fields are not counted in coverage. */
  model.FIELD_KINDS = ['Input', 'Read-only', 'Column', 'Filter', 'Total', 'Technical'];

  /** Screenshot limits (FR-2). */
  model.IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg' };
  model.IMAGE_MAX_BYTES = 2 * 1024 * 1024;

  model.layer = function (id) {
    return model.LAYERS.filter(function (l) { return l.id === id; })[0] || null;
  };
  model.role = function (id) {
    return model.ROLES.filter(function (r) { return r.id === id; })[0] || null;
  };

  /** The applications of the hub: source applications first, then portals, by name. */
  model.apps = function (configDoc) {
    var stored = configDoc ? model.list(configDoc, 'apps') : [];
    var list = (stored.length ? stored : model.DEFAULT_APPS).slice();
    return list.sort(function (a, b) {
      if (a.role !== b.role) { return a.role === 'source' ? -1 : 1; }
      return String(a.name).toLowerCase() < String(b.name).toLowerCase() ? -1 : 1;
    });
  };

  /** One application by id, or null. */
  model.app = function (configDoc, id) {
    return model.apps(configDoc).filter(function (a) { return a.id === id; })[0] || null;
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

  /** Screen (FR-2, US-02 AC-2 and AC-3). isNew: the ID must not exist yet. configDoc: the applications. */
  model.checkScreen = function (master, s, isNew, configDoc) {
    var e = {};
    if (!model.app(configDoc, s.app)) { e.app = 'Choose the application'; }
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

  /** Application (admin settings): name required and unique, a known role. */
  model.checkApp = function (configDoc, a) {
    var e = {};
    if (!String(a.name || '').trim()) { e.name = 'Enter the application name'; }
    else if (model.apps(configDoc).some(function (x) { return x.id !== a.id && lower(x.name) === lower(a.name); })) {
      e.name = 'An application called ' + String(a.name).trim() + ' exists';
    }
    if (!model.role(a.role)) { e.role = 'Choose the role'; }
    return e;
  };

  /** ID for a new application from its name, e.g. "Murex front office" -> MUREX_FRONT_OFFICE. Fixed once saved. */
  model.appId = function (configDoc, name) {
    var base = upper(name).replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'APP';
    var id = base;
    for (var n = 2; model.app(configDoc, id); n++) { id = base + '_' + n; }
    return id;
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

  /* ------------------------------------------------------------------ */
  /* Mappings: the wizard's rules (FR-19, FR-20, FR-34)                  */
  /* ------------------------------------------------------------------ */

  /** How a source column is used (FR-19 step 2). Join key and Filter come from the "Join keys & filters" section. */
  model.USED_AS = [
    { id: 'Value shown', label: 'Value shown' },
    { id: 'Calc input', label: 'Calculation input' }
  ];
  model.TRANSFORMS = ['Direct copy', 'Renamed only', 'Lookup / code translation', 'Derived / calculated'];

  /** Wizard steps (FR-19). */
  model.STEPS = ['Business field', 'Application DB → DWH DB', 'DWH DB → Extraction', 'Screens & navigation', 'Review & submit'];

  /**
   * An empty mapping as the wizard starts it. Workflow is where it is in review
   * (draft, review, returned, approved); the status users see is worked out
   * from it by model.status (FR-34), never typed.
   */
  model.newMapping = function () {
    return {
      field: '', domain: '', description: '', owner: '', tags: [], cr: '', targetRelease: '', requestedOnly: false,
      app: [{ table: '', column: '', usedAs: 'Value shown' }],
      dwh: [{ table: '', column: '', transform: 'Direct copy', rule: '' }],
      ext: [{ table: '', column: '', rule: 'Direct copy', job: '' }],
      notExtracted: false,
      appFields: [], portalFields: [], screens: [],
      workflow: 'draft', reviewers: [], version: 0
    };
  };

  /** Next mapping ID: MAP-nnn, one more than the highest in the file. */
  model.nextMappingId = function (mapDoc, taken) {
    var max = 0;
    model.list(mapDoc, 'mappings').forEach(function (m) {
      var x = /^MAP-(\d+)$/.exec(m.id || '');
      if (x) { max = Math.max(max, Number(x[1])); }
    });
    for (var n = max + 1; ; n++) {
      var id = 'MAP-' + (n < 10 ? '00' + n : n < 100 ? '0' + n : n);
      if (!taken || !taken(id)) { return id; }
    }
  };

  /** The other mapping with this business field name (case and spaces ignored), or null (US-08 AC-2). */
  model.duplicateOf = function (mapDoc, name, selfId) {
    var k = lower(name).replace(/\s+/g, ' ');
    if (!k) { return null; }
    return model.list(mapDoc, 'mappings').filter(function (m) {
      return m.id !== selfId && lower(m.field).replace(/\s+/g, ' ') === k;
    })[0] || null;
  };

  /** A table's column record, or null. */
  model.column = function (master, tableId, columnId) {
    var t = model.get(master, 'tables', tableId);
    return t ? (t.columns || []).filter(function (c) { return c.id === columnId; })[0] || null : null;
  };

  /** "APP_A.CAPITAL_CALL.COMMITMENT_ID" for a reference, or '' when it is not complete. */
  model.refName = function (master, tableId, columnId) {
    var t = model.get(master, 'tables', tableId);
    var c = model.column(master, tableId, columnId);
    return t && c ? model.tableName(t) + '.' + c.name : '';
  };

  /** Sources that carry or compute the value (not join keys or filters). */
  model.valueSources = function (m) {
    return (m.app || []).filter(function (r) { return r.usedAs !== 'Join key' && r.usedAs !== 'Filter'; });
  };
  model.joins = function (m) { return (m.app || []).filter(function (r) { return r.usedAs === 'Join key'; }); };
  model.filters = function (m) { return (m.app || []).filter(function (r) { return r.usedAs === 'Filter'; }); };

  function filled(r) { return !!(r && (r.table || r.column)); }

  /**
   * Checks of one wizard step (FR-19). Returns { field: message }; keys match
   * the form field names of the wizard (e.g. "app.1.column"). ctx = { master,
   * mappings, config }. "Requested only" makes steps 2 and 3 optional: rows the
   * user filled in are still checked.
   */
  model.checkStep = function (step, m, ctx) {
    var e = {};
    var opt = !!m.requestedOnly;
    if (step === 1) {
      if (!String(m.field || '').trim()) { e.field = 'Enter the business field name'; }
      else {
        var dup = model.duplicateOf(ctx.mappings, m.field, m.id);
        if (dup) { e.field = 'A mapping called ' + dup.field + ' already exists'; }
      }
      if (!m.domain || !model.get(ctx.config, 'domains', m.domain)) { e.domain = 'Choose the domain'; }
      if (String(m.cr || '').trim() && !String(m.targetRelease || '').trim()) { e.targetRelease = 'Enter the target release for ' + m.cr; }
    }
    if (step === 2) {
      var vals = model.valueSources(m);
      var any = vals.some(filled);
      (m.app || []).forEach(function (r, i) {
        var isJoin = r.usedAs === 'Join key';
        var isFilter = r.usedAs === 'Filter';
        if (!filled(r) && !isJoin && !isFilter && (opt || any)) { return; }
        if (!r.table) { e['app.' + i + '.table'] = 'Choose the table'; }
        else if (!r.column) { e['app.' + i + '.column'] = 'Choose the column'; }
        if (!isJoin && !isFilter && !r.usedAs) { e['app.' + i + '.usedAs'] = 'Choose how it is used'; }
        if (isJoin && !(r.joinsTo && r.joinsTo.table && r.joinsTo.column)) { e['app.' + i + '.joinsTo'] = 'Choose the column it joins to'; }
        if (isFilter && !String(r.condition || '').trim()) { e['app.' + i + '.condition'] = "Enter the condition, e.g. <> 'CANCELLED'"; }
      });
      var d = (m.dwh || [])[0] || {};
      if (!(opt && !filled(d))) {
        if (!d.table) { e['dwh.0.table'] = 'Choose the DWH table'; }
        else if (!d.column) { e['dwh.0.column'] = 'Choose the DWH column'; }
        if (model.TRANSFORMS.indexOf(d.transform) === -1) { e['dwh.0.transform'] = 'Choose the transformation'; }
      }
      if (vals.filter(filled).length > 1 && !String(d.rule || '').trim()) {
        e['dwh.0.rule'] = 'Calculation required when there is more than one source';
      }
    }
    if (step === 3 && !m.notExtracted) {
      var rows = m.ext || [];
      var anyExt = rows.some(filled);
      var hasJobs = model.list(ctx.config, 'jobs').length > 0;
      rows.forEach(function (r, i) {
        if (!filled(r) && (opt || anyExt)) { return; }
        if (!r.table) { e['ext.' + i + '.table'] = 'Choose the extraction table, or record it as not extracted yet'; }
        else if (!r.column) { e['ext.' + i + '.column'] = 'Choose the column'; }
        if (hasJobs && !r.job) { e['ext.' + i + '.job'] = 'Choose the job that loads it'; }
      });
      if (!rows.length && !opt) { e['ext.0.table'] = 'Add an extraction target, or record it as not extracted yet'; }
    }
    if (step === 4) {
      (m.screens || []).forEach(function (s, i) {
        if (s.screen && !s.field) { e['screens.' + i + '.field'] = 'Choose the field on this screen'; }
      });
    }
    if (step === 5) {
      if (!(m.reviewers || []).length) { e.reviewers = 'Choose who reviews it'; }
    }
    return e;
  };

  function typeOf(master, ref) {
    var c = ref && model.column(master, ref.table, ref.column);
    return c ? model.parseType(c.type) : null;
  }

  /**
   * Is moving a value of type a into type b a mismatch? Returns the reason or ''.
   * Different families (text, number, date) always are; a smaller size or scale
   * in the same family may cut values (FR-19 step 5, FR-24).
   */
  model.typeMismatch = function (a, b) {
    if (!a || !b) { return ''; }
    if (a.family !== b.family) { return a.text + ' → ' + b.text + ': different kinds of data'; }
    if (a.size !== null && b.size !== null && b.size < a.size) { return a.text + ' → ' + b.text + ': may cut values'; }
    if (a.scale !== null && b.scale !== null && b.scale < a.scale) { return a.text + ' → ' + b.text + ': loses decimals'; }
    return '';
  };

  /**
   * Step 5 checks (FR-19, US-12 AC-1) of a record (model.toRecord):
   * [{ level: 'error' | 'warn' | 'ok', check, text }].
   * Submitting is allowed when there is no error ("checks pass or only warn").
   */
  model.reviewChecks = function (m, ctx) {
    var out = [];
    var dup = model.duplicateOf(ctx.mappings, m.field, m.id);
    out.push(dup ? { level: 'error', check: 'duplicate', text: 'A mapping called ' + dup.field + ' already exists (' + dup.id + ')' }
      : { level: 'ok', check: 'duplicate', text: 'No other mapping has this name' });

    var vals = model.valueSources(m).filter(filled);
    var dwh = ((m.dwh || [])[0]) || {};
    var ext = (m.ext || []).filter(filled);
    var missing = [];
    if (!vals.length) { missing.push('Application DB'); }
    if (!filled(dwh)) { missing.push('DWH DB'); }
    if (!ext.length && !m.notExtracted) { missing.push('Extraction'); }
    if (!((m.appFields || []).length + (m.portalFields || []).length)) { missing.push('Screens'); }
    if (missing.length) {
      out.push({ level: 'warn', check: 'layers', text: 'Nothing recorded for: ' + missing.join(', ') + (m.requestedOnly ? ' (allowed for Requested only)' : '') });
    } else {
      out.push({ level: 'ok', check: 'layers', text: 'Every layer has an entry' });
    }
    if (m.notExtracted) { out.push({ level: 'warn', check: 'layers', text: 'Not extracted yet: once approved it shows as Gap' }); }

    var mism = [];
    var dt = typeOf(ctx.master, dwh);
    model.valueSources(m).forEach(function (r) {
      if (r.usedAs !== 'Value shown') { return; }
      var why = model.typeMismatch(typeOf(ctx.master, r), dt);
      if (why) { mism.push(model.refName(ctx.master, r.table, r.column) + ' to DWH: ' + why); }
    });
    ext.forEach(function (r) {
      var why = model.typeMismatch(dt, typeOf(ctx.master, r));
      if (why) { mism.push('DWH to ' + model.refName(ctx.master, r.table, r.column) + ': ' + why); }
    });
    out.push(mism.length ? { level: 'warn', check: 'types', text: 'Data type mismatch: ' + mism.join('; ') }
      : { level: 'ok', check: 'types', text: 'Data types match between layers' });

    var noUse = (m.app || []).filter(function (r) { return filled(r) && !r.usedAs; }).length;
    out.push(noUse ? { level: 'error', check: 'usedAs', text: noUse + ' source column' + (noUse > 1 ? 's have' : ' has') + ' no "Used as"' }
      : { level: 'ok', check: 'usedAs', text: 'Every source column says how it is used' });
    return out;
  };

  /** Workflows the wizard may edit; a mapping in review or approved is changed another way (FR-27, FR-11). */
  model.EDITABLE = ['requested', 'draft', 'returned'];

  /* ------------------------------------------------------------------ */
  /* Changes to approved mappings and review (FR-26, FR-27; US-15, US-16) */
  /* ------------------------------------------------------------------ */

  /** What a mapping says, as opposed to where it is in review. A pending change holds these. */
  model.CONTENT_KEYS = ['field', 'domain', 'description', 'owner', 'tags', 'cr', 'targetRelease', 'requestedOnly',
    'app', 'dwh', 'ext', 'notExtracted', 'appFields', 'portalFields'];
  /** Where a change is in review. On a new mapping these sit on the record; on a change, inside `pending`. */
  model.FLOW_KEYS = ['workflow', 'reviewers', 'submittedBy', 'submittedAt', 'reviewComment', 'editedBy', 'editedAt'];

  function pick(o, keys) {
    var r = {};
    keys.forEach(function (k) { if (o[k] !== undefined) { r[k] = clone(o[k]); } });
    return r;
  }

  /**
   * The version being worked on: for an approved mapping with a pending change,
   * the live record with the change laid over it; otherwise the record itself.
   * `isChange` says which (decided 9 Dec 2026: the live version stays shown
   * everywhere until the change is approved).
   */
  model.proposed = function (m) {
    if (!m || !m.pending) { return m; }
    var p = clone(m);
    delete p.pending;
    model.FLOW_KEYS.forEach(function (k) { delete p[k]; });
    Object.keys(m.pending).forEach(function (k) { p[k] = clone(m.pending[k]); });
    if (!p.workflow) { p.workflow = 'draft'; }
    p.isChange = true;
    return p;
  };

  /** Is this an approved mapping (live), whatever its pending change? */
  model.isLive = function (m) { return !!m && m.workflow === 'approved'; };

  /** Can the wizard open it for editing? An approved mapping can, unless its change is in review. */
  model.canEdit = function (m) {
    if (!m) { return true; }
    if (model.isLive(m)) { return !m.pending || model.EDITABLE.indexOf(m.pending.workflow || 'draft') !== -1; }
    return model.EDITABLE.indexOf(m.workflow || 'draft') !== -1;
  };

  /**
   * The record to save from the wizard's record `rec`. For a live mapping the
   * live fields stay as they are and `rec` goes into `pending`.
   */
  model.withPending = function (live, rec) {
    var r = clone(live);
    r.pending = pick(rec, model.CONTENT_KEYS.concat(model.FLOW_KEYS));
    if (r.pending.workflow === 'requested') { r.pending.workflow = 'draft'; }
    return r;
  };

  /** Drop the pending change (Discard change). */
  model.withoutPending = function (live) {
    var r = clone(live);
    delete r.pending;
    return r;
  };

  /** Set where the work is in review, on the record or on its pending change. */
  model.setFlow = function (m, values) {
    var r = clone(m);
    var target = r.pending ? r.pending : r;
    Object.keys(values).forEach(function (k) {
      if (values[k] === undefined) { delete target[k]; } else { target[k] = values[k]; }
    });
    return r;
  };

  /** Withdraw from review: a draft again (US-16 AC-3). */
  model.withdraw = function (m) { return model.setFlow(m, { workflow: 'draft' }); };

  /** Who may decide on it: the reviewers it was sent to, the domain's reviewers and owner, and the governance team. */
  model.isReviewerOf = function (configDoc, m, user) {
    var w = model.proposed(m);
    var d = model.get(configDoc, 'domains', w.domain);
    var names = [].concat(w.reviewers || [], (d && d.reviewers) || [], d && d.owner ? [d.owner] : [], model.settings(configDoc).governance || []);
    return hasName(names, user);
  };

  /** Four eyes (US-15 AC-5): { ok, why }. */
  model.canDecide = function (configDoc, m, user) {
    var w = model.proposed(m);
    if (w.workflow !== 'review') { return { ok: false, why: 'It is not waiting for review' }; }
    if (lower(w.submittedBy) === lower(user)) { return { ok: false, why: 'You submitted it, so another reviewer has to approve it' }; }
    if (!model.isReviewerOf(configDoc, m, user)) { return { ok: false, why: 'Only the reviewers of this domain can decide on it' }; }
    return { ok: true, why: '' };
  };

  /**
   * Review queue (US-15 AC-1): mappings and changes waiting for review that
   * this user reviews or submitted, oldest first.
   */
  model.reviewQueue = function (mapDoc, configDoc, user) {
    return model.list(mapDoc, 'mappings').filter(function (m) {
      var w = model.proposed(m);
      return w.workflow === 'review' && (model.isReviewerOf(configDoc, m, user) || lower(w.submittedBy) === lower(user));
    }).sort(function (a, b) {
      var x = String(model.proposed(a).submittedAt || ''), y = String(model.proposed(b).submittedAt || '');
      return x < y ? -1 : x > y ? 1 : 0;
    });
  };

  /** Approve & publish (US-15 AC-3): the change becomes the live version, one version up, with the approver. */
  model.approve = function (m, user, now) {
    var w = model.proposed(m);
    var r = clone(m);
    delete r.pending;
    model.CONTENT_KEYS.forEach(function (k) { if (w[k] !== undefined) { r[k] = clone(w[k]); } else { delete r[k]; } });
    r.workflow = 'approved';
    r.reviewers = clone(w.reviewers || []);
    r.submittedBy = w.submittedBy;
    r.submittedAt = w.submittedAt;
    delete r.reviewComment;
    r.version = (m.version || 0) + 1;
    r.approvedBy = user;
    r.approvedAt = now;
    r.history = (m.history || []).concat([{ version: r.version, approvedBy: user, approvedAt: now, submittedBy: w.submittedBy || '' }]);
    return r;
  };

  /** Return with comment (US-15 AC-4). The comment is required. */
  model.returnWith = function (m, user, text, now) {
    var t = String(text || '').trim();
    if (!t) { return null; }
    return model.setFlow(m, { workflow: 'returned', reviewComment: { by: user, at: now, text: t } });
  };

  function fieldName(master, fid) {
    var f = model.get(master, 'screenFields', fid);
    var s = f ? model.get(master, 'screens', f.screen) : null;
    return f ? (s ? s.name + ' › ' : '') + (f.label || fid) : fid;
  }

  /**
   * Current against Proposed (US-15 AC-2): one row per part of the mapping,
   * as text. `live` is null for a new mapping.
   */
  model.diff = function (live, proposed, master, configDoc) {
    function refs(list, extra) {
      return (list || []).filter(filled).map(function (r) {
        var x = model.refName(master, r.table, r.column) || (r.table + '.' + r.column);
        var more = extra ? extra(r) : '';
        return x + (more ? ' (' + more + ')' : '');
      }).join('; ');
    }
    function dom(id) { var d = model.get(configDoc, 'domains', id); return d ? d.name : (id || ''); }
    var parts = [
      ['Business field', function (m) { return m.field || ''; }],
      ['Domain', function (m) { return dom(m.domain); }],
      ['Description', function (m) { return m.description || ''; }],
      ['Business owner', function (m) { return m.owner || ''; }],
      ['Application DB sources', function (m) { return refs(m.app, function (r) { return [r.usedAs, r.condition].filter(Boolean).join(', '); }); }],
      ['DWH DB target', function (m) { return refs(m.dwh, function (r) { return [r.transform, r.rule].filter(Boolean).join(': '); }); }],
      ['Extraction', function (m) { return m.notExtracted ? 'Not extracted yet' : refs(m.ext, function (r) { return r.rule; }); }],
      ['Source application screens', function (m) { return (m.appFields || []).map(function (f) { return fieldName(master, f); }).join('; '); }],
      ['Portal screens', function (m) { return (m.portalFields || []).map(function (f) { return fieldName(master, f); }).join('; '); }],
      ['CR / target release', function (m) { return [m.cr, m.targetRelease].filter(Boolean).join(' · '); }]
    ];
    return parts.map(function (p) {
      var cur = live ? p[1](live) : '';
      var pro = p[1](proposed);
      return { label: p[0], current: cur, proposed: pro, changed: live ? cur !== pro : !!pro };
    });
  };

  /** Uses a retired table or column? */
  function usesRetired(master, m) {
    return refs(m).some(function (r) {
      var t = model.get(master, 'tables', r.table);
      var c = model.column(master, r.table, r.column);
      return (t && t.retired) || (c && c.retired);
    });
  }

  /**
   * Status shown to users (FR-34), worked out from the record. Workflow is
   * requested (saved with "Requested only"), draft, review, returned or
   * approved. Needs re-check
   * comes with Releases & CRs (FR-35) in a later increment.
   */
  model.status = function (m, master) {
    var wf = m.workflow || 'draft';
    if (wf === 'requested') { return 'Requested'; }
    if (wf === 'review') { return 'In review'; }
    if (wf === 'returned') { return 'Returned'; }
    if (wf !== 'approved') {
      return 'Draft';
    }
    var hasExt = (m.ext || []).some(filled);
    var complete = model.valueSources(m).some(filled) && filled((m.dwh || [])[0]) && hasExt && !m.notExtracted &&
      ((m.appFields || []).length + (m.portalFields || []).length > 0);
    return complete && !usesRetired(master, m) ? 'Complete' : 'Gap';
  };

  /**
   * The record the wizard saves, from its working copy: blank rows dropped,
   * screen rows turned into appFields (source applications) and portalFields
   * (reporting portals) by the role of the screen's application (FR-4: IDs only).
   */
  model.toRecord = function (m, master, configDoc) {
    var r = clone(m);
    r.field = String(r.field || '').trim();
    r.app = (r.app || []).filter(filled);
    r.dwh = (r.dwh || []).filter(filled);
    r.ext = r.notExtracted ? [] : (r.ext || []).filter(filled);
    r.appFields = [];
    r.portalFields = [];
    (r.screens || []).forEach(function (s) {
      var scr = model.get(master, 'screens', s.screen);
      if (!scr || !s.field) { return; }
      var a = model.app(configDoc, scr.app);
      var list = a && a.role === 'source' ? r.appFields : r.portalFields;
      if (list.indexOf(s.field) === -1) { list.push(s.field); }
    });
    delete r.screens;
    return r;
  };

  /** The application a new screen row in the wizard starts with: the first portal, else the first application. */
  model.defaultScreenApp = function (configDoc) {
    var apps = model.apps(configDoc);
    var p = apps.filter(function (a) { return a.role === 'portal'; })[0] || apps[0];
    return p ? p.id : '';
  };

  /** The wizard's working copy of a saved record: screen rows rebuilt from the field IDs. */
  model.toWorking = function (rec, master, configDoc) {
    var m = clone(rec);
    var base = model.newMapping();
    Object.keys(base).forEach(function (k) { if (m[k] === undefined) { m[k] = base[k]; } });
    if (!m.app.length) { m.app = base.app; }
    if (!m.dwh.length) { m.dwh = base.dwh; }
    if (!m.ext.length) { m.ext = base.ext; }
    m.screens = [].concat(m.appFields || [], m.portalFields || []).map(function (fid) {
      var f = model.get(master, 'screenFields', fid);
      var scr = f ? model.get(master, 'screens', f.screen) : null;
      return { app: scr ? scr.app : model.defaultScreenApp(configDoc), screen: f ? f.screen : '', field: fid };
    });
    return m;
  };

  /* ------------------------------------------------------------------ */
  /* Lineage of one mapping (FR-12, FR-13; US-07)                        */
  /* ------------------------------------------------------------------ */

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /** One database item of the lineage: names and type looked up from the registers by ID. */
  function columnItem(master, layer, r) {
    var t = model.get(master, 'tables', r.table);
    var c = model.column(master, r.table, r.column);
    var item = {
      kind: 'column', layer: layer, table: r.table, column: r.column,
      tableName: t ? model.tableName(t) : r.table + ' (removed)', columnName: c ? c.name : r.column + ' (removed)',
      type: c ? c.type : '', retired: !!((t && t.retired) || (c && c.retired)),
      usedAs: r.usedAs || '', condition: r.condition || '', transform: r.transform || '', rule: r.rule || '', job: r.job || ''
    };
    if (r.joinsTo) {
      item.joinsTo = { table: r.joinsTo.table, column: r.joinsTo.column, name: model.refName(master, r.joinsTo.table, r.joinsTo.column) || '(not found)' };
    }
    item.name = item.tableName + '.' + item.columnName;
    return item;
  }

  /** One screen item: the field on a screen, with the screen and its application. */
  function fieldItem(master, configDoc, fieldId) {
    var f = model.get(master, 'screenFields', fieldId);
    var s = f ? model.get(master, 'screens', f.screen) : null;
    var a = s ? model.app(configDoc, s.app) : null;
    return {
      kind: 'field', layer: 'SCREEN', field: fieldId, label: f ? f.label : fieldId + ' (removed)', position: f ? f.position : null,
      pin: f ? f.pin || null : null, screen: s ? s.id : '', screenName: s ? s.name : '', navPath: s ? s.navPath : [],
      screenshot: s ? s.screenshot || null : null, app: s ? s.app : '', appName: a ? a.name : '',
      name: (s ? s.name : '?') + ' › ' + (f ? f.label : fieldId)
    };
  }

  /**
   * The five columns of the lineage page, from where users enter data to the
   * portal: source application screens, Application DB, DWH DB, Extraction,
   * portal screens (FR-12), and the summary line.
   */
  model.lineage = function (m, master, configDoc) {
    var app = (m.app || []).filter(filled).map(function (r) { return columnItem(master, 'APP_DB', r); });
    var dwh = (m.dwh || []).filter(filled).map(function (r) { return columnItem(master, 'DWH', r); });
    var ext = (m.ext || []).filter(filled).map(function (r) { return columnItem(master, 'EXTRACT', r); });
    var sourceScreens = (m.appFields || []).map(function (id) { return fieldItem(master, configDoc, id); });
    var portalScreens = (m.portalFields || []).map(function (id) { return fieldItem(master, configDoc, id); });
    var nSrc = app.filter(function (i) { return i.usedAs !== 'Join key' && i.usedAs !== 'Filter'; }).length;
    var nJoin = app.filter(function (i) { return i.usedAs === 'Join key'; }).length;
    var nFilter = app.filter(function (i) { return i.usedAs === 'Filter'; }).length;
    function screensCount(list) {
      var seen = {};
      list.forEach(function (i) { seen[i.screen || i.field] = true; });
      return Object.keys(seen).length;
    }
    var first = [plural(nSrc, 'source')];
    if (nJoin) { first.push(plural(nJoin, 'join key')); }
    if (nFilter) { first.push(plural(nFilter, 'filter')); }
    var parts = [];
    if (sourceScreens.length) { parts.push(plural(screensCount(sourceScreens), 'source screen')); }
    parts.push(first.join(' + '), plural(dwh.length, 'DWH column'),
      m.notExtracted ? 'not extracted yet' : plural(ext.length, 'extraction column'), plural(screensCount(portalScreens), 'portal screen'));
    return {
      sourceScreens: sourceScreens, app: app, dwh: dwh, ext: ext, portalScreens: portalScreens,
      derived: nSrc > 1, summary: parts.join(' → ')
    };
  };

  /* ------------------------------------------------------------------ */
  /* Search (FR-6 to FR-8; US-05)                                         */
  /* ------------------------------------------------------------------ */

  /** Status chips of the search screen (FR-7). Returned shows as Draft with a tag (FR-34). */
  model.STATUS_CHIPS = ['Complete', 'Has gaps', 'Needs re-check', 'In review', 'Draft', 'Requested'];
  model.statusChip = function (status) {
    return status === 'Gap' ? 'Has gaps' : status === 'Returned' ? 'Draft' : status;
  };

  /** "Search in" choices (FR-7). */
  model.SEARCH_IN = [
    { id: 'all', label: 'Every layer' }, { id: 'app', label: 'Application DB' }, { id: 'dwh', label: 'DWH' },
    { id: 'ext', label: 'Extraction' }, { id: 'screens', label: 'Screens & navigation' }
  ];

  /**
   * Search index, built once per data version: per mapping, its lineage, its
   * status and the lower-case text of each layer (names come from the
   * registers, so a renamed column is found by its new name).
   */
  model.searchIndex = function (mapDoc, master, configDoc) {
    return model.list(mapDoc, 'mappings').map(function (m) {
      var lin = model.lineage(m, master, configDoc);
      function cols(list) {
        return list.map(function (i) { return [i.name, i.columnName, i.joinsTo ? i.joinsTo.name : '', i.rule, i.condition].join(' '); }).join(' ');
      }
      var scr = lin.sourceScreens.concat(lin.portalScreens).map(function (i) {
        return [i.screenName, i.screen, (i.navPath || []).join(' '), i.label, i.appName].join(' ');
      }).join(' ');
      var text = { app: lower(cols(lin.app)), dwh: lower(cols(lin.dwh)), ext: lower(cols(lin.ext)), screens: lower(scr) };
      var dom = model.get(configDoc, 'domains', m.domain);
      text.all = [lower(m.field), lower(m.description), lower(m.id), lower((m.tags || []).join(' ')), lower(m.cr), text.app, text.dwh, text.ext, text.screens].join(' \u0001 ');
      return { m: m, lineage: lin, status: model.status(m, master), domainName: dom ? dom.name : '', text: text };
    });
  };

  /**
   * Run a search on the index. opts = { q, domain, layer, status }. Every word
   * of q must match (partial, any case). Returns { rows, counts } where counts
   * per status chip are for the query and domain filters, before the status
   * chip, so the chips show what picking them would give (US-05 AC-2).
   */
  model.search = function (index, opts) {
    opts = opts || {};
    var words = lower(opts.q).split(/\s+/).filter(Boolean);
    var layer = opts.layer && opts.layer !== 'all' ? opts.layer : 'all';
    var counts = {};
    model.STATUS_CHIPS.forEach(function (c) { counts[c] = 0; });
    var before = index.filter(function (e) {
      if (opts.domain && e.m.domain !== opts.domain) { return false; }
      var t = e.text[layer];
      return words.every(function (w) { return t.indexOf(w) !== -1; });
    });
    before.forEach(function (e) { var c = model.statusChip(e.status); counts[c] = (counts[c] || 0) + 1; });
    var rows = before.filter(function (e) { return !opts.status || model.statusChip(e.status) === opts.status; })
      .sort(function (a, b) { return lower(a.m.field) < lower(b.m.field) ? -1 : 1; });
    return { rows: rows, counts: counts, total: before.length };
  };

  /* Node export for the automated tests. */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = model;
  }
}(typeof window !== 'undefined' ? window : globalThis));
