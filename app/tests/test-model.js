/*
 * tests/test-model.js — TEST ONLY. Unit tests of dmh-model.js against the PRD
 * (FR-1 to FR-5, FR-19, FR-20, FR-34, FR-38, FR-41) and the acceptance criteria of US-01 to US-04,
 * US-08 to US-12 and US-28.
 * Run: node tests/test-model.js
 */
'use strict';

var path = require('path');
var model = require(path.join(__dirname, '..', 'dmh-model.js'));

var passed = 0;
var failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS  ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL  ' + name + '\n      ' + e.message);
  }
}

function eq(actual, expected, what) {
  var a = JSON.stringify(actual);
  var b = JSON.stringify(expected);
  if (a !== b) { throw new Error((what ? what + ': ' : '') + 'expected ' + b + ', got ' + a); }
}
function ok(cond, what) { if (!cond) { throw new Error(what || 'expected true'); } }

function doc(collections) { return { schema: 1, collections: collections || {} }; }

/* A small master file and one mapping (MAP-009 of the design canvas). */
var COMMITMENT = { id: 'T-APP-APP_A.COMMITMENT', rev: 1, layer: 'APP_DB', schema: 'APP_A', name: 'COMMITMENT',
  columns: [{ id: 'C-AMOUNT', name: 'AMOUNT', type: 'DECIMAL(18,2)' }, { id: 'C-COMMITID', name: 'COMMITMENT_ID', type: 'NUMBER(12)', key: true }] };
var CALL = { id: 'T-APP-APP_A.CAPITAL_CALL', rev: 1, layer: 'APP_DB', schema: 'APP_A', name: 'CAPITAL_CALL',
  columns: [{ id: 'C-CALLED', name: 'CALLED_AMT', type: 'DECIMAL(18,2)' }, { id: 'C-CALLCID', name: 'COMMITMENT_ID', type: 'NUMBER(12)' },
    { id: 'C-STATUS', name: 'STATUS', type: 'VARCHAR(20)' }] };
var EXT = { id: 'T-EXT-EXT.COMMITMENT_FACT', rev: 1, layer: 'EXTRACT', schema: 'EXT', name: 'COMMITMENT_FACT', columns: [] };
var MASTER = doc({
  tables: [COMMITMENT, CALL, EXT],
  screens: [{ id: 'DWA-COM-01', rev: 1, app: 'DWA_PORTAL', name: 'Commitment summary', navPath: ['Investors', 'Commitments'] }],
  screenFields: [
    { id: 'DWA-COM-01-F01', rev: 1, screen: 'DWA-COM-01', label: 'Investor', kind: 'Column', position: 1 },
    { id: 'DWA-COM-01-F02', rev: 1, screen: 'DWA-COM-01', label: 'Unfunded amount', kind: 'Column', position: 2 },
    { id: 'DWA-COM-01-F03', rev: 1, screen: 'DWA-COM-01', label: 'Row id', kind: 'Technical', position: 3 }
  ]
});
var MAPS = doc({ mappings: [{
  id: 'MAP-009', field: 'Unfunded commitment',
  app: [{ table: COMMITMENT.id, column: 'C-AMOUNT', usedAs: 'Calc input' },
    { table: CALL.id, column: 'C-CALLED', usedAs: 'Calc input' },
    { table: CALL.id, column: 'C-CALLCID', usedAs: 'Join key', joinsTo: { table: COMMITMENT.id, column: 'C-COMMITID' } },
    { table: CALL.id, column: 'C-STATUS', usedAs: 'Filter', condition: "<> 'CANCELLED'" }],
  dwh: [], ext: [], portalFields: ['DWA-COM-01-F02']
}] });

/* ---------------- US-28 · record-level merge (FR-38) ---------------- */

test('US-28 AC-1 Two people saving different records: both kept', function () {
  var base = doc({ screens: [{ id: 'A', rev: 1, name: 'a' }, { id: 'B', rev: 1, name: 'b' }] });
  var afterFirst = model.applyChanges(base, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'a2' }, baseRev: 1 }], 'Ann').doc;
  var second = model.applyChanges(afterFirst, [{ coll: 'screens', id: 'B', op: 'put', record: { id: 'B', name: 'b2' }, baseRev: 1 }], 'Ben');
  eq(second.conflicts.length, 0, 'no conflict');
  eq(model.get(second.doc, 'screens', 'A').name, 'a2');
  eq(model.get(second.doc, 'screens', 'B').name, 'b2');
  eq(model.get(second.doc, 'screens', 'B').rev, 2, 'rev counts up');
  eq(model.get(second.doc, 'screens', 'A').updatedBy, 'Ann');
});

test('US-28 AC-2 Two people changing the same record: the second gets a conflict and nothing is applied', function () {
  var base = doc({ screens: [{ id: 'A', rev: 1, name: 'a' }] });
  var first = model.applyChanges(base, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'Ann' }, baseRev: 1 }], 'Ann').doc;
  var r = model.applyChanges(first, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'Ben' }, baseRev: 1 }], 'Ben');
  eq(r.conflicts.length, 1);
  eq(r.conflicts[0].theirs.name, 'Ann', 'their version is shown');
  eq(model.get(r.doc, 'screens', 'A').name, 'Ann', 'mine not applied');
});

test('US-28 AC-2 Keep mine (force) overwrites; the same change by both is not a conflict', function () {
  var cur = doc({ screens: [{ id: 'A', rev: 2, name: 'Ann' }] });
  var r = model.applyChanges(cur, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'Ben' }, baseRev: 1, force: true }]);
  var got = model.get(r.doc, 'screens', 'A');
  eq([got.name, got.rev], ['Ben', 3]);
  var same = model.applyChanges(cur, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'Ann' }, baseRev: 1 }]);
  eq(same.conflicts.length, 0);
});

test('US-28 New record created twice with the same id is a conflict; deleting a deleted record is not', function () {
  var cur = doc({ screens: [{ id: 'A', rev: 1, name: 'first' }] });
  eq(model.applyChanges(cur, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'second' }, baseRev: 0 }]).conflicts.length, 1);
  eq(model.applyChanges(doc(), [{ coll: 'screens', id: 'A', op: 'delete', baseRev: 1 }]).conflicts.length, 0);
  ok(!model.applyChanges(cur, [{ coll: 'screens', id: 'A', op: 'delete', baseRev: 1 }]).doc.collections.screens.length, 'deleted');
});

test('US-28 applyChanges never changes its input', function () {
  var base = doc({ screens: [{ id: 'A', rev: 1, name: 'a' }] });
  var before = JSON.stringify(base);
  model.applyChanges(base, [{ coll: 'screens', id: 'A', op: 'put', record: { id: 'A', name: 'x' }, baseRev: 1 }]);
  eq(JSON.stringify(base), before);
  eq(model.normalise(null), model.emptyDoc(), 'missing file reads as empty');
});

/* ---------------- US-01 · tables and columns ---------------- */

test('US-01 AC-1 A table gets a stable ID from layer, schema and name', function () {
  eq(model.tableId('APP_DB', 'app_a', 'Commitment'), 'T-APP-APP_A.COMMITMENT');
  eq(model.tableId('EXTRACT', '', 'x'), 'T-EXT-X');
  eq(model.checkTable(doc(), { id: 'T', layer: 'APP_DB', schema: 'APP_A', name: 'COMMITMENT', columns: [{ name: 'AMOUNT', type: 'DECIMAL(18,2)' }] }), {});
});

test('US-01 AC-2 The same table twice in a layer is refused; another layer is fine', function () {
  var e = model.checkTable(MASTER, { id: 'new', layer: 'APP_DB', schema: 'app_a', name: 'commitment', columns: [] });
  ok(/Already registered/.test(e.name), JSON.stringify(e));
  eq(model.checkTable(MASTER, { id: 'new', layer: 'DWH', schema: 'APP_A', name: 'COMMITMENT', columns: [] }), {});
});

test('US-01 Column names unique in a table; names and data types checked', function () {
  var e = model.checkTable(doc(), { id: 'T', layer: 'DWH', name: 'T1', columns: [{ name: 'A', type: 'DATE' }, { name: 'a', type: 'DATE' }, { name: '1X', type: 'DECIMEL(18,2)' }] });
  ok(/twice/.test(e['columns.1.name']), 'duplicate');
  ok(e['columns.2.name'] && /DECIMEL/.test(e['columns.2.type']), 'bad name and type');
});

test('US-01 Data types are recognised with size and scale', function () {
  eq(model.parseType('decimal(18, 2)'), { base: 'DECIMAL', family: 'number', size: 18, scale: 2, text: 'DECIMAL(18, 2)' });
  eq(model.parseType('VARCHAR2(50 CHAR)').size, 50);
  eq(model.parseType('NVARCHAR(MAX)').size, Infinity);
  eq(model.parseType('TIMESTAMP(6) WITH TIME ZONE').family, 'date');
  eq(model.parseType('DECIMEL(18,2)'), null);
  eq(model.parseType('DECIMAL(2,5)'), null, 'scale above precision');
});

test('US-01 AC-3/AC-4 Mappings use columns by ID, as value, join key or filter', function () {
  eq(model.mappingsUsingColumn(MAPS, CALL.id, 'C-CALLCID').length, 1, 'join key');
  eq(model.mappingsUsingColumn(MAPS, COMMITMENT.id, 'C-COMMITID').length, 1, 'other side of the join');
  eq(model.mappingsUsingColumn(MAPS, CALL.id, 'C-STATUS').length, 1, 'filter');
  eq(model.mappingsUsingColumn(MAPS, EXT.id, 'C-X').length, 0);
  eq(model.mappingsUsingTable(MAPS, CALL.id).length, 1);
  eq(model.mappingsUsingTable(MAPS, EXT.id).length, 0);
});

/* ---------------- US-02 / US-03 · screens and fields ---------------- */

test('US-02 AC-2 Application, path, name and ID are required; no empty menu level', function () {
  var e = model.checkScreen(doc(), { id: '', app: '', name: '', navPath: [] }, true);
  eq(Object.keys(e).sort(), ['app', 'id', 'name', 'navPath']);
  ok(model.checkScreen(doc(), { id: 'S1', app: 'APP_A', name: 'n', navPath: ['A', ' '] }, true).navPath, 'empty level');
  eq(model.checkScreen(doc(), { id: 'APPA-INV-03', app: 'APP_A', name: 'Commitments tab', navPath: ['Investors', 'Investor profile', 'Commitments'] }, true), {});
});

