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
      changeManagers: Array.isArray(s.changeManagers) ? s.changeManagers : [],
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
  model.approve = function (m, user, now, release) {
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
    if (release) { r.verifiedRelease = release; }
    r.history = model.historyWith(m, r, { version: r.version, approvedBy: user, approvedAt: now, submittedBy: w.submittedBy || '',
      submittedAt: w.submittedAt || '' });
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
   * approved. With the config file given, an approved and complete mapping
   * that a release changed after it was last checked is Needs re-check
   * (FR-35); without it, re-check is not looked at.
   */
  model.status = function (m, master, configDoc) {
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
    if (!complete || usesRetired(master, m)) { return 'Gap'; }
    if (configDoc && model.recheck(m, master, configDoc).length) { return 'Needs re-check'; }
    return 'Complete';
  };

  /* ------------------------------------------------------------------ */
  /* Releases and CRs, go live and re-check (FR-15, FR-35; US-22, US-23)  */
  /* ------------------------------------------------------------------ */

  /*
   * Releases and CRs live in the config file (collections "releases" and
   * "crs"), so Go live is one save: the release turns Live and becomes the
   * current release together. Go live does not write to any mapping. It
   * freezes on the release the objects its CRs change and the CR keys; a
   * mapping is Needs re-check while a live release that went live after the
   * mapping was last approved or verified touches one of those objects. Mark
   * verified saves a new version of the mapping with the time, which clears it.
   */

  /** Releases, by go-live date then name. */
  model.releases = function (configDoc) {
    return model.list(configDoc, 'releases').slice().sort(function (a, b) {
      var x = String(a.goLive || '') + '\u0001' + lower(a.name), y = String(b.goLive || '') + '\u0001' + lower(b.name);
      return x < y ? -1 : x > y ? 1 : 0;
    });
  };

  /** A release by id or name (any case), or null. */
  model.releaseOf = function (configDoc, idOrName) {
    var q = lower(idOrName);
    if (!q) { return null; }
    return model.list(configDoc, 'releases').filter(function (r) { return lower(r.id) === q || lower(r.name) === q; })[0] || null;
  };

  /** CRs, of one release when releaseId is given, by key. */
  model.crs = function (configDoc, releaseId) {
    return model.list(configDoc, 'crs').filter(function (c) { return !releaseId || c.release === releaseId; })
      .sort(function (a, b) { return lower(a.key) < lower(b.key) ? -1 : lower(a.key) > lower(b.key) ? 1 : 0; });
  };

  /** A CR by key (any case), or null. */
  model.crOf = function (configDoc, key) {
    var q = lower(key);
    if (!q) { return null; }
    return model.list(configDoc, 'crs').filter(function (c) { return lower(c.key) === q; })[0] || null;
  };

  /** May this user register releases and CRs and go live? Hub admins and change managers (FR-35). */
  model.canManageReleases = function (configDoc, user) {
    return model.isAdmin(configDoc, user) || hasName(model.settings(configDoc).changeManagers, user);
  };

  model.CR_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

  /** Release form check: name required and unique, go-live a date (yyyy-mm-dd). */
  model.checkRelease = function (configDoc, r) {
    var e = {};
    var name = String(r.name || '').trim();
    if (!name) { e.name = 'Enter the release name'; }
    else if (model.list(configDoc, 'releases').some(function (x) { return x.id !== r.id && lower(x.name) === lower(name); })) {
      e.name = 'A release called ' + name + ' already exists';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.goLive || '')) || isNaN(new Date(r.goLive + 'T00:00:00Z'))) { e.goLive = 'Enter the go-live date'; }
    return e;
  };

  /** CR form check: key like CR-2481, unique; a planned release. isNew: the key is being added. */
  model.checkCr = function (configDoc, c, isNew) {
    var e = {};
    var key = upper(c.key);
    if (!key) { e.key = 'Enter the CR key, e.g. CR-2481'; }
    else if (!model.CR_KEY.test(key)) { e.key = 'A CR key looks like CR-2481'; }
    else if (isNew && model.crOf(configDoc, key)) { e.key = key + ' is already registered'; }
    var rel = model.get(configDoc, 'releases', c.release);
    if (!rel) { e.release = 'Choose the release'; }
    else if (rel.status === 'Live') { e.release = rel.name + ' is live already: choose a planned release'; }
    if (c.link && !/^https?:\/\//i.test(String(c.link))) { e.link = 'A link starts with https://'; }
    return e;
  };

  /** An object of a stored key ("column:<table>|<column>", "table:", "field:", "screen:", "job:"), without the registers. */
  function keyObject(key) {
    var i = String(key).indexOf(':');
    var kind = key.slice(0, i), rest = key.slice(i + 1);
    if (kind === 'column') { var p = rest.split('|'); return { key: key, kind: 'column', table: p[0], column: p[1] }; }
    if (kind === 'table') { return { key: key, kind: 'table', table: rest }; }
    if (kind === 'field') { return { key: key, kind: 'field', field: rest }; }
    if (kind === 'screen') { return { key: key, kind: 'screen', screen: rest }; }
    if (kind === 'job') { return { key: key, kind: 'job', job: rest }; }
    return null;
  }
  model.keyObject = keyObject;

  /** The register objects a mapping version uses: its columns and screen fields, as keys. */
  model.mappingObjectKeys = function (m) {
    var out = [];
    function add(k) { if (out.indexOf(k) === -1) { out.push(k); } }
    [].concat(m.app || [], m.dwh || [], m.ext || []).forEach(function (r) {
      if (r && r.table && r.column) { add('column:' + r.table + '|' + r.column); }
      if (r && r.joinsTo && r.joinsTo.table && r.joinsTo.column) { add('column:' + r.joinsTo.table + '|' + r.joinsTo.column); }
    });
    [].concat(m.appFields || [], m.portalFields || []).forEach(function (f) { add('field:' + f); });
    return out;
  };

  /** Mappings created or changed for a CR: the live record or its pending change names it. */
  model.crMappings = function (mapDoc, key) {
    var q = lower(key);
    return model.list(mapDoc, 'mappings').filter(function (m) {
      return lower(m.cr) === q || (m.pending && lower(m.pending.cr) === q);
    });
  };

  /**
   * The objects a CR changes (FR-35): the ones listed on it, the start objects
   * of analyses saved for it (with the config file given), and the columns
   * and fields of the mappings created or changed for it (their proposed
   * version, which is what the CR brings). Keys, no repeats.
   */
  model.crObjectKeys = function (cr, mapDoc, configDoc) {
    var out = (cr.objects || []).slice();
    if (configDoc) {
      model.analyses(configDoc, { cr: cr.key }).forEach(function (a) {
        (a.objects || []).forEach(function (k) { if (out.indexOf(k) === -1) { out.push(k); } });
      });
    }
    model.crMappings(mapDoc, cr.key).forEach(function (m) {
      var w = m.pending && lower(m.pending.cr) === lower(cr.key) ? model.proposed(m) : m;
      model.mappingObjectKeys(w).forEach(function (k) { if (out.indexOf(k) === -1) { out.push(k); } });
    });
    return out;
  };

  /** A readable name for an object key, from the registers when they know it. */
  model.objectLabel = function (master, configDoc, key) {
    var o = keyObject(key);
    if (!o) { return key; }
    if (o.kind === 'column') { return model.refName(master, o.table, o.column) || (o.table + '.' + o.column); }
    if (o.kind === 'table') { var t = model.get(master, 'tables', o.table); return t ? model.tableName(t) : o.table; }
    if (o.kind === 'field') { return fieldName(master, o.field); }
    if (o.kind === 'screen') { var s = model.get(master, 'screens', o.screen); return s ? s.id + ' ' + s.name : o.screen; }
    var j = model.get(configDoc, 'jobs', o.job);
    return j ? j.name : o.job;
  };

  /** When the mapping was last checked: approved or marked verified, whichever is later. */
  function lastCheck(m) {
    var a = String(m.approvedAt || ''), v = String(m.verifiedAt || '');
    return a > v ? a : v;
  }

  /**
   * Live releases that changed this mapping after it was last checked:
   * [{ release, objects: [key] }], oldest first. A mapping made for one of the
   * release's own CRs is not flagged by that release.
   */
  model.recheck = function (m, master, configDoc) {
    if (!m || m.workflow !== 'approved') { return []; }
    var since = lastCheck(m);
    var out = [];
    model.releases(configDoc).filter(function (r) { return r.status === 'Live' && r.liveAt; })
      .sort(function (a, b) { return String(a.liveAt) < String(b.liveAt) ? -1 : 1; })
      .forEach(function (r) {
        if (since && String(r.liveAt) <= since) { return; }
        if ((r.crs || []).some(function (k) { return lower(k) === lower(m.cr); })) { return; }
        var hit = (r.objects || []).filter(function (k) { var o = keyObject(k); return o && touches(m, o, master).length > 0; });
        if (hit.length) { out.push({ release: r, objects: hit }); }
      });
    return out;
  };

  /**
   * What Go live would do (US-22 AC-3, AC-4): { crs: [key], objects: [key],
   * flagged: [mapping] }. Flagged are the mappings that are Complete now,
   * were not made for one of its CRs and touch one of its objects.
   */
  model.goLivePreview = function (release, configDoc, mapDoc, master) {
    var crs = model.crs(configDoc, release.id);
    var keys = [];
    function add(k) { if (keys.indexOf(k) === -1) { keys.push(k); } }
    crs.forEach(function (c) { model.crObjectKeys(c, mapDoc, configDoc).forEach(add); });
    model.analyses(configDoc, { release: release.id }).forEach(function (a) { (a.objects || []).forEach(add); });
    var crKeys = crs.map(function (c) { return c.key; });
    var objs = keys.map(keyObject).filter(Boolean);
    var flagged = model.list(mapDoc, 'mappings').filter(function (m) {
      if (crKeys.some(function (k) { return lower(k) === lower(m.cr); })) { return false; }
      if (model.status(m, master, configDoc) !== 'Complete') { return false; }
      return objs.some(function (o) { return touches(m, o, master).length > 0; });
    });
    return { crs: crKeys, objects: keys, flagged: flagged };
  };

  /** The release record after Go live, with the objects and CR keys frozen. */
  model.goLive = function (release, preview, user, now) {
    var r = clone(release);
    r.status = 'Live';
    r.liveAt = now;
    r.liveBy = user;
    r.crs = preview.crs.slice();
    r.objects = preview.objects.slice();
    return r;
  };

  /** Mark verified for a release (FR-15, US-23 AC-2): a new version with who and when; no review. */
  model.markVerified = function (m, releaseName, user, now) {
    var r = clone(m);
    r.version = (m.version || 1) + 1;
    r.verifiedRelease = releaseName;
    r.verifiedAt = now;
    r.verifiedBy = user;
    r.history = model.historyWith(m, r, { version: r.version, verifiedFor: releaseName, verifiedBy: user, verifiedAt: now });
    return r;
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
  /* Impact analysis (FR-21 to FR-24; US-17 to US-20)                     */
  /* ------------------------------------------------------------------ */

  /** Types of change (FR-23): they change the wording and the checks, never which mappings are found. */
  model.CHANGE_TYPES = [
    { id: 'type', label: 'Change data type or length', verb: 'changing the data type of', effect: 'values may be cut off or fail to load' },
    { id: 'rename', label: 'Rename', verb: 'renaming', effect: 'every reference to the old name has to be updated' },
    { id: 'logic', label: 'Change logic', verb: 'changing the logic of', effect: 'the values shown may change' },
    { id: 'remove', label: 'Remove', verb: 'removing', effect: 'these mappings break and the values disappear' },
    { id: 'incident', label: 'Incident / failure', verb: 'a failure of', effect: 'the values shown may be wrong or out of date' }
  ];
  model.changeType = function (id) {
    return model.CHANGE_TYPES.filter(function (c) { return c.id === id; })[0] || model.CHANGE_TYPES[0];
  };

  /** Every object impact analysis can start from, for the picker (FR-21): [{ key, kind, label, ... }]. */
  model.impactObjects = function (master, configDoc) {
    var out = [];
    model.list(master, 'tables').forEach(function (t) {
      out.push({ key: 'table:' + t.id, kind: 'table', table: t.id, label: model.tableName(t), layer: t.layer });
      (t.columns || []).forEach(function (c) {
        out.push({ key: 'column:' + t.id + '|' + c.id, kind: 'column', table: t.id, column: c.id, label: model.tableName(t) + '.' + c.name, layer: t.layer, type: c.type });
      });
    });
    model.list(master, 'screens').forEach(function (s) {
      var a = model.app(configDoc, s.app);
      out.push({ key: 'screen:' + s.id, kind: 'screen', screen: s.id, label: s.id + ' ' + s.name, role: a ? a.role : 'portal' });
    });
    model.list(master, 'screenFields').forEach(function (f) {
      var s = model.get(master, 'screens', f.screen);
      var a = s ? model.app(configDoc, s.app) : null;
      out.push({ key: 'field:' + f.id, kind: 'field', field: f.id, screen: f.screen, label: f.screen + ' › ' + f.label, role: a ? a.role : 'portal' });
    });
    model.list(configDoc, 'jobs').forEach(function (j) {
      out.push({ key: 'job:' + j.id, kind: 'job', job: j.id, label: j.name || j.id });
    });
    return out;
  };

  /**
   * One pasted line to register objects (US-19 AC-1): SCHEMA.TABLE.COLUMN,
   * TABLE.COLUMN, a table, a screen ID, a field ID or a job name. Case and
   * spaces are ignored; TABLE.COLUMN can match the same names in several layers.
   */
  model.matchObjects = function (text, objects) {
    var q = upper(text).replace(/\s+/g, '');
    if (!q) { return []; }
    return objects.filter(function (o) {
      var l = upper(o.label).replace(/\s+/g, '');
      if (o.kind === 'column' || o.kind === 'table') {
        var short = l.indexOf('.') !== -1 ? l.slice(l.indexOf('.') + 1) : l;
        return l === q || short === q || l.replace('.', '_') === q;
      }
      if (o.kind === 'screen') { return upper(o.screen) === q; }
      if (o.kind === 'field') { return upper(o.field) === q; }
      if (o.kind === 'job') { return l === q || upper(o.job) === q; }
      return false;
    });
  };

  var USED = { 'Join key': 'via join key', 'Filter': 'via filter', 'Calc input': 'as calculation input', 'Value shown': 'as source' };

  /**
   * Where one start object touches one mapping: [{ layer, how, ref }] or [].
   * Uses the live version of each mapping (decided 9 Dec 2026).
   */
  function touches(m, o, master) {
    var hits = [];
    function col(r) { return o.kind === 'table' ? r.table === o.table : r.table === o.table && r.column === o.column; }
    if (o.kind === 'table' || o.kind === 'column') {
      (m.app || []).filter(filled).forEach(function (r) {
        if (col(r)) { hits.push({ layer: 'APP_DB', how: USED[r.usedAs] || 'as source', ref: r }); }
        if (r.joinsTo && col(r.joinsTo)) { hits.push({ layer: 'APP_DB', how: 'via join key', ref: r.joinsTo }); }
      });
      (m.dwh || []).filter(filled).forEach(function (r) { if (col(r)) { hits.push({ layer: 'DWH', how: 'as DWH target', ref: r }); } });
      (m.ext || []).filter(filled).forEach(function (r) { if (col(r)) { hits.push({ layer: 'EXTRACT', how: 'as extraction target', ref: r }); } });
    }
    if (o.kind === 'job') {
      (m.ext || []).filter(filled).forEach(function (r) { if (r.job === o.job) { hits.push({ layer: 'EXTRACT', how: 'loaded by the job', ref: r }); } });
    }
    if (o.kind === 'screen' || o.kind === 'field') {
      [].concat(m.appFields || [], m.portalFields || []).forEach(function (fid) {
        var f = model.get(master, 'screenFields', fid);
        if (o.kind === 'field' ? fid === o.field : f && f.screen === o.screen) {
          hits.push({ layer: 'SCREEN', how: 'shown on ' + (f ? f.label : fid), field: fid });
        }
      });
    }
    return hits;
  }

  /** Direction from the start objects (FR-22): downstream, upstream or both. */
  model.impactDirection = function (objects) {
    var down = false, up = false;
    objects.forEach(function (o) {
      if (o.kind === 'screen' || o.kind === 'field') {
        if (o.role === 'source') { down = true; up = true; } else { up = true; }
      } else { down = true; }
    });
    return down && up ? 'Upstream and downstream' : up ? 'Upstream' : 'Downstream';
  };

  /**
   * Impact analysis (FR-21 to FR-24). opts: { objects: [impactObjects item],
   * change: CHANGE_TYPES id, newType: 'DECIMAL(20,4)' (optional, Change data type) }.
   * Returns { direction, change, rows: [{ m, status, domain, owner, via, layers,
   * dev: [{ layer, name, type, usedAs, changing, mismatch }], mismatches }],
   * owners, portal: [{ screen, screenName, fields: [label] }], jobs, objects,
   * mismatchCount, nothing }.
   */
  model.impact = function (mapDoc, master, configDoc, opts) {
    var objs = opts.objects || [];
    var change = model.changeType(opts.change);
    var newType = change.id === 'type' && opts.newType ? model.parseType(opts.newType) : null;
    var rows = [];
    var owners = {}, portal = {}, jobs = {}, retest = {};
    model.list(mapDoc, 'mappings').forEach(function (m) {
      var via = [];
      objs.forEach(function (o) {
        touches(m, o, master).forEach(function (h) { via.push({ object: o.label, objectKey: o.key, layer: h.layer, how: h.how, ref: h.ref, field: h.field }); });
      });
      if (!via.length) { return; }
      var dom = model.get(configDoc, 'domains', m.domain);
      var lin = model.lineage(m, master, configDoc);
      function isStart(i) {
        return via.some(function (v) {
          return v.ref && v.ref.table === i.table && (v.ref.column === i.column || objs.some(function (o) { return o.kind === 'table' && o.table === i.table; }));
        });
      }
      // Developer view (FR-24): the type at each layer, the changing column marked, mismatches flagged along the path.
      var dev = [];
      function typeAt(i) { return isStart(i) && newType ? newType : model.parseType(i.type); }
      lin.app.concat(lin.dwh, lin.ext).forEach(function (i) {
        dev.push({ layer: i.layer, name: i.name, type: isStart(i) && newType ? opts.newType + ' (now ' + (i.type || '?') + ')' : i.type,
          usedAs: i.usedAs || (i.layer === 'DWH' ? i.transform : i.rule) || '', changing: isStart(i), mismatch: '' });
      });
      var dwhItem = lin.dwh[0];
      var n = 0;
      if (dwhItem) {
        var dwhRow = dev[lin.app.length];
        lin.app.forEach(function (i, k) {
          if (i.usedAs !== 'Value shown') { return; }
          var why = model.typeMismatch(typeAt(i), typeAt(dwhItem));
          if (why) { dev[k].mismatch = why; n++; }
        });
        lin.ext.forEach(function (i, k) {
          var why = model.typeMismatch(typeAt(dwhItem), typeAt(i));
          if (why) { dev[lin.app.length + lin.dwh.length + k].mismatch = why; n++; }
        });
        if (dwhRow && newType && isStart(dwhItem)) { dwhRow.changing = true; }
      }
      dev.forEach(function (d) { if (d.mismatch) { d.mismatch = d.mismatch.replace(/may cut values$/, 'values can be cut off'); } });
      // What is reached: downstream of the shallowest start point, or the sources when coming from a portal screen.
      var shallow = via.reduce(function (a, v) { return Math.min(a, { APP_DB: 1, DWH: 2, EXTRACT: 3, SCREEN: 4 }[v.layer] || 9); }, 9);
      var fromScreen = via.every(function (v) { return v.layer === 'SCREEN'; });
      var sourceScreen = fromScreen && objs.some(function (o) { return (o.kind === 'screen' || o.kind === 'field') && o.role === 'source'; });
      var layers = [];
      if (fromScreen) {
        layers = ['Application DB', 'DWH', 'Extraction'];
        if (sourceScreen) { layers.push('Portal screens'); }
      } else {
        if (shallow <= 1) { layers.push('DWH'); }
        if (shallow <= 2) { layers.push('Extraction'); }
        layers.push('Portal screens');
      }
      // Portal screens reached: from a portal screen only the fields started from; otherwise every portal field of the mapping.
      var touchedFields = via.filter(function (v) { return v.layer === 'SCREEN'; }).map(function (v) { return v.field; });
      lin.portalScreens.forEach(function (f) {
        if (fromScreen && !sourceScreen && touchedFields.indexOf(f.field) === -1) { return; }
        var p = portal[f.screen] = portal[f.screen] || { screen: f.screen, screenName: f.screenName, fields: [], mappings: [] };
        if (p.fields.indexOf(f.label) === -1) { p.fields.push(f.label); }
        if (p.mappings.indexOf(m.id) === -1) { p.mappings.push(m.id); }
      });
      // Jobs to re-run: the job started from, the jobs of the extraction columns started from, or every job of the mapping.
      var startJobs = objs.filter(function (o) { return o.kind === 'job'; }).map(function (o) { return o.job; });
      var extHit = via.filter(function (v) { return v.layer === 'EXTRACT'; }).map(function (v) { return v.ref; });
      lin.ext.forEach(function (i, k) {
        var r = (m.ext || []).filter(filled)[k];
        var take = startJobs.length ? startJobs.indexOf(i.job) !== -1 : shallow === 3 ? extHit.indexOf(r) !== -1 : true;
        if (!take) { return; }
        if (i.job) { var j = model.get(configDoc, 'jobs', i.job); jobs[i.job] = j ? j : { id: i.job, name: i.job }; }
        if (!fromScreen) { retest[i.name] = 'extraction column'; }
      });
      if (!fromScreen && shallow <= 2) { lin.dwh.forEach(function (i) { retest[i.name] = 'DWH column'; }); }
      if (dom) { owners[dom.owner || dom.name] = dom.name; }
      rows.push({ m: m, status: model.status(m, master, configDoc), domain: dom ? dom.name : '', owner: dom ? dom.owner : '', via: via,
        layers: layers, dev: dev, mismatches: n });
    });
    rows.sort(function (a, b) { return lower(a.m.field) < lower(b.m.field) ? -1 : 1; });
    var portalList = Object.keys(portal).sort().map(function (k) { return portal[k]; });
    var jobList = Object.keys(jobs).sort().map(function (k) { var j = jobs[k]; return { id: j.id, name: j.name || j.id, when: j.schedule ? model.scheduleText(j.schedule) : '' }; });
    return {
      direction: model.impactDirection(objs), change: change, rows: rows,
      owners: Object.keys(owners).sort().map(function (o) { return { owner: o, domain: owners[o] }; }),
      portal: portalList, jobs: jobList,
      retest: Object.keys(retest).sort().map(function (k) { return { kind: retest[k], name: k }; }),
      mismatchCount: rows.reduce(function (a, r) { return a + r.mismatches; }, 0),
      nothing: !rows.length
    };
  };

  /** Draft message to portal users (FR-24 Operations view, US-18 AC-3). */
  model.portalMessage = function (res, startLabel) {
    if (!res.portal.length) { return ''; }
    var lines = res.portal.map(function (p) { return '- ' + p.screenName + ' (' + p.screen + '): ' + p.fields.join(', '); });
    var when = res.jobs.length ? 'Values refresh with the next run of ' + res.jobs.map(function (j) { return j.name + (j.when ? ' (' + j.when + ')' : ''); }).join(', ') + '.' : '';
    var head = res.change.id === 'incident'
      ? 'Because of a problem with ' + startLabel + ', the following values on the portal may be wrong or out of date:'
      : 'Because of a planned change (' + res.change.label.toLowerCase() + ' of ' + startLabel + '), the following values on the portal may change:';
    var close = res.change.id === 'incident' ? 'We will let you know when this is resolved.' : 'We will let you know when the change is live.';
    return [head, ''].concat(lines, ['', when, close]).filter(function (l, i, a) { return l !== '' || a[i - 1] !== ''; }).join('\n');
  };

  /** Test checklist as CSV (US-20 AC-3). */
  model.checklistCsv = function (res) {
    function q(s) { s = String(s == null ? '' : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
    var out = [['What', 'Name', 'Why', 'Done'].join(',')];
    res.jobs.forEach(function (j) { out.push([q('Job to re-run'), q(j.name), q(j.when), ''].join(',')); });
    res.retest.forEach(function (r) { out.push([q(r.kind.charAt(0).toUpperCase() + r.kind.slice(1) + ' to check'), q(r.name), '', ''].join(',')); });
    res.rows.forEach(function (r) {
      r.dev.filter(function (d) { return d.mismatch; }).forEach(function (d) { out.push([q('Type mismatch'), q(d.name), q(d.mismatch), ''].join(',')); });
    });
    res.portal.forEach(function (p) { out.push([q('Portal screen to check'), q(p.screen + ' ' + p.screenName), q(p.fields.join('; ')), ''].join(',')); });
    return out.join('\r\n') + '\r\n';
  };

  /* ------------------------------------------------------------------ */
  /* Saved impact analyses (FR-25; US-21)                                 */
  /* ------------------------------------------------------------------ */

  /*
   * Saved in the config file (collection "analyses"), beside the releases and
   * CRs they link to. Each keeps its start objects and type of change, to
   * re-run it, and a copy of its result as it was when saved (US-21 AC-2).
   * Its objects count as objects of the linked CR or release at Go live (FR-35).
   */
  model.LINK_KINDS = [
    { id: '', label: 'Nothing' }, { id: 'cr', label: 'A CR' }, { id: 'release', label: 'A release' }, { id: 'incident', label: 'An incident' }
  ];

  /** The result as kept on a saved analysis: no mapping records, only what the views show. */
  model.analysisSnapshot = function (res) {
    return {
      direction: res.direction, change: res.change.id,
      rows: res.rows.map(function (r) {
        return { m: { id: r.m.id, field: r.m.field }, status: r.status, domain: r.domain, owner: r.owner,
          via: r.via.map(function (v) { return { object: v.object, how: v.how, layer: v.layer }; }),
          layers: clone(r.layers), dev: clone(r.dev), mismatches: r.mismatches };
      }),
      owners: clone(res.owners), portal: clone(res.portal), jobs: clone(res.jobs), retest: clone(res.retest),
      mismatchCount: res.mismatchCount, nothing: res.nothing
    };
  };

  /** Save form check: a name, and the CR or release it links to must exist; an incident needs its reference. */
  model.checkAnalysis = function (configDoc, a) {
    var e = {};
    if (!String(a.name || '').trim()) { e.name = 'Name the analysis'; }
    var l = a.link || {};
    if (l.kind === 'cr' && !model.crOf(configDoc, l.id)) { e.linkCr = 'Choose the CR'; }
    if (l.kind === 'release' && !model.get(configDoc, 'releases', l.id)) { e.linkRelease = 'Choose the release'; }
    if (l.kind === 'incident' && !String(l.id || '').trim()) { e.linkIncident = 'Enter the incident reference'; }
    return e;
  };

  /** Saved analyses, newest first; only those linked to a CR key or release id when given. */
  model.analyses = function (configDoc, filter) {
    filter = filter || {};
    return model.list(configDoc, 'analyses').filter(function (a) {
      var l = a.link || {};
      if (filter.cr) { return l.kind === 'cr' && lower(l.id) === lower(filter.cr); }
      if (filter.release) { return l.kind === 'release' && l.id === filter.release; }
      return true;
    }).sort(function (a, b) { return String(a.savedAt || '') < String(b.savedAt || '') ? 1 : -1; });
  };

  /** "CR-2481", "Release R25.3", "Incident INC-123" or "". */
  model.linkText = function (configDoc, a) {
    var l = (a && a.link) || {};
    if (l.kind === 'cr') { return l.id; }
    if (l.kind === 'release') { var r = model.get(configDoc, 'releases', l.id); return 'Release ' + (r ? r.name : l.id); }
    if (l.kind === 'incident') { return 'Incident ' + l.id; }
    return '';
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
      return { m: m, lineage: lin, status: model.status(m, master, configDoc), domainName: dom ? dom.name : '', text: text };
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
  /* ------------------------------------------------------------------ */
  /* When will a change show on the portal? (FR-16; US-24)                */
  /* ------------------------------------------------------------------ */

  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function two(n) { return n < 10 ? '0' + n : '' + n; }

  /** "Mon 15 Dec, 06:00" in the viewer's local time. */
  model.whenText = function (d) {
    return DAY_NAMES[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ', ' + two(d.getHours()) + ':' + two(d.getMinutes());
  };

  /**
   * The next run of a job at or after `from` (a Date, local time), or null
   * when the job has no schedule. Daily: the listed times on the listed days
   * (0 = Sunday). Interval: every n minutes counted from midnight.
   */
  model.nextRun = function (schedule, from) {
    var s = schedule || {};
    if (s.type === 'interval' && s.minutes > 0) {
      var mid = new Date(from.getFullYear(), from.getMonth(), from.getDate());
      var mins = Math.ceil((from - mid) / 60000 / s.minutes) * s.minutes;
      return new Date(mid.getTime() + mins * 60000);
    }
    if (s.type !== 'daily' || !(s.times || []).length || !(s.days || []).length) { return null; }
    var times = s.times.slice().sort();
    for (var d = 0; d <= 7; d++) {
      var day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d);
      if (s.days.indexOf(day.getDay()) === -1) { continue; }
      for (var i = 0; i < times.length; i++) {
        var hm = times[i].split(':');
        var at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hm[0]), Number(hm[1]));
        if (at >= from) { return at; }
      }
    }
    return null;
  };

  /**
   * When a change made in the source application at `at` (Date) shows on each
   * portal screen of the mapping (FR-16): the DWH sync, then the next run of
   * the extraction job(s) on the path, then the portal. A portal screen whose
   * extraction tables are set in the Screen registry waits only for the jobs
   * that load those tables; otherwise for every job of the mapping (exact:
   * false). A job without a schedule is named instead of guessed (US-24 AC-4).
   */
  model.whenShows = function (m, master, configDoc, at) {
    var sync = model.settings(configDoc).syncMinutes;
    var dwhAt = new Date(at.getTime() + sync * 60000);
    var ext = (m.ext || []).filter(filled);
    var jobs = {};
    ext.forEach(function (r) {
      if (!r.job || jobs[r.job]) { return; }
      var j = model.get(configDoc, 'jobs', r.job);
      var run = j ? model.nextRun(j.schedule, dwhAt) : null;
      jobs[r.job] = { id: r.job, name: j ? j.name : r.job, known: !!j, schedule: j ? model.scheduleText(j.schedule) : 'not in the jobs register', runAt: run };
    });
    var byScreen = {};
    (m.portalFields || []).forEach(function (fid) {
      var f = model.get(master, 'screenFields', fid);
      var sid = f ? f.screen : '?';
      byScreen[sid] = byScreen[sid] || [];
      byScreen[sid].push(f ? f.label : fid);
    });
    var screens = Object.keys(byScreen).sort().map(function (sid) {
      var scr = model.get(master, 'screens', sid);
      var tables = (scr && scr.extTables) || [];
      var mine = ext.filter(function (r) { return tables.indexOf(r.table) !== -1; });
      var exact = mine.length > 0;
      var ids = [];
      var rows = exact ? mine : ext;
      var noJob = rows.some(function (r) { return !r.job; });
      rows.forEach(function (r) { if (r.job && ids.indexOf(r.job) === -1) { ids.push(r.job); } });
      var list = ids.map(function (id) { return jobs[id]; });
      var missing = list.filter(function (j) { return !j.runAt; }).map(function (j) { return j.name; });
      var latest = null;
      list.forEach(function (j) { if (j.runAt && (!latest || j.runAt > latest)) { latest = j.runAt; } });
      return { screen: sid, screenName: scr ? scr.name : sid, fields: byScreen[sid], jobs: list.map(function (j) { return j.name; }),
        exact: exact, missing: missing, noJob: noJob, showsAt: missing.length || noJob || !list.length ? null : latest };
    });
    var res = { at: at, sync: sync, dwhAt: dwhAt, jobs: Object.keys(jobs).map(function (k) { return jobs[k]; }), screens: screens,
      notExtracted: !!m.notExtracted || !ext.length };
    var when = model.whenText(at);
    if (!screens.length) { res.answer = 'This mapping is not shown on any portal screen.'; }
    else if (res.notExtracted) { res.answer = 'Not extracted yet: a change does not reach the portal.'; }
    else {
      var missing = [];
      screens.forEach(function (x) { x.missing.forEach(function (n) { if (missing.indexOf(n) === -1) { missing.push(n); } }); });
      var noJob = screens.some(function (x) { return x.noJob || !x.jobs.length; });
      if (missing.length) {
        res.answer = 'The time cannot be worked out: ' + missing.join(', ') + (missing.length > 1 ? ' have' : ' has') + ' no schedule in the jobs register.';
      } else if (noJob) {
        res.answer = 'The time cannot be worked out: an extraction row has no job. Add the job on the Extraction step.';
      } else {
        var parts = screens.map(function (x) { return x.screenName + ' from ' + model.whenText(x.showsAt) + ' (after ' + x.jobs.join(', ') + ')'; });
        res.answer = 'A change made ' + when + ' shows on ' + (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]) + '.';
      }
    }
    return res;
  };

  /* ------------------------------------------------------------------ */
  /* Export to Excel (FR-10, FR-32; US-06)                                */
  /* ------------------------------------------------------------------ */

  function colText(i) {
    var extra = i.usedAs === 'Join key' && i.joinsTo ? '= ' + i.joinsTo.name
      : i.usedAs === 'Filter' ? i.condition : i.usedAs || i.transform || '';
    var rule = i.rule && i.rule !== i.transform ? i.rule : '';
    return i.name + (extra || rule ? ' (' + [extra, rule].filter(Boolean).join(': ') + ')' : '');
  }
  function fieldText(i) { return (i.appName ? i.appName + ': ' : '') + i.name; }

  /** Search results as rows for Excel (US-06 AC-1): a header, then one row per mapping with one column per layer. */
  model.searchExport = function (entries) {
    var head = ['Mapping ID', 'Business field', 'Status', 'Domain', 'Last verified release', 'CR',
      'Source application screens', 'Application DB', 'DWH DB', 'Extraction', 'Portal screens'];
    return [head].concat(entries.map(function (e) {
      var l = e.lineage;
      return [e.m.id, e.m.field, e.status === 'Gap' ? 'Has gaps' : e.status, e.domainName, e.m.verifiedRelease || '', e.m.cr || '',
        l.sourceScreens.map(fieldText).join('; '), l.app.map(colText).join('; '), l.dwh.map(colText).join('; '),
        e.m.notExtracted ? 'Not extracted yet' : l.ext.map(colText).join('; '), l.portalScreens.map(fieldText).join('; ')];
    }));
  };

  /** The words of a browse row's status, as the screen shows them. */
  model.browseStatus = function (r) {
    var top = r.mappings[0] ? r.mappings[0].status : '';
    if (r.group === 'technical') { return 'Technical'; }
    if (r.group === 'notMapped') { return 'Not mapped'; }
    if (top === 'Needs re-check') { return 'Needs re-check'; }
    if (r.group === 'complete') { return 'Traced'; }
    if (r.group === 'gap') { return 'Has gaps'; }
    return top === 'Returned' ? 'Returned' : model.statusChip(top);
  };

  /** Browse rows (already filtered by the chip) as rows for Excel (US-06 AC-2). */
  model.browseExport = function (rows, source) {
    var maps = function (r) { return r.mappings.map(function (m) { return m.id + ' ' + m.field; }).join('; '); };
    if (source.kind === 'screens') {
      return [['#', 'Field', 'Kind', 'Status', 'Mappings']].concat(rows.map(function (r) {
        return [r.position == null ? '' : String(r.position), r.name, r.kind || '', model.browseStatus(r), maps(r)];
      }));
    }
    return [['Column', 'Data type', 'Key', 'Used as', 'Status', 'Mappings']].concat(rows.map(function (r) {
      return [r.name, r.type || '', r.key ? 'Y' : '', r.usedAs || '', model.browseStatus(r), maps(r)];
    }));
  };

  /* ------------------------------------------------------------------ */
  /* Browse every field and find what is not mapped (FR-32; US-25)        */
  /* ------------------------------------------------------------------ */

  /**
   * The sources of the Browse screen: the screens of each application (portals
   * first, as FR-32 lists them), then the three database layers.
   */
  model.browseSources = function (configDoc) {
    var apps = model.apps(configDoc);
    var ordered = apps.filter(function (a) { return a.role === 'portal'; }).concat(apps.filter(function (a) { return a.role !== 'portal'; }));
    return ordered.map(function (a) { return { id: 'app:' + a.id, kind: 'screens', app: a.id, label: a.name + ' screens' }; })
      .concat(model.LAYERS.map(function (l) { return { id: 'layer:' + l.id, kind: 'tables', layer: l.id, label: l.label }; }));
  };

  /** Mappings by screen field and by table column, built once per data version. */
  model.browseIndex = function (mapDoc, master, configDoc) {
    var byField = {}, byColumn = {};
    function add(map, key, m) {
      map[key] = map[key] || [];
      if (map[key].indexOf(m) === -1) { map[key].push(m); }
    }
    model.list(mapDoc, 'mappings').forEach(function (m) {
      [].concat(m.appFields || [], m.portalFields || []).forEach(function (f) { add(byField, f, m); });
      refs(m).forEach(function (r) {
        if (r.table && r.column) { add(byColumn, r.table + '|' + r.column, m); }
        if (r.joinsTo && r.joinsTo.table && r.joinsTo.column) { add(byColumn, r.joinsTo.table + '|' + r.joinsTo.column, m); }
      });
    });
    return { byField: byField, byColumn: byColumn, master: master, config: configDoc || null };
  };

  var STATUS_RANK = { Complete: 6, 'Needs re-check': 5, Gap: 4, 'In review': 3, Returned: 2, Draft: 2, Requested: 1 };
  // Needs re-check is still traced end to end; its own badge says it has to be checked (FR-34).
  var BROWSE_GROUP = { Complete: 'complete', 'Needs re-check': 'complete', Gap: 'gap', 'In review': 'progress', Returned: 'progress', Draft: 'progress', Requested: 'progress' };

  /** Browse status chips (FR-32): Not mapped and Technical among them. */
  model.BROWSE_CHIPS = [
    { id: 'all', label: 'All' }, { id: 'complete', label: 'Traced end to end' }, { id: 'gap', label: 'Has gaps' },
    { id: 'progress', label: 'In progress' }, { id: 'notMapped', label: 'Not mapped' }, { id: 'technical', label: 'Technical' }
  ];

  /** One browse row: the mappings that use it and the status they give it. */
  function browseRow(base, list, technical, master, configDoc) {
    var maps = (list || []).map(function (m) { return { id: m.id, field: m.field, status: model.status(m, master, configDoc) }; })
      .sort(function (a, b) { return (STATUS_RANK[b.status] || 0) - (STATUS_RANK[a.status] || 0); });
    base.mappings = maps;
    base.group = technical ? 'technical' : !maps.length ? 'notMapped' : BROWSE_GROUP[maps[0].status] || 'progress';
    return base;
  }

  function browseCounts(rows) {
    var c = { all: rows.length, complete: 0, gap: 0, progress: 0, notMapped: 0, technical: 0 };
    rows.forEach(function (r) { c[r.group] += 1; });
    var counted = c.all - c.technical;
    c.counted = counted;
    c.tracedPct = counted ? Math.round(100 * c.complete / counted) : 0;
    return c;
  }

  /** The rows of one screen or table: every field or column with its status (FR-32). */
  model.browseRows = function (index, master, source, itemId) {
    if (source.kind === 'screens') {
      return model.fieldsOf(master, itemId).map(function (f) {
        return browseRow({ id: f.id, name: f.label, position: f.position, kind: f.kind, usedAs: f.kind }, index.byField[f.id], f.kind === 'Technical', master, index.config);
      });
    }
    var t = model.get(master, 'tables', itemId);
    return ((t && t.columns) || []).filter(function (c) { return !c.retired; }).map(function (c) {
      var list = index.byColumn[t.id + '|' + c.id];
      var used = [];
      (list || []).forEach(function (m) {
        refs(m).forEach(function (r) {
          var u = r.table === t.id && r.column === c.id ? (r.usedAs || (t.layer === 'APP_DB' ? 'Value shown' : '')) :
            r.joinsTo && r.joinsTo.table === t.id && r.joinsTo.column === c.id ? 'Join key' : '';
          if (u && used.indexOf(u) === -1) { used.push(u); }
        });
      });
      return browseRow({ id: c.id, name: c.name, type: c.type, key: !!c.key, usedAs: used.join(', ') }, list, !!c.technical, master, index.config);
    });
  };

  /** Counts of a list of rows: per chip, and "% traced end to end" (Technical not counted). */
  model.browseCounts = browseCounts;

  /**
   * The left list of the Browse screen: the screens of an application (sorted by
   * menu path) or the live tables of a layer, each with "n fields · m not mapped"
   * and the share traced end to end.
   */
  model.browseItems = function (index, master, source) {
    var items = source.kind === 'screens'
      ? model.list(master, 'screens').filter(function (x) { return x.app === source.app; }).map(function (x) {
        return { id: x.id, name: x.name, path: x.navPath || [] };
      })
      : model.list(master, 'tables').filter(function (t) { return t.layer === source.layer && !t.retired; }).map(function (t) {
        return { id: t.id, name: model.tableName(t), path: [] };
      });
    items.forEach(function (it) { it.counts = browseCounts(model.browseRows(index, master, source, it.id)); });
    return items.sort(function (a, b) {
      var x = a.path.concat(a.name).join(' › ').toLowerCase(), y = b.path.concat(b.name).join(' › ').toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
  };

  /**
   * The wizard's working copy for "Map it" (FR-32): a new mapping with the
   * chosen screen field or column already filled, and the step to open.
   */
  model.prefillMapping = function (master, source, itemId, rowId) {
    var m = model.newMapping();
    if (source.kind === 'screens') {
      var f = model.get(master, 'screenFields', rowId);
      var scr = f ? model.get(master, 'screens', f.screen) : null;
      m.screens = [{ app: scr ? scr.app : source.app, screen: itemId, field: rowId }];
      return { m: m, step: 4 };
    }
    if (source.layer === 'APP_DB') { m.app[0].table = itemId; m.app[0].column = rowId; return { m: m, step: 2 }; }
    if (source.layer === 'DWH') { m.dwh[0].table = itemId; m.dwh[0].column = rowId; return { m: m, step: 2 }; }
    m.ext[0].table = itemId; m.ext[0].column = rowId;
    return { m: m, step: 3 };
  };

  /* ------------------------------------------------------------------ */
  /* Versions: history and compare (FR-17, FR-40; US-27)                  */
  /* ------------------------------------------------------------------ */

  /*
   * Since 11 Dec 2026 every history entry keeps the content of its version,
   * as small as it can: `changes` (only the parts that differ from the version
   * before; null means removed) when the version before can be rebuilt, else
   * the whole `content`. Versions approved before that keep nothing: they are
   * listed, but cannot be compared. Versions are never removed: approve and
   * mark verified only add entries.
   */

  /** The content of a mapping version: what a reviewer approves. */
  model.snapshot = function (m) {
    var out = {};
    model.CONTENT_KEYS.forEach(function (k) { if (m[k] !== undefined) { out[k] = clone(m[k]); } });
    return out;
  };

  /** The content of every history entry, rebuilt in order (null where nothing was kept). */
  model.historyContents = function (history) {
    var cur = null;
    return (history || []).map(function (h) {
      if (h.content) { cur = clone(h.content); }
      else if (h.changes && cur) {
        cur = clone(cur);
        Object.keys(h.changes).forEach(function (k) { if (h.changes[k] === null) { delete cur[k]; } else { cur[k] = clone(h.changes[k]); } });
      } else { cur = null; }
      return cur;
    });
  };

  /**
   * What a new history entry keeps (FR-40): the changes from the live record
   * `m` when its version can be rebuilt from the history, else all of `r`.
   */
  model.versionStore = function (m, r) {
    var before = model.snapshot(m), after = model.snapshot(r);
    var rebuilt = model.historyContents(m.history || []);
    if (!rebuilt.length || !rebuilt[rebuilt.length - 1]) { return { content: after }; }
    var ch = {};
    model.CONTENT_KEYS.forEach(function (k) {
      if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { ch[k] = after[k] === undefined ? null : clone(after[k]); }
    });
    return { changes: ch };
  };

  /**
   * The history of `r`, the new version of the live mapping `m`, with
   * `entry` added. When the history has no entry for the live version (a
   * mapping approved before 11 Dec 2026), that version is written first with
   * its content, so it can be compared from now on.
   */
  model.historyWith = function (m, r, entry) {
    var h = (m.history || []).slice();
    var cur = m.version || 1;
    var rebuilt = model.historyContents(h);
    var at = -1;
    h.forEach(function (x, i) { if (x.version === cur) { at = i; } });
    if (model.isLive(m) && at === -1) {
      h.push({ version: cur, approvedBy: m.approvedBy || '', approvedAt: m.approvedAt || '', submittedBy: m.submittedBy || '',
        submittedAt: m.submittedAt || '', content: model.snapshot(m), backfilled: true });
      h.sort(function (a, b) { return a.version - b.version; });
    } else if (model.isLive(m) && !rebuilt[at]) {
      // an entry written before 11 Dec 2026 (who and when only): add its content, the live record (Codex, PR 24)
      h[at] = Object.assign({}, h[at], { content: model.snapshot(m), backfilled: true });
    }
    var base = Object.assign({}, m, { history: h });
    return h.concat([Object.assign(entry, model.versionStore(base, r))]);
  };

  /**
   * The versions of a mapping, newest first (US-27 AC-2): { version, at, by,
   * approvedBy, verifiedFor, content (or null), summary }. The live version is
   * always there, from the record itself when its history entry is missing.
   */
  model.versions = function (m, master, configDoc) {
    if (!m || !model.isLive(m)) { return []; }
    var contents = model.historyContents(m.history || []);
    var list = (m.history || []).map(function (h, i) {
      return { version: h.version, at: h.approvedAt || h.verifiedAt || '', by: h.submittedBy || h.approvedBy || h.verifiedBy || '',
        approvedBy: h.approvedBy || '', verifiedFor: h.verifiedFor || '', verifiedBy: h.verifiedBy || '', content: contents[i] };
    });
    var cur = m.version || 1;
    var mine = list.filter(function (v) { return v.version === cur; })[0];
    if (!mine) {
      list.push({ version: cur, at: m.verifiedAt && (!m.approvedAt || m.verifiedAt > m.approvedAt) ? m.verifiedAt : m.approvedAt || m.updatedAt || '',
        by: m.submittedBy || m.approvedBy || '', approvedBy: m.approvedBy || '', verifiedFor: '', verifiedBy: '', content: model.snapshot(m) });
    } else if (!mine.content) {
      mine.content = model.snapshot(m);   // the live record is this version
    }
    list.sort(function (a, b) { return a.version - b.version; });
    var prev = null;
    list.forEach(function (v, i) {
      if (v.verifiedFor) { v.summary = 'Marked verified for ' + v.verifiedFor; }
      else if (!v.content) { v.summary = 'Approved (content not kept: approved before version history was stored)'; }
      else if (i === 0) { v.summary = 'First version'; }
      else if (!prev) { v.summary = 'Approved'; }
      else {
        var ch = model.versionDiff(prev, v.content, master, configDoc).map(function (d) { return d.label; });
        v.summary = ch.length ? 'Changed ' + ch.join(', ') : 'Approved with no change to the content';
      }
      if (v.content) { prev = v.content; }
    });
    return list.reverse();
  };

  /**
   * Every difference between two contents (US-27 AC-1): the rows of the
   * review's diff, plus the parts it does not show (tags, Requested only,
   * join targets, extraction jobs), so no change is missed (Codex, PR 24).
   */
  model.versionDiff = function (a, b, master, configDoc) {
    var rows = model.diff(a, b, master, configDoc).filter(function (d) { return d.changed; })
      .map(function (d) { return { label: d.label, before: d.current, after: d.proposed }; });
    function jobName(id) { var j = model.get(configDoc, 'jobs', id); return j ? j.name : id; }
    var extra = [
      ['Tags', function (m) { return (m.tags || []).join(', '); }],
      ['Requested only', function (m) { return m.requestedOnly ? 'Yes' : 'No'; }],
      ['Join targets', function (m) {
        return (m.app || []).filter(function (r) { return r.joinsTo && (r.joinsTo.table || r.joinsTo.column); }).map(function (r) {
          return (model.refName(master, r.table, r.column) || r.table + '.' + r.column) + ' = ' +
            (model.refName(master, r.joinsTo.table, r.joinsTo.column) || r.joinsTo.table + '.' + r.joinsTo.column);
        }).join('; ');
      }],
      ['Extraction jobs', function (m) { return (m.ext || []).filter(filled).map(function (r) { return r.job ? jobName(r.job) : '(no job)'; }).join('; '); }]
    ];
    extra.forEach(function (p) {
      var x = p[1](a), y = p[1](b);
      if (x !== y) { rows.push({ label: p[0], before: x, after: y }); }
    });
    var shown = model.snapshot(a), next = model.snapshot(b);
    if (!rows.length && JSON.stringify(shown) !== JSON.stringify(next)) {
      rows.push({ label: 'Other details', before: 'as before', after: 'changed' });   // never "the same" when it is not
    }
    return rows;
  };

  /**
   * Compare two versions (US-27 AC-1): only the parts that differ, before (the
   * older) and after. Null when either version has no content kept.
   */
  model.compareVersions = function (m, a, b, master, configDoc) {
    var vs = model.versions(m, master, configDoc);
    var lo = Math.min(a, b), hi = Math.max(a, b);
    var x = vs.filter(function (v) { return v.version === lo; })[0], y = vs.filter(function (v) { return v.version === hi; })[0];
    if (!x || !y || !x.content || !y.content) { return null; }
    return model.versionDiff(x.content, y.content, master, configDoc);
  };

  /* ------------------------------------------------------------------ */
  /* Coverage dashboard (FR-33; US-26)                                    */
  /* ------------------------------------------------------------------ */

  /** What a mapping with status Gap is missing, in the words of the layers (US-26 AC-2). */
  model.gapParts = function (m, master) {
    var out = [];
    if (!model.valueSources(m).some(filled)) { out.push('Application DB'); }
    if (!filled((m.dwh || [])[0])) { out.push('DWH'); }
    if (m.notExtracted) { out.push('Extraction (not extracted yet)'); }
    else if (!(m.ext || []).some(filled)) { out.push('Extraction'); }
    if (!((m.appFields || []).length + (m.portalFields || []).length)) { out.push('Screens'); }
    if (usesRetired(master, m)) { out.push('points at a retired column'); }
    return out;
  };

  /** The dashboard's four groups of mapping status (FR-33 stacked bar). */
  model.DASH_GROUPS = [
    { id: 'complete', label: 'Complete' }, { id: 'gap', label: 'Has gaps' },
    { id: 'recheck', label: 'Needs re-check' }, { id: 'progress', label: 'Draft / review' }
  ];
  function dashGroup(status) {
    return status === 'Complete' ? 'complete' : status === 'Gap' ? 'gap' : status === 'Needs re-check' ? 'recheck' : 'progress';
  }

  /**
   * Recent activity (US-26 AC-4): the last `limit` changes, newest first, as
   * { at, who, text, link }. Mappings added or approved by one person at the
   * same moment (an import) are one line.
   */
  model.activity = function (mapDoc, master, configDoc, limit) {
    var ev = [];
    var batchTimes = {};
    [mapDoc, master].forEach(function (d) {
      model.list(d, 'imports').forEach(function (b) {
        var n = (b.counts && b.counts.rows) || 0;
        ev.push({ at: b.submittedAt, who: b.submittedBy, text: 'imported ' + n + ' row' + (n === 1 ? '' : 's') + ' (' + b.id + ')', link: null });
        batchTimes[b.submittedBy + '|' + b.submittedAt] = true;
        if (b.workflow === 'approved' && b.approvedAt) {
          ev.push({ at: b.approvedAt, who: b.approvedBy, text: 'approved import ' + b.id, link: null, batch: true });
          batchTimes[b.approvedBy + '|' + b.approvedAt] = true;
        }
      });
    });
    var groups = {};
    function mapEvent(at, who, verb, m, name) {
      if (!at) { return; }
      var k = who + '|' + at + '|' + verb;
      if (batchTimes[who + '|' + at]) { return; }   // already one line for the import
      if (!groups[k]) { groups[k] = { at: at, who: who, verb: verb, maps: [], names: [] }; }
      groups[k].maps.push(m);
      groups[k].names.push(name || m.field);
    }
    model.list(mapDoc, 'mappings').forEach(function (m) {
      // each event carries the name the mapping had then, not a pending rename
      var hist = m.history || [];
      var conts = model.historyContents(hist);
      var first = conts.filter(function (c) { return c && c.field; })[0];
      mapEvent(m.createdAt, m.createdBy || '', 'added {x}', m, first ? first.field : m.field);
      var seen = {};
      seen[m.createdAt] = true;
      function sent(at, who, name) {
        if (at && !seen[at]) { mapEvent(at, who || '', 'sent {x} for review', m, name); seen[at] = true; }
      }
      hist.forEach(function (h, i) {
        var name = conts[i] && conts[i].field ? conts[i].field : m.field;
        sent(h.submittedAt, h.submittedBy, name);
        if (h.approvedAt) { mapEvent(h.approvedAt, h.approvedBy || '', 'approved {x}', m, name); seen[h.approvedAt] = true; }
        if (h.verifiedAt) { mapEvent(h.verifiedAt, h.verifiedBy || '', 'marked {x} verified' + (h.verifiedFor ? ' for ' + h.verifiedFor : ''), m, name); seen[h.verifiedAt] = true; }
      });
      // a submission stays in the list after it is approved or returned
      sent(m.submittedAt, m.submittedBy, m.field);
      if (m.pending) { sent(m.pending.submittedAt, m.pending.submittedBy, m.pending.field || m.field); }
      if (m.updatedAt && !seen[m.updatedAt]) { mapEvent(m.updatedAt, m.updatedBy || '', 'changed {x}', m, m.field); }
    });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      var one = g.maps.length === 1;
      ev.push({ at: g.at, who: g.who, link: one ? g.maps[0].id : null,
        text: g.verb.replace('{x}', one ? g.names[0] : g.maps.length + ' mappings') });
    });
    model.releases(configDoc).forEach(function (r) {
      if (r.status !== 'Live' || !r.liveAt) { return; }
      var n = model.list(mapDoc, 'mappings').filter(function (m) {
        // only mappings that show Needs re-check (a Gap stays a Gap)
        return model.status(m, master, configDoc) === 'Needs re-check' &&
          model.recheck(m, master, configDoc).some(function (x) { return x.release.id === r.id; });
      }).length;
      ev.push({ at: r.liveAt, who: r.liveBy || '', link: null,
        text: 'took ' + r.name + ' live' + (n ? ' · ' + n + ' mapping' + (n === 1 ? '' : 's') + ' still need' + (n === 1 ? 's' : '') + ' re-check' : '') });
    });
    return ev.filter(function (e) { return e.at; })
      .sort(function (a, b) { return String(a.at) < String(b.at) ? 1 : String(a.at) > String(b.at) ? -1 : 0; })
      .slice(0, limit || 10);
  };

  /**
   * Everything the coverage dashboard shows (FR-33; US-26): key figures, the
   * mappings of each domain by status group with their open gaps, the portal
   * fields traced against the field inventory (Technical fields not counted)
   * per portal screen, and recent activity. `now` is a Date, for "this month".
   */
  model.dashboard = function (mapDoc, master, configDoc, now) {
    var maps = model.list(mapDoc, 'mappings');
    var month = now.getFullYear() + '-' + (now.getMonth() < 9 ? '0' : '') + (now.getMonth() + 1);
    var res = {
      release: model.settings(configDoc).currentRelease,
      mappings: maps.length,
      newThisMonth: maps.filter(function (m) {
        var d = m.createdAt ? new Date(m.createdAt) : null;
        return d && !isNaN(d) && (d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1)) === month;
      }).length,
      counts: { complete: 0, gap: 0, recheck: 0, progress: 0 }
    };
    var byDomain = {};
    model.list(configDoc, 'domains').forEach(function (d) {
      byDomain[d.id] = { id: d.id, name: d.name, complete: 0, gap: 0, recheck: 0, progress: 0, total: 0, gaps: [] };
    });
    maps.forEach(function (m) {
      var st = model.status(m, master, configDoc);
      var g = dashGroup(st);
      res.counts[g] += 1;
      var key = byDomain[m.domain] ? m.domain : '';
      if (!byDomain[key]) { byDomain[key] = { id: '', name: 'No domain', complete: 0, gap: 0, recheck: 0, progress: 0, total: 0, gaps: [] }; }
      var d = byDomain[key];
      d[g] += 1; d.total += 1;
      if (st === 'Gap') { d.gaps.push({ id: m.id, field: m.field, missing: model.gapParts(m, master) }); }
    });
    res.domains = Object.keys(byDomain).map(function (k) { return byDomain[k]; }).filter(function (d) { return d.id || d.total; })
      .map(function (d) {
        d.pct = d.total ? Math.round(100 * d.complete / d.total) : 0;
        d.gaps.sort(function (a, b) { return lower(a.field) < lower(b.field) ? -1 : 1; });
        return d;
      })
      .sort(function (a, b) { return !a.id ? 1 : !b.id ? -1 : lower(a.name) < lower(b.name) ? -1 : 1; });
    var index = model.browseIndex(mapDoc, master, configDoc);
    var portal = { counted: 0, traced: 0, notMapped: 0 };
    res.screens = [];
    model.browseSources(configDoc).forEach(function (src) {
      if (src.kind !== 'screens' || (model.apps(configDoc).filter(function (a) { return a.id === src.app; })[0] || {}).role !== 'portal') { return; }
      model.browseItems(index, master, src).forEach(function (it) {
        var c = it.counts;
        portal.counted += c.counted; portal.traced += c.complete; portal.notMapped += c.notMapped;
        res.screens.push({ id: it.id, source: src.id, name: it.name, path: it.path, traced: c.complete, counted: c.counted, notMapped: c.notMapped });
      });
    });
    portal.pct = portal.counted ? Math.round(100 * portal.traced / portal.counted) : 0;
    res.portal = portal;
    res.activity = model.activity(mapDoc, master, configDoc, 10);
    return res;
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = model;
  }
}(typeof window !== 'undefined' ? window : globalThis));