test('US-02 AC-3 A screen ID can be registered once (case ignored)', function () {
  ok(/already registered/.test(model.checkScreen(MASTER, { id: 'dwa-com-01', app: 'APP_A', name: 'n', navPath: ['a'] }, true).id));
  eq(model.checkScreen(MASTER, { id: 'DWA-COM-01', app: 'DWA_PORTAL', name: 'n', navPath: ['a'] }, false), {}, 'editing itself');
  ok(model.checkScreen(doc(), { id: 'has space', app: 'APP_A', name: 'n', navPath: ['a'] }, true).id, 'no spaces');
});

test('US-02 AC-4 Screenshot: PNG or JPG up to 2 MB', function () {
  eq(model.checkImage({ type: 'image/png', size: 1024 }), null);
  eq(model.checkImage({ type: 'image/jpeg', size: 2 * 1024 * 1024 }), null);
  eq(model.checkImage({ type: 'image/png', size: 3 * 1024 * 1024 }), 'PNG or JPG up to 2 MB');
  eq(model.checkImage({ type: 'application/pdf', size: 10 }), 'PNG or JPG up to 2 MB');
  eq(model.screenshotName('APPA-INV-03', 'image/jpeg'), 'dmh-scr-APPA-INV-03.jpg');
});

test('US-03 AC-1 Fields get the next number and an ID per screen; labels unique per screen', function () {
  eq(model.fieldId(MASTER, 'DWA-COM-01'), 'DWA-COM-01-F04');
  eq(model.nextPosition(MASTER, 'DWA-COM-01'), 4);
  eq(model.fieldId(MASTER, 'NEW'), 'NEW-F01');
  ok(model.checkField(MASTER, { screen: 'DWA-COM-01', label: 'investor', kind: 'Column' }).label, 'duplicate label');
  eq(model.checkField(MASTER, { screen: 'OTHER', label: 'Investor', kind: 'Column' }), {});
  ok(model.checkField(MASTER, { screen: 'X', label: 'a', kind: 'Button' }).kind, 'unknown kind');
});

test('US-03 AC-3 Technical fields are listed but not counted; "n fields · m not mapped"', function () {
  eq(model.fieldsOf(MASTER, 'DWA-COM-01').length, 3);
  eq(model.screenCounts(MASTER, MAPS, 'DWA-COM-01'), { fields: 2, notMapped: 1 });
});

test('US-03 AC-4 A field used by a mapping is found', function () {
  eq(model.mappingsUsingField(MAPS, 'DWA-COM-01-F02').map(function (m) { return m.id; }), ['MAP-009']);
  eq(model.mappingsUsingField(MAPS, 'DWA-COM-01-F01').length, 0);
});

/* ---------------- US-04 · admin settings ---------------- */

var CONFIG = doc({
  settings: [{ id: 'main', rev: 1, admins: ['Shripathi Raman'], governance: ['Data Governance', 'Gov Two'], syncMinutes: 5 }],
  domains: [{ id: 'D-INV', rev: 1, name: 'Investor', owner: 'A. Rossi', reviewers: ['A. Rossi', 'J. Weber'] },
    { id: 'D-VAL', rev: 1, name: 'Valuation', owner: 'M. Lee', reviewers: ['M. Lee'] }],
  jobs: [{ id: 'J1', rev: 1, name: 'JOB_EXT_INV_SNAP', schedule: { type: 'daily', times: ['07:00'], days: [1, 2, 3, 4, 5] }, loads: ['T-EXT-EXT.INVESTOR_SNAP'] },
    { id: 'J2', rev: 1, name: 'JOB_EXT_COMMIT', schedule: { type: 'daily', times: ['06:00'], days: [1, 2, 3, 4, 5] }, loads: [EXT.id] }]
});

test('US-04 AC-1 Reviewers of a domain are its reviewers, minus the submitter', function () {
  eq(model.reviewersFor(CONFIG, 'D-INV', 'Priya'), { reviewers: ['A. Rossi', 'J. Weber'], via: 'domain' });
  eq(model.reviewersFor(CONFIG, 'D-INV', 'a. rossi'), { reviewers: ['J. Weber'], via: 'domain' });
});

test('US-04 AC-2 A domain\'s only reviewer submitting goes to data governance', function () {
  eq(model.reviewersFor(CONFIG, 'D-VAL', 'M. Lee'), { reviewers: ['Data Governance', 'Gov Two'], via: 'governance' });
});

test('US-04 AC-3 Jobs that load the target table are offered first', function () {
  eq(model.jobsFor(CONFIG, EXT.id).map(function (j) { return j.name; }), ['JOB_EXT_COMMIT', 'JOB_EXT_INV_SNAP']);
  eq(model.scheduleText(CONFIG.collections.jobs[1].schedule), '06:00 Mon-Fri');
  eq(model.scheduleText({ type: 'interval', minutes: 15 }), 'every 15 min');
});

test('US-04 AC-4 Sync interval defaults to 5 and follows the setting', function () {
  eq(model.settings(doc()).syncMinutes, 5);
  var c = doc({ settings: [{ id: 'main', rev: 2, syncMinutes: 10 }] });
  eq(model.settings(c).syncMinutes, 10);
});

test('US-04 AC-5 Admins: named admins only; nobody named yet = everyone who may edit', function () {
  ok(model.isAdmin(CONFIG, 'shripathi raman'));
  ok(!model.isAdmin(CONFIG, 'Priya'));
  ok(model.isAdmin(doc(), 'Priya'), 'bootstrap');
});

test('US-04 Domain and job checks', function () {
  ok(/exists/.test(model.checkDomain(CONFIG, { name: 'investor', owner: 'x', reviewers: ['y'] }).name));
  ok(model.checkDomain(CONFIG, { name: 'Fund', owner: '', reviewers: [] }).reviewers);
  eq(model.checkDomain(CONFIG, { name: 'Fund', owner: 'x', reviewers: ['y'] }), {});
  ok(model.checkJob(CONFIG, { name: 'J', schedule: { type: 'daily', times: ['6:00'], days: [1] }, loads: ['t'] }).schedule, 'hh:mm');
  ok(model.checkJob(CONFIG, { name: 'J', schedule: { type: 'daily', times: ['06:00'], days: [] }, loads: ['t'] }).schedule, 'days');
  ok(model.checkJob(CONFIG, { name: 'J', schedule: { type: 'none' }, loads: [] }).loads, 'loads');
  eq(model.checkJob(CONFIG, { name: 'J', schedule: { type: 'none' }, loads: ['t'] }), {}, 'schedule may be unknown');
});

/* ---------------- US-08 to US-12 · mapping wizard (FR-19, FR-20, FR-34) ---------------- */

var DWHT = { id: 'T-DWH-DWH.COMMITMENT', rev: 1, layer: 'DWH', schema: 'DWH', name: 'COMMITMENT',
  columns: [{ id: 'C-DUNF', name: 'UNFUNDED_AMT', type: 'DECIMAL(18,2)' }, { id: 'C-DNAME', name: 'NAME', type: 'VARCHAR(50)' }] };
var EXT2 = { id: 'T-EXT-EXT.FACT2', rev: 1, layer: 'EXTRACT', schema: 'EXT', name: 'FACT2',
  columns: [{ id: 'C-E15', name: 'UNFUNDED', type: 'DECIMAL(15,2)' }, { id: 'C-E18', name: 'UNF18', type: 'DECIMAL(18,2)', retired: true },
    { id: 'C-EOK', name: 'UNFUNDED_AMT', type: 'DECIMAL(18,2)' }] };
var WM = doc({ tables: [COMMITMENT, CALL, DWHT, EXT2], screens: MASTER.collections.screens.concat([{ id: 'APPA-INV-03', rev: 1, app: 'APP_A', name: 'Investor', navPath: ['Inv'] }]),
  screenFields: MASTER.collections.screenFields.concat([{ id: 'APPA-INV-03-F01', rev: 1, screen: 'APPA-INV-03', label: 'Unfunded', kind: 'Read-only', position: 1 }]) });
function W() { return { master: WM, mappings: MAPS, config: CONFIG }; }
function full() {
  var m = model.newMapping();
  m.field = 'Net unfunded'; m.domain = 'D-INV';
  m.app = [{ table: COMMITMENT.id, column: 'C-AMOUNT', usedAs: 'Value shown' }];
  m.dwh = [{ table: DWHT.id, column: 'C-DUNF', transform: 'Direct copy', rule: '' }];
  m.ext = [{ table: EXT2.id, column: 'C-EOK', rule: 'Direct copy', job: 'J2' }];
  m.screens = [{ app: 'DWA_PORTAL', screen: 'DWA-COM-01', field: 'DWA-COM-01-F02' }, { app: 'APP_A', screen: 'APPA-INV-03', field: 'APPA-INV-03-F01' }];
  m.reviewers = ['A. Rossi'];
  return m;
}

test('US-08 AC-1 Step 1: name and domain required', function () {
  var e = model.checkStep(1, model.newMapping(), W());
  ok(e.field && e.domain, JSON.stringify(e));
});

test('US-08 AC-2 Duplicate name (any case, extra spaces) names the existing mapping', function () {
  var m = full(); m.field = '  unfunded   COMMITMENT ';
  eq(model.checkStep(1, m, W()).field, 'A mapping called Unfunded commitment already exists');
  eq(model.duplicateOf(MAPS, 'Unfunded commitment', 'MAP-009'), null, 'not a duplicate of itself');
});

test('US-08 AC-4 A CR needs a target release', function () {
  var m = full(); m.cr = 'CR-2481';
  ok(model.checkStep(1, m, W()).targetRelease);
  m.targetRelease = 'R25.2';
  eq(model.checkStep(1, m, W()), {});
});

test('US-08 AC-3 Requested only: steps 2 and 3 optional, status Requested', function () {
  var m = model.newMapping(); m.field = 'X'; m.domain = 'D-INV'; m.requestedOnly = true;
  eq(model.checkStep(2, m, W()), {}, 'step 2');
  eq(model.checkStep(3, m, W()), {}, 'step 3');
  m.workflow = 'requested';
  eq(model.status(m, WM), 'Requested');
  var n = model.newMapping(); n.field = 'X'; n.domain = 'D-INV';
  ok(Object.keys(model.checkStep(2, n, W())).length, 'not optional without it');
});

test('US-09 AC-3 More than one source needs a calculation rule', function () {
  var m = full();
  m.app.push({ table: CALL.id, column: 'C-CALLED', usedAs: 'Calc input' });
  eq(model.checkStep(2, m, W())['dwh.0.rule'], 'Calculation required when there is more than one source');
  m.dwh[0].rule = 'AMOUNT - SUM(CALLED_AMT)';
  eq(model.checkStep(2, m, W()), {});
});

test('US-09 AC-4/5 Join key needs the other column; filter needs a condition; both found by usage', function () {
  var m = full();
  m.app.push({ table: CALL.id, column: 'C-CALLCID', usedAs: 'Join key', joinsTo: { table: COMMITMENT.id, column: '' } });
  m.app.push({ table: CALL.id, column: 'C-STATUS', usedAs: 'Filter', condition: '' });
  var e = model.checkStep(2, m, W());
  ok(e['app.1.joinsTo'] && e['app.2.condition'], JSON.stringify(e));
  m.app[1].joinsTo.column = 'C-COMMITID'; m.app[2].condition = "<> 'CANCELLED'";
  eq(model.checkStep(2, m, W()), {});
  var rec = model.toRecord(m, WM); rec.id = 'MAP-010';
  var maps = doc({ mappings: [rec] });
  eq(model.mappingsUsingColumn(maps, COMMITMENT.id, 'C-COMMITID').length, 1, 'found on the joined-to column');
  eq(model.mappingsUsingColumn(maps, CALL.id, 'C-CALLCID').length, 1, 'found on the join column');
  eq(model.mappingsUsingColumn(maps, CALL.id, 'C-STATUS').length, 1, 'found on the filter column');
});

test('US-10 AC-1/3 Extraction: rows need table, column and job; "not extracted" skips them', function () {
  var m = full(); m.ext = [{ table: EXT2.id, column: 'C-E15', rule: '', job: '' }];
  ok(model.checkStep(3, m, W())['ext.0.job'], 'job');
  m.notExtracted = true;
  eq(model.checkStep(3, m, W()), {});
  eq(model.toRecord(m, WM).ext, [], 'rows dropped');
});

test('US-10 AC-3 / FR-34 Approved: Complete when every layer is filled, Gap when not extracted or retired', function () {
  var rec = model.toRecord(full(), WM); rec.workflow = 'approved';
  eq(model.status(rec, WM), 'Complete');
  var gap = model.clone(rec); gap.notExtracted = true; gap.ext = [];
  eq(model.status(gap, WM), 'Gap');
  var ret = model.clone(rec); ret.ext = [{ table: EXT2.id, column: 'C-E18', rule: '', job: 'J2' }];
  eq(model.status(ret, WM), 'Gap', 'retired column');
  eq(model.status({ workflow: 'review' }, WM), 'In review');
  eq(model.status({ workflow: 'returned' }, WM), 'Returned');
  eq(model.status({}, WM), 'Draft');
});

test('US-11 Screens become appFields and portalFields, and back', function () {
  var rec = model.toRecord(full(), WM);
  eq(rec.portalFields, ['DWA-COM-01-F02']);
  eq(rec.appFields, ['APPA-INV-03-F01']);
  ok(rec.screens === undefined, 'working rows not saved');
  var w = model.toWorking(rec, WM);
  eq(w.screens, [{ app: 'APP_A', screen: 'APPA-INV-03', field: 'APPA-INV-03-F01' }, { app: 'DWA_PORTAL', screen: 'DWA-COM-01', field: 'DWA-COM-01-F02' }]);
  ok(model.checkStep(4, { screens: [{ app: 'APP_A', screen: 'APPA-INV-03', field: '' }] }, W())['screens.0.field'], 'field needed');
});

test('US-12 AC-1 Checks: all pass for a complete mapping', function () {
  var c = model.reviewChecks(model.toRecord(full(), WM), W());
  eq(c.map(function (x) { return x.level; }), ['ok', 'ok', 'ok', 'ok'], JSON.stringify(c));
});

test('US-12 AC-1 Checks: duplicate, missing layers, type mismatch, no "Used as"', function () {
  var m = full(); m.field = 'Unfunded commitment';
  m.ext = [{ table: EXT2.id, column: 'C-E15' }];
  m.screens = [];
  m.app.push({ table: CALL.id, column: 'C-CALLED', usedAs: '' });
  var c = model.reviewChecks(model.toRecord(m, WM), W());
  function find(k) { return c.filter(function (x) { return x.check === k; })[0]; }
  eq(find('duplicate').level, 'error');
  ok(find('layers').level === 'warn' && /Screens/.test(find('layers').text), find('layers').text);
  ok(find('types').level === 'warn' && /DECIMAL\(18,2\) → DECIMAL\(15,2\)/.test(find('types').text), find('types').text);
  eq(find('usedAs').level, 'error');
});

test('FR-24 Type mismatch rules', function () {
  var p = model.parseType;
  eq(model.typeMismatch(p('VARCHAR(20)'), p('VARCHAR(50)')), '');
  ok(model.typeMismatch(p('VARCHAR(50)'), p('VARCHAR(20)')));
  ok(model.typeMismatch(p('NUMBER(12)'), p('VARCHAR(20)')));
  ok(model.typeMismatch(p('DECIMAL(18,4)'), p('DECIMAL(18,2)')));
});

test('US-12 Mapping IDs count up from the highest', function () {
  eq(model.nextMappingId(MAPS), 'MAP-010');
  eq(model.nextMappingId(doc()), 'MAP-001');
  eq(model.nextMappingId(MAPS, function (id) { return id === 'MAP-010'; }), 'MAP-011');
  ok(model.checkStep(5, { reviewers: [] }, W()).reviewers, 'reviewer required');
});

/* ---------------- Configurable applications (Screen registry) ---------------- */

test('Apps: defaults until saved; stored list replaces them, sources first', function () {
  eq(model.apps(doc()).map(function (a) { return a.id; }), ['APP_A', 'DWA_PORTAL']);
  var cfg = doc({ apps: [{ id: 'MUREX', name: 'Murex', role: 'portal' }, { id: 'CRM', name: 'CRM', role: 'source' }, { id: 'BI', name: 'BI', role: 'portal' }] });
  eq(model.apps(cfg).map(function (a) { return a.id; }), ['CRM', 'BI', 'MUREX']);
  eq(model.app(cfg, 'APP_A'), null, 'defaults gone once saved');
  ok(model.checkScreen(doc(), { id: 'S1', app: 'APP_A', name: 'n', navPath: ['a'] }, true, cfg).app, 'unknown app');
  eq(model.checkScreen(doc(), { id: 'S1', app: 'CRM', name: 'n', navPath: ['a'] }, true, cfg), {});
});

test('Apps: name unique, role required, ID from the name', function () {
  ok(/exists/.test(model.checkApp(doc(), { name: 'application a', role: 'source' }).name));
  ok(model.checkApp(doc(), { name: 'X', role: '' }).role);
  eq(model.checkApp(doc(), { id: 'APP_A', name: 'Application A', role: 'source' }), {}, 'itself');
  eq(model.appId(doc(), 'Murex front-office'), 'MUREX_FRONT_OFFICE');
  eq(model.appId(doc(), 'App A'), 'APP_A_2', 'taken id');
});

test('Apps: a mapping sorts screen fields by the role of their application', function () {
  var cfg = doc({ apps: [{ id: 'CRM', name: 'CRM', role: 'source' }, { id: 'BI', name: 'BI', role: 'portal' }] });
  var mm = doc({ screens: [{ id: 'S-CRM', app: 'CRM' }, { id: 'S-BI', app: 'BI' }],
    screenFields: [{ id: 'S-CRM-F01', screen: 'S-CRM' }, { id: 'S-BI-F01', screen: 'S-BI' }] });
  var m = model.newMapping();
  m.screens = [{ app: 'BI', screen: 'S-BI', field: 'S-BI-F01' }, { app: 'CRM', screen: 'S-CRM', field: 'S-CRM-F01' }];
  var r = model.toRecord(m, mm, cfg);
  eq(r.appFields, ['S-CRM-F01']);
  eq(r.portalFields, ['S-BI-F01']);
  eq(model.toWorking(r, mm, cfg).screens.map(function (x) { return x.app; }), ['CRM', 'BI']);
  eq(model.defaultScreenApp(cfg), 'BI', 'new rows start on a portal');
});

/* ---------------- US-05 / US-07 · search and lineage ---------------- */

test('US-07 Lineage of MAP-009: five columns and the summary line', function () {
  var m = model.clone(MAPS.collections.mappings[0]);
  m.dwh = [{ table: DWHT.id, column: 'C-DUNF', transform: 'Derived / calculated', rule: 'AMOUNT - SUM(CALLED_AMT)' }];
  m.ext = [{ table: EXT2.id, column: 'C-EOK', rule: 'Direct copy', job: 'J2' }, { table: EXT2.id, column: 'C-E15', rule: 'ROUND', job: 'J2' }];
  m.appFields = ['APPA-INV-03-F01'];
  var l = model.lineage(m, WM, CONFIG);
  eq([l.sourceScreens.length, l.app.length, l.dwh.length, l.ext.length, l.portalScreens.length], [1, 4, 1, 2, 1]);
  eq(l.summary, '1 source screen → 2 sources + 1 join key + 1 filter → 1 DWH column → 2 extraction columns → 1 portal screen');
  ok(l.derived, 'derived: two sources');
  eq(l.app[2].joinsTo.name, 'APP_A.COMMITMENT.COMMITMENT_ID');
  eq(l.ext[1].type, 'DECIMAL(15,2)');
  eq(l.portalScreens[0].name, 'Commitment summary › Unfunded amount');
});

test('US-05 Search: every word, any layer, layer filter, domain and status chips', function () {
  var maps = doc({ mappings: MAPS.collections.mappings.concat([
    { id: 'MAP-020', field: 'Fund NAV', domain: 'D-VAL', workflow: 'returned', app: [{ table: COMMITMENT.id, column: 'C-AMOUNT', usedAs: 'Value shown' }] }]) });
  var idx = model.searchIndex(maps, WM, CONFIG);
  function ids(o) { return model.search(idx, o).rows.map(function (e) { return e.m.id; }); }
  eq(ids({ q: 'commitment_id' }), ['MAP-009'], 'join key column');
  eq(ids({ q: 'COMMITMENT_ID' , layer: 'dwh' }), [], 'not in DWH');
  eq(ids({ q: 'unfunded dwa-com-01' }), ['MAP-009'], 'field name and screen ID');
  eq(ids({ q: 'amount' }), ['MAP-020', 'MAP-009'], 'sorted by field name');
  var r = model.search(idx, { q: 'amount', domain: 'D-VAL' });
  eq(r.rows.length, 1);
  eq(r.counts.Draft, 1, 'returned counts as Draft');
  eq(ids({ q: 'amount', status: 'Draft' }), ['MAP-020', 'MAP-009'], 'both drafts');
});

test('US-05 AC-6 Search index and a query over 2,000 mappings take well under a second', function () {
  var base = MAPS.collections.mappings[0];
  var list = [];
  for (var i = 0; i < 2000; i++) { var m = model.clone(base); m.id = 'MAP-' + (5000 + i); m.field = 'Field ' + i; list.push(m); }
  var t0 = Date.now();
  var idx = model.searchIndex(doc({ mappings: list }), WM, CONFIG);
  var t1 = Date.now();
  var r = model.search(idx, { q: 'field 1999' });
  var t2 = Date.now();
  eq(r.rows.length, 1);
  ok(t1 - t0 < 1000 && t2 - t1 < 100, 'index ' + (t1 - t0) + ' ms, query ' + (t2 - t1) + ' ms');
});

test('Pending change: the live version stays, the proposed view overlays it, approve publishes it', function () {
  var live = { id: 'MAP-1', rev: 3, field: 'A', domain: 'D-INV', description: 'old', workflow: 'approved', version: 2,
    approvedBy: 'X', submittedBy: 'S', reviewers: ['X'], app: [], dwh: [], ext: [], appFields: [], portalFields: [] };
  var draft = model.clone(live); draft.description = 'new'; draft.workflow = 'review'; draft.submittedBy = 'Me'; draft.reviewers = ['R'];
  var r = model.withPending(live, draft);
  eq(r.description, 'old', 'live kept');
  eq(r.workflow, 'approved');
  eq(r.pending.description, 'new');
  var p = model.proposed(r);
  ok(p.isChange && p.description === 'new' && p.workflow === 'review' && p.submittedBy === 'Me', 'proposed view');
  ok(!model.canEdit(r), 'not editable while in review');
  eq(model.canDecide(CONFIG, r, 'Me').ok, false, 'four eyes');
  var d = model.diff(r, p, WM, CONFIG).filter(function (x) { return x.changed; }).map(function (x) { return x.label; });
  eq(d, ['Description']);
  var a = model.approve(r, 'R', '2026-12-09T10:00:00Z');
  ok(!a.pending && a.description === 'new' && a.version === 3 && a.approvedBy === 'R' && a.workflow === 'approved', 'approved');
  eq(a.history.map(function (h) { return h.version; }), [2, 3], 'the old live version is written down first (FR-40)');
  eq(r.description, 'old', 'approve does not change its input');
});

test('Return needs a comment and keeps the live version; withdraw and discard', function () {
  var live = { id: 'MAP-1', field: 'A', workflow: 'approved', version: 1, description: 'old' };
  var r = model.withPending(live, { field: 'A', description: 'new', workflow: 'review', submittedBy: 'S' });
  eq(model.returnWith(r, 'R', '  ', 'now'), null, 'empty comment refused');
  var back = model.returnWith(r, 'R', 'Fix it', 'now');
  ok(back.pending.workflow === 'returned' && back.pending.reviewComment.text === 'Fix it' && back.workflow === 'approved', 'returned');
  ok(model.canEdit(back), 'editable again');
  eq(model.withdraw(r).pending.workflow, 'draft');
  ok(!model.withoutPending(r).pending, 'discarded');
  var fresh = { id: 'MAP-2', workflow: 'review', submittedBy: 'S' };
  eq(model.withdraw(fresh).workflow, 'draft', 'a new mapping is withdrawn on the record');
});

test('FR-21 to FR-24 Impact: join key found and marked, direction, change type keeps the same mappings', function () {
  var objs = model.impactObjects(WM, CONFIG);
  var start = model.matchObjects('CAPITAL_CALL.COMMITMENT_ID', objs);
  eq(start.length, 1, 'TABLE.COLUMN matched');
  var r = model.impact(MAPS, WM, CONFIG, { objects: start, change: 'type' });
  eq(r.direction, 'Downstream');
  eq(r.rows.map(function (x) { return x.m.id; }), ['MAP-009']);
  eq(r.rows[0].via[0].how, 'via join key');
  var r2 = model.impact(MAPS, WM, CONFIG, { objects: start, change: 'rename' });
  eq(r2.rows.length, r.rows.length, 'same mappings for another type of change');
  ok(r2.change.verb !== r.change.verb, 'other wording');
  eq(model.matchObjects('NO_SUCH.COLUMN', objs).length, 0);
  var none = model.impact(MAPS, WM, CONFIG, { objects: model.matchObjects('COMMITMENT.CURRENCY', objs).slice(0, 1) });
  ok(none.nothing || none.rows.length === 0, 'nothing depends on an unused column');
  var scr = objs.filter(function (o) { return o.kind === 'screen' && o.screen === 'DWA-COM-01'; });
  eq(model.impactDirection(scr), 'Upstream');
});

test('US-20 Impact: a new type on the start column is compared with the next layer; checklist CSV', function () {
  var objs = model.impactObjects(WM, CONFIG);
  var m = model.clone(MAPS.collections.mappings[0]);
  m.app = [{ table: CALL.id, column: 'C-CALLED', usedAs: 'Value shown' }];
  m.dwh = [{ table: DWHT.id, column: DWHT.columns[0].id, transform: 'Direct copy' }];
  var maps = doc({ mappings: [m] });
  var start = objs.filter(function (o) { return o.kind === 'column' && o.table === CALL.id && o.column === 'C-CALLED'; });
  var r = model.impact(maps, WM, CONFIG, { objects: start, change: 'type', newType: 'VARCHAR(5)' });
  ok(r.rows[0].dev[0].changing, 'start column marked');
  ok(/different kinds of data/.test(r.rows[0].dev[0].mismatch), r.rows[0].dev[0].mismatch);
  eq(r.mismatchCount, 1);
  ok(/^What,Name,Why,Done\r\n/.test(model.checklistCsv(r)), 'CSV header');
});

var imp = require(path.join(__dirname, '..', 'dmh-import-model.js'));

test('FR-28 to FR-31 Import: CSV quotes and semicolons, row checks, fix, batch, approve', function () {
  eq(imp.parseCsv('a;b\n"x;1";"he said ""hi"""\n'), [['a', 'b'], ['x;1', 'he said "hi"']]);
  eq(imp.parseCsv('﻿a,b\r\n1,"2\n3"\r\n'), [['a', 'b'], ['1', '2\n3']]);
  var head = 'Business field,Domain,Layer,Table or screen ID,Column or field label,Used as';
  var rows = imp.rowsOf('mappings', imp.parseCsv(head + '\nNew one,Investor,Application DB,app_a.capital_call,CALLED_AMT,Value shown\nX,Nope,Application DB,A,B,Value shown\n')).rows;
  var ctx = { master: WM, config: CONFIG, mappings: MAPS, update: false };
  var c = imp.check('mappings', rows, ctx);
  eq([c.valid, c.warn, c.error], [0, 1, 1]);
  ok(/Domain Nope/.test(rows[1].reason), rows[1].reason);
  imp.applyFix('mappings', rows[0], ctx);
  eq(rows[0].level, 'valid');
  var b = imp.batch('mappings', rows, ctx, { id: imp.nextBatchId([MAPS, WM]), file: 'f.csv', user: 'S', now: 'n' });
  eq(b.id, 'IMP-001');
  eq([b.counts.importable, b.counts.leftOut, b.counts.newItems], [1, 1, 1]);
  var ch = imp.approveChanges(b, { mappings: MAPS, master: WM }, 'R', 't');
  eq(ch.map(function (x) { return x.coll; }), ['mappings', 'imports']);
  ok(ch[0].record.workflow === 'approved' && ch[0].record.version === 1 && ch[0].record.approvedBy === 'R', 'approved');
  eq(imp.canDecide(b, 'S').ok, false, 'four eyes');
  eq(imp.returnWith(b, 'R', ' ', 'n'), null, 'comment required');
  ok(imp.rowsOf('mappings', [['Wrong', 'Header']]).error, 'wrong template');
});

test('FR-32 Browse: every field with its status, Not mapped and Technical, % traced; Map it prefill', function () {
  var cfg = doc({});
  var srcs = model.browseSources(cfg);
  eq(srcs.map(function (x) { return x.id; }), ['app:DWA_PORTAL', 'app:APP_A', 'layer:APP_DB', 'layer:DWH', 'layer:EXTRACT'], 'portal screens first');
  var master = doc({
    screens: [{ id: 'S1', app: 'DWA_PORTAL', name: 'Commitments', navPath: ['Reports'] }],
    screenFields: [{ id: 'S1-F1', screen: 'S1', label: 'Mapped', kind: 'Column', position: 1 },
      { id: 'S1-F2', screen: 'S1', label: 'Gap', kind: 'Column', position: 2 },
      { id: 'S1-F3', screen: 'S1', label: 'Nobody', kind: 'Column', position: 3 },
      { id: 'S1-F4', screen: 'S1', label: 'Id', kind: 'Technical', position: 4 }],
    tables: [COMMITMENT]
  });
  var draft = { id: 'MAP-1', field: 'Gap field', workflow: 'draft', app: [], dwh: [], ext: [], portalFields: ['S1-F2'] };
  var maps = doc({ mappings: [draft] });
  var idx = model.browseIndex(maps, master);
  var rows = model.browseRows(idx, master, srcs[0], 'S1');
  eq(rows.map(function (r) { return r.group; }), ['notMapped', 'progress', 'notMapped', 'technical']);
  var c = model.browseCounts(rows);
  eq([c.counted, c.notMapped, c.technical, c.tracedPct], [3, 2, 1, 0]);
  var items = model.browseItems(idx, master, srcs[0]);
  eq([items[0].id, items[0].counts.notMapped], ['S1', 2]);
  var p = model.prefillMapping(master, srcs[0], 'S1', 'S1-F3');
  eq([p.step, p.m.screens], [4, [{ app: 'DWA_PORTAL', screen: 'S1', field: 'S1-F3' }]]);
  var t = model.prefillMapping(master, srcs[3], 'T-DWH-X', 'C-1');
  eq([t.step, t.m.dwh[0].table, t.m.dwh[0].column], [2, 'T-DWH-X', 'C-1']);
  var cols = model.browseRows(idx, master, srcs[2], COMMITMENT.id);
  eq(cols.map(function (r) { return r.group; }), ['notMapped', 'notMapped']);
});

var X = require(path.join(__dirname, '..', 'dmh-xlsx.js'));
var zlib = require('zlib');
var pending = [];

/** A test that returns a promise; counted when it settles. */
function testAsync(name, fn) {
  pending.push(Promise.resolve().then(fn).then(function () { passed++; console.log('PASS  ' + name); },
    function (e) { failed++; console.log('FAIL  ' + name + '\n      ' + e.message); }));
}

test('xlsx: column letters, CRC-32', function () {
  eq([X.colName(0), X.colName(25), X.colName(26), X.colName(701), X.colName(702)], ['A', 'Z', 'AA', 'ZZ', 'AAA']);
  eq([X.colIndex('A'), X.colIndex('AA'), X.colIndex('AAA')], [0, 26, 702]);
  eq(X.crc32(new TextEncoder().encode('123456789')).toString(16), 'cbf43926');
});

testAsync('FR-29 Excel template: drop-downs from the registers, example row, and it reads back', function () {
  var spec = imp.templateSpec('mappings', WM, CONFIG);
  eq(spec.rows.length, 2, 'header and example, no comment row');
  var lists = imp.templateLists('mappings', WM, CONFIG);
  eq(lists.map(function (l) { return l.column; }), ['Domain', 'Layer', 'Table or screen ID', 'Used as', 'Job']);
  ok(lists[2].values.indexOf('APP_A.COMMITMENT') !== -1, 'registered tables listed');
  var bytes = X.template(spec);
  var entries = X.unzipEntries(bytes);
  var sheet1 = new TextDecoder().decode(entries['xl/worksheets/sheet1.xml'].data);
  ok(/<dataValidation type="list"[^>]*sqref="B2:B5001"[^>]*><formula1>List_Domain<\/formula1>/.test(sheet1), 'Domain drop-down');
  ok(/sqref="J2:J5001"/.test(sheet1), 'Used as drop-down');
  return X.read(bytes, zlib.inflateRawSync).then(function (sheets) {
    eq(sheets.map(function (s) { return s.name; }), ['Mappings', 'Allowed values', 'How to fill']);
    eq(sheets[0].cells[0], spec.rows[0]);
    eq(sheets[1].cells[0][3], 'Used as');
    eq(sheets[1].cells.slice(1).map(function (r) { return r[3]; }).filter(Boolean), ['Value shown', 'Calc input', 'Join key', 'Filter']);
    eq(imp.pickSheet('mappings', sheets).sheet, 'Mappings');
  });
});

testAsync('FR-28 Excel upload: deflated parts, shared strings, numbers, gaps and blank rows', function () {
  var wb = '<workbook><sheets><sheet name="Read me" sheetId="1" r:id="rId1"/><sheet name="Fields" sheetId="2" r:id="rId2"/></sheets></workbook>';
  var rels = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>';
  var sst = '<sst><si><t>Screen ID</t></si><si><r><t>Field </t></r><r><t>label</t></r><rPh><t>x</t></rPh></si><si><t>Kind</t></si><si><t>Position</t></si>' +
    '<si><t>DWA-COM-01</t></si><si><t>A &amp; B</t></si></sst>';
  var s1 = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Notes only</t></is></c></row></sheetData></worksheet>';
  var s2 = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>' +
    '<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="D2"><v>3</v></c></row>' +
    '<row r="4"><c r="A4" t="s"><v>4</v></c><c r="D4"><v>0.30000000000000004</v></c><c r="C4" t="b"><v>1</v></c></row><row r="5"/></sheetData></worksheet>';
  function deflated(name, text) { var d = zlib.deflateRawSync(Buffer.from(text)); return { name: name, method: 8, data: d }; }
  // a ZIP with deflated entries: zip() stores, so patch the method by building entries by hand
  var files = [['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', rels], ['xl/sharedStrings.xml', sst],
    ['xl/worksheets/sheet1.xml', s1], ['xl/worksheets/sheet2.xml', s2]].map(function (f) { return deflated(f[0], f[1]); });
  var bytes = deflatedZip(files);
  return X.read(bytes, zlib.inflateRawSync).then(function (sheets) {
    var c = sheets[1].cells;
    eq([c.length, c[0], c[1], 2 in c, c[3]], [4, ['Screen ID', 'Field label', 'Kind', 'Position'], ['DWA-COM-01', 'A & B', '', '3'], false, ['DWA-COM-01', '', 'TRUE', '0.3']]);
    var picked = imp.pickSheet('fields', sheets);
    eq(picked.sheet, 'Fields', 'the sheet whose header fits');
    var rows = imp.rowsOf('fields', picked.cells).rows;
    eq(rows.map(function (r) { return r.line; }), [2, 4], 'blank rows skipped, Excel row numbers kept');
  });
});

test('FR-28 Rows far down an Excel sheet are read, and too many filled rows still hit the limit', function () {
  var row = function (r, v) { return '<row r="' + r + '"><c r="A' + r + '" t="inlineStr"><is><t>' + v + '</t></is></c></row>'; };
  var head = '<row r="1"><c r="A1" t="inlineStr"><is><t>Screen ID</t></is></c><c r="B1" t="inlineStr"><is><t>Field label</t></is></c></row>';
  var far = X.sheetCells('<sheetData>' + head + row(2, 'S1') + row(9000, 'S2') + row(1048576, 'S3') + '</sheetData>', []);
  eq(imp.rowsOf('fields', far).rows.map(function (r) { return r.line; }), [2, 9000, 1048576]);
  var many = [head];
  for (var r = 2; r <= 5003; r++) { many.push(row(r * 3, 'S')); }
  ok(/limit is 5000/.test(imp.rowsOf('fields', X.sheetCells('<sheetData>' + many.join('') + '</sheetData>', [])).error), 'over the limit');
  var withNotes = [head, row(2, '# note'), row(3, '# note'), row(4, '# note')];
  for (var n = 5; n < 5005; n++) { withNotes.push(row(n, 'S')); }
  eq(imp.rowsOf('fields', X.sheetCells('<sheetData>' + withNotes.join('') + '</sheetData>', [])).rows.length, 5000, 'comment rows do not use up the limit');
});

testAsync('FR-28 A part that unpacks to more than it says (zip bomb) is refused', function () {
  var bytes = deflatedZip([{ name: 'xl/workbook.xml', data: zlib.deflateRawSync(Buffer.from('<workbook/>')) }]);
  var asked = null;
  return X.read(bytes, function (d, limit) { asked = limit; return new Uint8Array(X.MAX_UNZIPPED + 1); }).then(function () { throw new Error('should fail'); },
    function (e) { eq([e.message, asked], ['The file is too big to open', X.MAX_UNZIPPED]); });
});

test('FR-28 A row number past Excel\'s last row is refused, not scanned', function () {
  var threw = null;
  try { X.sheetCells('<sheetData><row r="4294967295"><c r="A4294967295"><v>1</v></c></row></sheetData>', []); } catch (e) { threw = e.message; }
  ok(/row number Excel does not allow/.test(threw), threw);
});

test('FR-28 Cells far to the right (near column XFD) are not read', function () {
  var c = X.sheetCells('<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="XFD1"><v>1</v></c></row></sheetData>', []);
  eq(c[0], ['a']);
});

testAsync('FR-28 Once the size budget is spent, no further part is unpacked', function () {
  var parts = ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'];
  var crcAll = X.crc32(new Uint8Array(X.MAX_UNZIPPED));
  var bytes = deflatedZip(parts.map(function (n) { return { name: n, crc: crcAll, data: zlib.deflateRawSync(Buffer.from('<x/>')) }; }));
  var calls = 0;
  return X.read(bytes, function () { calls++; return new Uint8Array(calls === 1 ? X.MAX_UNZIPPED : 1); }).then(function () { throw new Error('should fail'); },
    function (e) { eq([calls, e.message], [1, 'The file is too big to open']); });
});

testAsync('FR-28 Parts are unpacked one at a time, each against what is left of the size budget', function () {
  var parts = ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'];
  var crc20 = X.crc32(new Uint8Array(20 * 1024 * 1024));
  var bytes = deflatedZip(parts.map(function (n) { return { name: n, crc: crc20, data: zlib.deflateRawSync(Buffer.from('<x/>')) }; }));
  var running = 0, most = 0, limits = [];
  return X.read(bytes, function (d, limit) {
    running++; most = Math.max(most, running); limits.push(limit);
    return new Promise(function (res) { setTimeout(function () { running--; res(new Uint8Array(20 * 1024 * 1024)); }, 5); });
  }).then(function () { throw new Error('should fail'); }, function (e) {
    eq([most, e.message], [1, 'The file is too big to open']);
    eq(limits, [X.MAX_UNZIPPED, X.MAX_UNZIPPED - 20 * 1024 * 1024, X.MAX_UNZIPPED - 40 * 1024 * 1024]);
  });
});

testAsync('FR-28 A part whose checksum does not match is refused as damaged', function () {
  var data = zlib.deflateRawSync(Buffer.from('<workbook/>'));
  var bytes = deflatedZip([{ name: 'xl/workbook.xml', crc: 12345, data: data }]);
  return X.read(bytes, zlib.inflateRawSync).then(function () { throw new Error('should fail'); },
    function (e) { ok(/damaged/.test(e.message), e.message); });
});

testAsync('FR-28 A browser without raw DEFLATE gets a message, not an uncaught error', function () {
  var bytes = deflatedZip([{ name: 'xl/workbook.xml', data: zlib.deflateRawSync(Buffer.from('<workbook/>')) }]);
  return X.read(bytes, function () { throw new Error(X.NO_INFLATE); }).then(function () { throw new Error('should fail'); },
    function (e) { eq(e.message, X.NO_INFLATE); });
});

test('FR-28 A file that is not a ZIP is refused with a message', function () {
  var threw = null;
  try { X.unzipEntries(new TextEncoder().encode('Business field,Domain\n')); } catch (e) { threw = e.message; }
  eq(threw, 'not a zip');
});

/* ---------------- US-22 / US-23 · releases, go live, re-check (FR-15, FR-34, FR-35) ---------------- */

function relFixture() {
  var rec = model.toRecord(full(), WM);
  rec.id = 'MAP-009'; rec.workflow = 'approved'; rec.version = 4; rec.approvedAt = '2026-11-01T10:00:00Z'; rec.verifiedRelease = 'R24.3';
  var other = model.clone(rec); other.id = 'MAP-020'; other.field = 'Called amount'; other.cr = 'CR-2481';
  var cfg = doc({
    settings: [{ id: 'main', admins: ['Admin'], changeManagers: ['Chris Change'], currentRelease: 'R25.1' }],
    releases: [{ id: 'REL-A', name: 'R25.1', goLive: '2026-10-01', status: 'Live', liveAt: '2026-10-01T08:00:00Z', crs: [], objects: [] },
      { id: 'REL-B', name: 'R25.2', goLive: '2027-01-12', status: 'Planned' }],
    crs: [{ id: 'CR-2481', key: 'CR-2481', title: 'Called amount precision', release: 'REL-B', objects: [] }]
  });
  return { rec: rec, other: other, cfg: cfg, maps: doc({ mappings: [rec, other] }) };
}

test('US-22 AC-1 Releases and CRs: checks, lookup any case, who may manage', function () {
  var f = relFixture();
  ok(model.checkRelease(f.cfg, { name: 'r25.2', goLive: '2027-02-01' }).name, 'duplicate name');
  ok(model.checkRelease(f.cfg, { name: 'R25.3', goLive: '12 Jan' }).goLive, 'date');
  eq(model.checkRelease(f.cfg, { name: 'R25.3', goLive: '2027-03-01' }), {});
  ok(model.checkCr(f.cfg, { key: 'cr-2481', release: 'REL-B' }, true).key, 'already registered');
  ok(model.checkCr(f.cfg, { key: 'CR 99', release: 'REL-B' }, true).key, 'bad key');
  ok(model.checkCr(f.cfg, { key: 'CR-2500', release: 'REL-A' }, true).release, 'live release refused');
  eq(model.checkCr(f.cfg, { key: 'CR-2500', release: 'REL-B' }, true), {});
  eq(model.crOf(f.cfg, 'cr-2481').key, 'CR-2481');
  eq(model.crs(f.cfg, 'REL-B').length, 1);
  ok(model.canManageReleases(f.cfg, 'chris change'), 'change manager');
  ok(!model.canManageReleases(f.cfg, 'Someone'), 'others not');
});

test('US-22 AC-2 A CR\'s objects: listed ones and those of mappings made for it', function () {
  var f = relFixture();
  var cr = model.crOf(f.cfg, 'CR-2481');
  eq(model.crMappings(f.maps, 'cr-2481').map(function (m) { return m.id; }), ['MAP-020']);
  var keys = model.crObjectKeys(cr, f.maps);
  ok(keys.length > 0 && keys.every(function (k) { return /^(column|field):/.test(k); }), JSON.stringify(keys));
  var listed = model.clone(cr); listed.objects = ['job:J2'];
  eq(model.crObjectKeys(listed, f.maps)[0], 'job:J2');
});

test('US-22 AC-3 Go live flags Complete mappings that touch the CR\'s objects, not the CR\'s own', function () {
  var f = relFixture();
  var rel = model.get(f.cfg, 'releases', 'REL-B');
  eq(model.status(f.rec, WM, f.cfg), 'Complete', 'before');
  var p = model.goLivePreview(rel, f.cfg, f.maps, WM);
  eq(p.crs, ['CR-2481']);
  eq(p.flagged.map(function (m) { return m.id; }), ['MAP-009'], 'MAP-020 was made for CR-2481');
  var live = model.goLive(rel, p, 'Chris Change', '2027-01-12T09:00:00Z');
  eq([live.status, live.liveBy, live.crs], ['Live', 'Chris Change', ['CR-2481']]);
  f.cfg.collections.releases[1] = live;
  eq(model.status(f.rec, WM, f.cfg), 'Needs re-check');
  eq(model.status(f.other, WM, f.cfg), 'Complete', 'own CR not flagged');
  eq(model.status(f.rec, WM), 'Complete', 'without the config re-check is not looked at');
  var re = model.recheck(f.rec, WM, f.cfg);
  eq(re.length, 1); eq(re[0].release.name, 'R25.2');
  // a later mapping change on the CR does not change what went live
  f.maps.collections.mappings[1].app = [];
  eq(model.status(f.rec, WM, f.cfg), 'Needs re-check', 'objects frozen at go live');
});

test('US-22 AC-4 Go live of a release whose CRs change nothing flags nothing', function () {
  var f = relFixture();
  f.cfg.collections.crs = [];
  var p = model.goLivePreview(model.get(f.cfg, 'releases', 'REL-B'), f.cfg, f.maps, WM);
  eq([p.objects.length, p.flagged.length], [0, 0]);
});

test('US-23 AC-1/2 Mark verified: a new version with who and when, status Complete again', function () {
  var f = relFixture();
  var rel = model.get(f.cfg, 'releases', 'REL-B');
  f.cfg.collections.releases[1] = model.goLive(rel, model.goLivePreview(rel, f.cfg, f.maps, WM), 'C', '2027-01-12T09:00:00Z');
  var v = model.markVerified(f.rec, 'R25.2', 'Bea Analyst', '2027-01-13T10:00:00Z');
  eq([v.version, v.verifiedRelease, v.verifiedBy], [5, 'R25.2', 'Bea Analyst']);
  eq(v.history[v.history.length - 1].verifiedFor, 'R25.2');
  eq(model.status(v, WM, f.cfg), 'Complete');
  // approved after go live also counts as checked
  var a = model.clone(f.rec); a.approvedAt = '2027-01-14T00:00:00Z';
  eq(model.status(a, WM, f.cfg), 'Complete');
  // a Gap stays Gap: re-check is only for complete mappings
  var g = model.clone(f.rec); g.notExtracted = true; g.ext = [];
  eq(model.status(g, WM, f.cfg), 'Gap');
});

test('FR-18 Approve records the current release as last verified', function () {
  var m = { id: 'MAP-1', workflow: 'review', submittedBy: 'A', field: 'x' };
  eq(model.approve(m, 'B', '2027-01-01T00:00:00Z', 'R25.2').verifiedRelease, 'R25.2');
  eq(model.approve(m, 'B', '2027-01-01T00:00:00Z').verifiedRelease, undefined);
});

/* ---------------- US-21 · saved impact analyses (FR-25, FR-35) ---------------- */

test('US-21 AC-1 Save checks: a name, an existing CR or release, an incident reference', function () {
  var f = relFixture();
  ok(model.checkAnalysis(f.cfg, { name: '' }).name, 'name');
  ok(model.checkAnalysis(f.cfg, { name: 'x', link: { kind: 'cr', id: 'CR-9999' } }).linkCr, 'unknown CR');
  ok(model.checkAnalysis(f.cfg, { name: 'x', link: { kind: 'release', id: 'REL-X' } }).linkRelease, 'unknown release');
  ok(model.checkAnalysis(f.cfg, { name: 'x', link: { kind: 'incident', id: ' ' } }).linkIncident, 'incident ref');
  eq(model.checkAnalysis(f.cfg, { name: 'x', link: { kind: 'cr', id: 'cr-2481' } }), {});
  eq(model.checkAnalysis(f.cfg, { name: 'x' }), {}, 'no link is fine');
});

test('US-21 AC-2 The saved result is a copy: later mapping changes do not change it', function () {
  var f = relFixture();
  var objs = model.impactObjects(WM, f.cfg).filter(function (o) { return o.key === 'column:' + COMMITMENT.id + '|C-AMOUNT'; });
  var res = model.impact(f.maps, WM, f.cfg, { objects: objs, change: 'type' });
  var snap = model.analysisSnapshot(res);
  ok(snap.rows.length === 2 && snap.change === 'type', JSON.stringify(snap.rows.map(function (r) { return r.m; })));
  ok(snap.rows.every(function (r) { return Object.keys(r.m).join() === 'id,field'; }), 'no whole mapping records');
  f.maps.collections.mappings[0].field = 'Renamed';
  f.maps.collections.mappings[0].app = [];
  ok(snap.rows.some(function (r) { return r.m.field === 'Net unfunded'; }), 'copy kept');
  eq(model.impact(f.maps, WM, f.cfg, { objects: objs, change: 'type' }).rows.length, 1, 're-run shows the current result');
});

test('US-21 / FR-35 An analysis saved for a CR adds its objects to the CR and to Go live', function () {
  var f = relFixture();
  f.maps.collections.mappings = [f.rec];           // no mapping made for CR-2481 now
  var cr = model.crOf(f.cfg, 'CR-2481');
  eq(model.crObjectKeys(cr, f.maps, f.cfg), []);
  var rel = model.get(f.cfg, 'releases', 'REL-B');
  eq(model.goLivePreview(rel, f.cfg, f.maps, WM).flagged.length, 0, 'nothing before');
  f.cfg.collections.analyses = [{ id: 'IA-1', name: 'Called amount precision', link: { kind: 'cr', id: 'CR-2481' }, objects: ['column:' + COMMITMENT.id + '|C-AMOUNT'], savedAt: '2026-12-11T09:00:00Z' }];
  eq(model.crObjectKeys(cr, f.maps, f.cfg), ['column:' + COMMITMENT.id + '|C-AMOUNT']);
  eq(model.goLivePreview(rel, f.cfg, f.maps, WM).flagged.map(function (m) { return m.id; }), ['MAP-009']);
  eq(model.analyses(f.cfg, { cr: 'cr-2481' }).length, 1);
  eq(model.linkText(f.cfg, f.cfg.collections.analyses[0]), 'CR-2481');
  // linked to the release itself
  f.cfg.collections.analyses[0].link = { kind: 'release', id: 'REL-B' };
  eq(model.linkText(f.cfg, f.cfg.collections.analyses[0]), 'Release R25.2');
  eq(model.goLivePreview(rel, f.cfg, f.maps, WM).flagged.length, 1, 'release link counts too');
});

/* ---------------- US-06 · export to Excel (FR-10, FR-32) ---------------- */

test('US-06 AC-1 Search export: a header and one row per result, one column per layer', function () {
  var cfg = doc({ domains: [{ id: 'D-INV', name: 'Investor' }] });
  var rec = model.toRecord(full(), WM); rec.id = 'MAP-030'; rec.workflow = 'approved'; rec.verifiedRelease = 'R25.2';
  var idx = model.searchIndex(doc({ mappings: [rec] }), WM, cfg);
  var rows = model.searchExport(idx);
  eq(rows[0], ['Mapping ID', 'Business field', 'Status', 'Domain', 'Last verified release', 'CR',
    'Source application screens', 'Application DB', 'DWH DB', 'Extraction', 'Portal screens']);
  eq(rows.length, 2);
  eq(rows[1].slice(0, 5), ['MAP-030', 'Net unfunded', 'Complete', 'Investor', 'R25.2']);
  ok(/APP_A\.COMMITMENT\.AMOUNT \(Value shown\)/.test(rows[1][7]), rows[1][7]);
  ok(/Commitment summary › Unfunded amount/.test(rows[1][10]), rows[1][10]);
});

test('US-06 AC-2 Browse export: only the rows given (the chip), with their status words', function () {
  var maps = doc({ mappings: [] });
  var idx = model.browseIndex(maps, MASTER, null);
  var src = { kind: 'screens', app: 'DWA_PORTAL' };
  var rows = model.browseRows(idx, MASTER, src, 'DWA-COM-01');
  var notMapped = rows.filter(function (r) { return r.group === 'notMapped'; });
  var out = model.browseExport(notMapped, src);
  eq(out[0], ['#', 'Field', 'Kind', 'Status', 'Mappings']);
  eq(out.slice(1).map(function (r) { return r[3]; }), ['Not mapped', 'Not mapped']);
  eq(out.length, 3, 'the technical field is not in the Not mapped chip');
});

testAsync('US-06 AC-3 The .xlsx export reads back with é, ü, € and leading zeros intact, one sheet only', function () {
  var rows = [['ID', 'Name'], ['007', 'Montant appelé € — Grüße'], ['MAP-1', '<b>&"\'']];
  return X.read(X.table('Search results', rows), zlib.inflateRawSync).then(function (sheets) {
    eq(sheets.map(function (s) { return s.name; }), ['Search results']);
    eq(sheets[0].cells, rows);
  });
});

/* ---------------- US-24 · when will a change show on the portal (FR-5, FR-16) ---------------- */

function whenFixture(jobB) {
  var EXTB = { id: 'T-EXT-EXT.SNAP', layer: 'EXTRACT', schema: 'EXT', name: 'SNAP', columns: [{ id: 'C-S1', name: 'S1', type: 'DECIMAL(18,2)' }] };
  var master = doc({ tables: WM.collections.tables.concat([EXTB]),
    screens: [{ id: 'P-1', app: 'DWA_PORTAL', name: 'Commitment summary', extTables: [EXT2.id] }, { id: 'P-2', app: 'DWA_PORTAL', name: 'Snapshot', extTables: [EXTB.id] }],
    screenFields: [{ id: 'P-1-F01', screen: 'P-1', label: 'Unfunded' }, { id: 'P-2-F01', screen: 'P-2', label: 'Unfunded' }] });
  var cfg = doc({ settings: [{ id: 'main', syncMinutes: 5 }],
    jobs: [{ id: 'J2', name: 'JOB_EXT_COMMIT', schedule: { type: 'daily', times: ['06:00'], days: [1, 2, 3, 4, 5] } },
      { id: 'J3', name: 'JOB_EXT_SNAP', schedule: jobB || { type: 'daily', times: ['07:30'], days: [1, 2, 3, 4, 5] } }] });
  var m = { id: 'MAP-1', workflow: 'approved', ext: [{ table: EXT2.id, column: 'C-EOK', job: 'J2' }], portalFields: ['P-1-F01'] };
  return { master: master, cfg: cfg, m: m };
}
var MON_0210 = new Date(2026, 11, 14, 2, 10);   // Monday 14 Dec 2026, 02:10 local
var MON_1410 = new Date(2026, 11, 14, 14, 10);
var FRI_1410 = new Date(2026, 11, 18, 14, 10);

test('US-24 AC-1 Steps: DWH after the sync, the job\'s next run, the portal, and a one-line answer', function () {
  var f = whenFixture();
  var w = model.whenShows(f.m, f.master, f.cfg, MON_0210);
  eq(model.whenText(w.dwhAt), 'Mon 14 Dec, 02:15');
  eq(model.whenText(w.jobs[0].runAt), 'Mon 14 Dec, 06:00');
  eq(model.whenText(w.screens[0].showsAt), 'Mon 14 Dec, 06:00');
  eq(w.answer, 'A change made Mon 14 Dec, 02:10 shows on Commitment summary from Mon 14 Dec, 06:00 (after JOB_EXT_COMMIT).');
});

test('US-24 AC-2 After the run: the next working day\'s run (Friday afternoon gives Monday)', function () {
  var f = whenFixture();
  eq(model.whenText(model.whenShows(f.m, f.master, f.cfg, MON_1410).screens[0].showsAt), 'Tue 15 Dec, 06:00');
  eq(model.whenText(model.whenShows(f.m, f.master, f.cfg, FRI_1410).screens[0].showsAt), 'Mon 21 Dec, 06:00');
  eq(model.whenText(model.nextRun({ type: 'interval', minutes: 30 }, new Date(2026, 11, 14, 2, 15))), 'Mon 14 Dec, 02:30');
});

test('US-24 AC-3 Two extraction targets with different jobs: each portal screen gets its own time', function () {
  var f = whenFixture();
  f.m.ext.push({ table: 'T-EXT-EXT.SNAP', column: 'C-S1', job: 'J3' });
  f.m.portalFields.push('P-2-F01');
  var w = model.whenShows(f.m, f.master, f.cfg, MON_0210);
  eq(w.screens.map(function (x) { return [x.screenName, model.whenText(x.showsAt), x.exact]; }),
    [['Commitment summary', 'Mon 14 Dec, 06:00', true], ['Snapshot', 'Mon 14 Dec, 07:30', true]]);
  // without the screen's extraction tables it waits for every job of the mapping
  delete f.master.collections.screens[0].extTables;
  var x = model.whenShows(f.m, f.master, f.cfg, MON_0210).screens[0];
  eq([model.whenText(x.showsAt), x.exact], ['Mon 14 Dec, 07:30', false]);
});

test('US-24 AC-4 A job with no schedule is named and the time is not guessed', function () {
  var f = whenFixture({ type: 'none' });
  f.m.ext = [{ table: 'T-EXT-EXT.SNAP', column: 'C-S1', job: 'J3' }];
  f.m.portalFields = ['P-2-F01'];
  var w = model.whenShows(f.m, f.master, f.cfg, MON_0210);
  eq(w.screens[0].showsAt, null);
  eq(w.answer, 'The time cannot be worked out: JOB_EXT_SNAP has no schedule in the jobs register.');
  f.m.notExtracted = true; f.m.ext = [];
  eq(model.whenShows(f.m, f.master, f.cfg, MON_0210).answer, 'Not extracted yet: a change does not reach the portal.');
});

test('US-24 AC-4 An extraction row with no job (empty jobs register) gives no time and no crash', function () {
  var f = whenFixture();
  f.m.ext = [{ table: EXT2.id, column: 'C-EOK' }];
  var w = model.whenShows(f.m, f.master, f.cfg, MON_0210);
  eq([w.screens[0].showsAt, w.screens[0].noJob], [null, true]);
  eq(w.answer, 'The time cannot be worked out: an extraction row has no job. Add the job on the Extraction step.');
  // one row with a job and one without, both feeding the screen: still unknown
  f.m.ext.push({ table: EXT2.id, column: 'C-EOK', job: 'J2' });
  eq(model.whenShows(f.m, f.master, f.cfg, MON_0210).screens[0].showsAt, null);
});

/* ---------------- US-26 · coverage dashboard (FR-33) ---------------- */

function dashFixture() {
  var fields = [];
  for (var i = 1; i <= 10; i++) { fields.push({ id: 'P1-F' + i, screen: 'P-1', label: 'Field ' + i, kind: i === 10 ? 'Technical' : 'Column', position: i }); }
  fields.push({ id: 'P2-F1', screen: 'P-2', label: 'NAV', kind: 'Column', position: 1 });
  var master = doc({ tables: [COMMITMENT, DWHT, EXT2],
    screens: [{ id: 'P-1', app: 'DWA_PORTAL', name: 'Commitment summary' }, { id: 'P-2', app: 'DWA_PORTAL', name: 'NAV trend' }],
    screenFields: fields });
  var cfg = doc({ settings: [{ id: 'main', currentRelease: 'R25.2' }],
    domains: [{ id: 'D-INV', name: 'Investor' }, { id: 'D-VAL', name: 'Valuation' }, { id: 'D-FUND', name: 'Fund' }] });
  function rec(id, domain, portal, extra) {
    return Object.assign({ id: id, field: 'Field ' + id, domain: domain, workflow: 'approved', version: 1,
      app: [{ table: COMMITMENT.id, column: 'C-AMOUNT' }], dwh: [{ table: DWHT.id, column: 'C-DUNF' }],
      ext: [{ table: EXT2.id, column: 'C-EOK', job: 'J2' }], portalFields: portal,
      createdBy: 'A. Rossi', createdAt: '2026-11-02T09:00:00.000Z' }, extra || {});
  }
  var maps = doc({ mappings: [
    rec('MAP-1', 'D-INV', ['P1-F1', 'P1-F2']),
    rec('MAP-2', 'D-INV', ['P1-F3'], { workflow: 'draft' }),
    rec('MAP-3', 'D-VAL', ['P1-F4'], { ext: [], notExtracted: true, createdAt: '2026-12-03T10:00:00.000Z' }),
    rec('MAP-4', 'D-VAL', ['P2-F1'], { dwh: [], createdAt: '2026-12-04T10:00:00.000Z', createdBy: 'J. Weber' }),
    rec('MAP-5', 'D-VAL', ['P1-F10'], { workflow: 'review', submittedBy: 'J. Weber', submittedAt: '2026-12-05T10:00:00.000Z' })
  ] });
  return { master: master, cfg: cfg, maps: maps };
}
var DEC_11 = new Date(2026, 11, 11, 12, 0);

test('US-26 AC-1 Figures: portal fields traced against the inventory, not mapped, gaps, draft or review', function () {
  var f = dashFixture();
  var d = model.dashboard(f.maps, f.master, f.cfg, DEC_11);
  // 10 counted portal fields (P1-F10 is Technical); traced: F1, F2 (MAP-1 Complete)
  eq([d.portal.traced, d.portal.counted, d.portal.pct, d.portal.notMapped], [2, 10, 20, 5]);
  eq([d.mappings, d.newThisMonth, d.release], [5, 2, 'R25.2']);
  eq(d.counts, { complete: 1, gap: 2, recheck: 0, progress: 2 });
  eq(d.screens.map(function (s) { return [s.name, s.traced, s.counted]; }), [['Commitment summary', 2, 9], ['NAV trend', 0, 1]]);
});

test('US-26 AC-2 Domain: stacked counts, and the open gaps with what is missing', function () {
  var f = dashFixture();
  var d = model.dashboard(f.maps, f.master, f.cfg, DEC_11);
  eq(d.domains.map(function (x) { return [x.name, x.complete, x.gap, x.recheck, x.progress, x.pct]; }),
    [['Fund', 0, 0, 0, 0, 0], ['Investor', 1, 0, 0, 1, 50], ['Valuation', 0, 2, 0, 1, 0]]);
  var val = d.domains[2];
  eq(val.gaps.map(function (g) { return [g.id, g.missing]; }), [['MAP-3', ['Extraction (not extracted yet)']], ['MAP-4', ['DWH']]]);
});

test('US-26 AC-3 Technical fields are not counted, even when a mapping uses them', function () {
  var f = dashFixture();
  var d = model.dashboard(f.maps, f.master, f.cfg, DEC_11);
  eq(d.screens[0].counted, 9);
  f.master.collections.screenFields[0].kind = 'Technical';   // P1-F1, traced, becomes technical
  d = model.dashboard(f.maps, f.master, f.cfg, DEC_11);
  eq([d.portal.traced, d.portal.counted], [1, 9]);
});

test('US-26 AC-4 Activity: the last 10 changes, newest first, with who; one line for many at once', function () {
  var f = dashFixture();
  var a = model.activity(f.maps, f.master, f.cfg, 10);
  eq(a[0], { at: '2026-12-05T10:00:00.000Z', who: 'J. Weber', link: 'MAP-5', text: 'sent Field MAP-5 for review' });
  eq(a.filter(function (e) { return e.text === 'added 3 mappings'; }).length, 1, 'MAP-1, 2, 5 added together');
  var many = [];
  for (var i = 0; i < 14; i++) { many.push({ id: 'M' + i, field: 'F' + i, createdBy: 'X', createdAt: '2026-12-0' + (i % 9 + 1) + 'T0' + (i % 10) + ':00:00.000Z' }); }
  eq(model.activity(doc({ mappings: many }), f.master, f.cfg, 10).length, 10);
  f.cfg.collections.releases = [{ id: 'REL-1', name: 'R25.2', status: 'Live', liveAt: '2026-12-06T18:00:00.000Z', liveBy: 'M. Lee', objects: [] }];
  eq(model.activity(f.maps, f.master, f.cfg, 10)[0].text, 'took R25.2 live');
});

/* ---------------- US-27 · versions: history and compare (FR-17, FR-40) ---------------- */

function approveChange(m, edit, who, at) {
  var w = Object.assign(model.snapshot(m), edit, { workflow: 'review', submittedBy: who, submittedAt: at });
  return model.approve(model.withPending(m, w), 'J. Weber', at.replace('T09', 'T10'));
}
function versioned() {
  var f = dashFixture();
  var m = f.maps.collections.mappings[0];
  delete m.history;                                   // an old record: nothing kept
  m = approveChange(m, { description: 'one' }, 'A. Rossi', '2026-12-01T09:00:00.000Z');          // v2
  m = model.markVerified(m, 'R25.2', 'M. Lee', '2026-12-02T09:00:00.000Z');                     // v3
  m = approveChange(m, { description: 'two', portalFields: ['P1-F1'] }, 'J. Weber', '2026-12-03T09:00:00.000Z'); // v4
  return { f: f, m: m };
}

test('US-27 AC-1 Compare: only the parts that differ, before and after', function () {
  var v = versioned();
  eq(v.m.version, 4);
  eq(model.compareVersions(v.m, 4, 2, v.f.master, v.f.cfg), [
    { label: 'Description', before: 'one', after: 'two' },
    { label: 'Portal screens', before: 'Commitment summary › Field 1; Commitment summary › Field 2', after: 'Commitment summary › Field 1' }]);
  eq(model.compareVersions(v.m, 2, 3, v.f.master, v.f.cfg), [], 'verified: same content');
  eq(model.compareVersions(v.m, 1, 4, v.f.master, v.f.cfg).map(function (d) { return d.label; }), ['Description', 'Portal screens'],
    'v1 was approved before history was kept: written down at the first change');
  var old = dashFixture().maps.collections.mappings[0];
  old.version = 3; delete old.history;
  eq(model.versions(old, v.f.master, v.f.cfg).map(function (x) { return x.version; }), [3], 'the live version is always listed');
});

test('US-27 AC-2 History: each version with date, author and a one-line summary', function () {
  var v = versioned();
  eq(model.versions(v.m, v.f.master, v.f.cfg).map(function (x) { return [x.version, x.at, x.by, x.summary]; }), [
    [4, '2026-12-03T10:00:00.000Z', 'J. Weber', 'Changed Description, Portal screens'],
    [3, '2026-12-02T09:00:00.000Z', 'M. Lee', 'Marked verified for R25.2'],
    [2, '2026-12-01T10:00:00.000Z', 'A. Rossi', 'Changed Description'],
    [1, '', '', 'First version']]);
  // stored small: whole content once, then only the changes
  eq(Object.keys(v.m.history[0]).indexOf('content') !== -1, true);
  eq(v.m.history.map(function (h) { return h.content ? 'content' : Object.keys(h.changes).sort().join('+') || 'none'; }),
    ['content', 'description', 'none', 'description+portalFields']);
});

test('US-27 AC-3 Kept: approving and verifying only add versions, never remove one', function () {
  var v = versioned();
  var before = v.m.history.length;
  var m = approveChange(v.m, { description: 'three' }, 'A. Rossi', '2026-12-04T09:00:00.000Z');
  eq([m.history.length, m.history.slice(0, before)], [before + 1, v.m.history]);
});

test('US-27 Codex PR 24: an old who-and-when entry for the live version gets its content at the next change', function () {
  var f = dashFixture();
  var m = f.maps.collections.mappings[0];
  m.version = 2; m.history = [{ version: 1, approvedBy: 'X', approvedAt: 'a' }, { version: 2, approvedBy: 'X', approvedAt: 'b' }];
  var r = approveChange(m, { description: 'new' }, 'A. Rossi', '2026-12-04T09:00:00.000Z');
  eq(r.history.map(function (h) { return h.version; }), [1, 2, 3]);
  eq(model.compareVersions(r, 2, 3, f.master, f.cfg).map(function (d) { return d.label; }), ['Description']);
  eq(model.compareVersions(r, 1, 3, f.master, f.cfg), null, 'v1 kept nothing');
});

test('US-27 Codex PR 24: compare shows tags, Requested only, join targets and jobs too', function () {
  var f = dashFixture();
  var a = model.snapshot(f.maps.collections.mappings[0]);
  var b = model.clone(a);
  b.tags = ['pilot']; b.requestedOnly = true; b.ext[0].job = 'J9';
  eq(model.versionDiff(a, b, f.master, f.cfg).map(function (d) { return [d.label, d.before, d.after]; }),
    [['Tags', '', 'pilot'], ['Requested only', 'No', 'Yes'], ['Extraction jobs', 'J2', 'J9']]);
});

test('US-26 AC-4 Activity names: the name at the time, not a pending rename; submissions stay after approval', function () {
  var v = versioned();
  var m = model.withPending(v.m, Object.assign(model.snapshot(v.m), { field: 'Renamed', workflow: 'review', submittedBy: 'A. Rossi', submittedAt: '2026-12-05T09:00:00.000Z' }));
  var a = model.activity(doc({ mappings: [m] }), v.f.master, v.f.cfg, 20);
  eq(a[0].text, 'sent Renamed for review');
  ok(a.slice(1).every(function (e) { return e.text.indexOf('Renamed') === -1; }), JSON.stringify(a));
  ok(a.some(function (e) { return e.text === 'sent Field MAP-1 for review' && e.at === '2026-12-03T09:00:00.000Z'; }), 'approved submission kept');
});

/** A ZIP whose entries are already deflated (method 8), as Excel writes them. */
function deflatedZip(files) {
  var parts = [], central = [], off = 0;
  files.forEach(function (f) {
    var name = Buffer.from(f.name);
    var lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(f.data.length, 18); lh.writeUInt16LE(name.length, 26);
    var ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(f.crc != null ? f.crc : X.crc32(zlib.inflateRawSync(f.data)), 16);
    ch.writeUInt32LE(f.data.length, 20); ch.writeUInt32LE(f.data.length * 4, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, name, f.data); central.push(ch, name);
    off += 30 + name.length + f.data.length;
  });
  var cd = Buffer.concat(central);
  var end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat(parts.concat([cd, end])));
}

Promise.all(pending).then(function () {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
});
