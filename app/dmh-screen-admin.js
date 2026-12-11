/*
 * dmh-screen-admin.js — Data Mapping Hub · admin settings (FR-5, FR-39, FR-41; US-04)
 *
 * Hub admins and the data governance team, the DWH sync interval, the
 * applications whose screens are registered (name and role), domains with
 * their owner and reviewers, and the jobs register with schedules. Only hub
 * admins see this screen (the gear in the top bar). While no admin is named,
 * everyone who may save on the page is treated as one, so the first person
 * can set the hub up.
 *
 * Address: #dmh:admin.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};
  var DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];

  function config() { return state.files.config.doc; }
  function master() { return state.files.master.doc; }

  function tablesIn(layers) {
    return model.list(master(), 'tables').filter(function (t) { return layers.indexOf(t.layer) !== -1; })
      .sort(function (a, b) { return model.tableName(a) < model.tableName(b) ? -1 : 1; });
  }

  function tableNames(ids) {
    return (ids || []).map(function (id) {
      var t = model.get(master(), 'tables', id);
      return t ? model.tableName(t) : id + ' (removed)';
    }).join(', ');
  }

  /* ---- People and settings ---- */

  function saveSettings(form) {
    var cur = model.settings(config());
    var stored = model.get(config(), 'settings', 'main');
    var n = model.clone(stored) || { id: 'main' };
    n.admins = ui.names(form.admins.value);
    n.governance = ui.names(form.governance.value);
    n.changeManagers = ui.names(form.changeManagers.value);
    var mins = Number(form.syncMinutes.value);
    var e = {};
    if (!(mins >= 1 && mins <= 1440 && Math.round(mins) === mins)) { e.syncMinutes = 'Whole minutes, 1 to 1440'; }
    if (!ui.showErrors(form, e)) { return; }
    n.syncMinutes = mins;
    n.currentRelease = cur.currentRelease;
    var losing = n.admins.length && !n.admins.some(function (a) { return a.toLowerCase() === String(state.user).toLowerCase(); });
    var go = losing ? ui.confirm('Remove yourself as hub admin?', '<p>You are not in the new list of hub admins, so you will no longer see Admin settings.</p>', 'Save anyway')
      : Promise.resolve(true);
    go.then(function (ok) { if (ok) { ui.save('config', [ui.put('settings', n, stored)], 'Settings saved'); } });
  }

  /* ---- Domains ---- */

  function editDomain(d) {
    var isNew = !d;
    d = d || {};
    ui.modal(isNew ? 'Add a domain' : 'Edit domain ' + d.name, '<form class="dmh-form" novalidate>' +
      ui.row('Domain name *', 'name', '<input name="name" value="' + esc(d.name || '') + '">', 'e.g. Investor, Fund, Capital activity, Valuation') +
      ui.row('Domain owner *', 'owner', '<input name="owner" value="' + esc(d.owner || '') + '">', 'Confluence display name') +
      ui.row('Reviewers *', 'reviewers', '<textarea name="reviewers" rows="3">' + esc((d.reviewers || []).join('\n')) + '</textarea>',
        'One per line or comma separated. They approve new and changed mappings of this domain.') + '</form>', [
      { label: isNew ? 'Add domain' : 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, dlg) {
      if (act !== 'ok') { return true; }
      var f = dlg.querySelector('form');
      var n = model.clone(d);
      n.id = d.id || model.newId('D', function (id) { return !!model.get(config(), 'domains', id); });
      n.name = f.name.value.trim();
      n.owner = f.owner.value.trim();
      n.reviewers = ui.names(f.reviewers.value);
      if (!ui.showErrors(f, model.checkDomain(config(), n))) { return false; }
      return ui.save('config', [ui.put('domains', n, isNew ? null : d)], isNew ? 'Domain ' + n.name + ' added' : 'Domain saved');
    });
  }

  /* ---- Applications (screens belong to one of them) ---- */

  function screensOf(appId) {
    return model.list(master(), 'screens').filter(function (s) { return s.app === appId; });
  }

  /**
   * Until applications are saved, the two defaults are used without being
   * stored; the first change stores them too, so neither silently disappears.
   */
  function seedApps() {
    if (model.list(config(), 'apps').length) { return []; }
    return model.DEFAULT_APPS.map(function (a) { return ui.put('apps', model.clone(a)); });
  }

  function editApp(a) {
    var isNew = !a;
    a = a || { role: 'portal' };
    var locked = !isNew && screensOf(a.id).length > 0;
    var roles = model.ROLES.map(function (r) {
      return '<label class="dmh-choice"><input type="radio" name="role" value="' + r.id + '"' + (a.role === r.id ? ' checked' : '') +
        (locked && a.role !== r.id ? ' disabled' : '') + '> <span><b>' + esc(r.label) + '</b> <span class="dmh-muted">— ' + esc(r.hint) + '</span></span></label>';
    }).join('');
    ui.modal(isNew ? 'Add an application' : 'Edit application ' + a.name, '<form class="dmh-form" novalidate>' +
      ui.row('Application name *', 'name', '<input name="name" value="' + esc(a.name || '') + '" autocomplete="off">',
        'As users know it, e.g. Application A, Data Web Analytics portal') +
      '<div class="dmh-row" data-row="role"><span class="dmh-label">Role *</span>' + roles +
      (locked ? '<span class="dmh-hint">The role cannot change while the application has screens: mappings already sort its fields by it.</span>' : '') +
      '<span class="dmh-err" data-err="role"></span></div></form>', [
      { label: isNew ? 'Add application' : 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, dlg) {
      if (act !== 'ok') { return true; }
      var f = dlg.querySelector('form');
      var n = model.clone(a);
      n.name = f.name.value.trim();
      var r = f.querySelector('[name=role]:checked');
      n.role = r ? r.value : '';
      if (isNew) { n.id = model.appId(config(), n.name); }
      if (!ui.showErrors(f, model.checkApp(config(), n))) { return false; }
      var seeded = model.list(config(), 'apps').length > 0;
      var changes = seedApps().filter(function (c) { return c.id !== n.id; });
      changes.push(ui.put('apps', n, isNew || !seeded ? null : a));
      return ui.save('config', changes, isNew ? 'Application ' + n.name + ' added' : 'Application saved');
    });
  }

  function deleteApp(a) {
    var n = screensOf(a.id).length;
    if (n) {
      ui.alert('Cannot delete ' + a.name, '<p data-test="delete-refused">It has ' + n + ' screen' + (n > 1 ? 's' : '') +
        ' in the Screen registry. Delete those screens first.</p>');
      return;
    }
    if (model.apps(config()).length < 2) {
      ui.alert('Cannot delete ' + a.name, '<p data-test="delete-refused">The hub needs at least one application.</p>');
      return;
    }
    ui.confirm('Delete application ' + a.name + '?', '<p>It has no screens. This cannot be undone.</p>', 'Delete', 'Cancel', true).then(function (ok) {
      if (!ok) { return; }
      var seeded = model.list(config(), 'apps').length > 0;
      var changes = seedApps().filter(function (c) { return c.id !== a.id; });
      if (seeded) { changes.push(ui.del('apps', a)); }
      ui.save('config', changes, 'Application ' + a.name + ' deleted');
    });
  }

  /* ---- Jobs ---- */

  function multiSelect(name, tables, chosen) {
    if (!tables.length) { return '<p class="dmh-muted">No tables registered in these layers yet.</p><select name="' + name + '" multiple hidden></select>'; }
    return '<select name="' + name + '" multiple size="' + Math.min(8, Math.max(3, tables.length)) + '">' + tables.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + ((chosen || []).indexOf(t.id) !== -1 ? ' selected' : '') + '>' +
        esc(model.layer(t.layer).label + ' · ' + model.tableName(t)) + '</option>';
    }).join('') + '</select>';
  }

  function editJob(j) {
    var isNew = !j;
    j = j || { schedule: { type: 'daily', times: ['06:00'], days: [1, 2, 3, 4, 5] } };
    var s = j.schedule || { type: 'none' };
    var body = '<form class="dmh-form" novalidate>' +
      ui.row('Job name *', 'name', '<input name="name" value="' + esc(j.name || '') + '">', 'As in the scheduler, e.g. JOB_EXT_COMMIT') +
      '<div class="dmh-row" data-row="schedule"><span class="dmh-label">Schedule *</span>' +
      '<label class="dmh-choice"><input type="radio" name="stype" value="daily"' + (s.type === 'daily' ? ' checked' : '') + '> At set times</label>' +
      '<div class="dmh-sub"><input name="times" value="' + esc((s.times || []).join(', ')) + '" placeholder="06:00, 18:00"> on ' +
      DAYS.map(function (d) {
        return '<label class="dmh-day"><input type="checkbox" name="day" value="' + d[0] + '"' + ((s.days || []).indexOf(d[0]) !== -1 ? ' checked' : '') + '>' + d[1] + '</label>';
      }).join('') + '</div>' +
      '<label class="dmh-choice"><input type="radio" name="stype" value="interval"' + (s.type === 'interval' ? ' checked' : '') + '> Every</label>' +
      '<div class="dmh-sub"><input name="minutes" type="number" min="1" max="1440" value="' + esc(s.minutes || '') + '" class="dmh-narrow"> minutes</div>' +
      '<label class="dmh-choice"><input type="radio" name="stype" value="none"' + (s.type === 'none' ? ' checked' : '') + '> Not known yet</label>' +
      '<span class="dmh-err" data-err="schedule"></span></div>' +
      ui.row('Tables it reads', 'reads', multiSelect('reads', tablesIn(['DWH', 'APP_DB']), j.reads), 'Ctrl-click to choose several') +
      ui.row('Tables it loads *', 'loads', multiSelect('loads', tablesIn(['EXTRACT', 'DWH']), j.loads), 'Ctrl-click to choose several') + '</form>';
    ui.modal(isNew ? 'Add an extraction job' : 'Edit job ' + j.name, body, [
      { label: isNew ? 'Add job' : 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, dlg) {
      if (act !== 'ok') { return true; }
      var f = dlg.querySelector('form');
      var n = model.clone(j);
      n.id = j.id || model.newId('J', function (id) { return !!model.get(config(), 'jobs', id); });
      n.name = f.name.value.trim();
      var type = (f.querySelector('[name=stype]:checked') || {}).value;
      if (type === 'daily') {
        n.schedule = { type: 'daily', times: ui.names(f.times.value).sort(),
          days: Array.prototype.map.call(f.querySelectorAll('[name=day]:checked'), function (c) { return Number(c.value); }).sort() };
      } else if (type === 'interval') {
        n.schedule = { type: 'interval', minutes: Number(f.minutes.value) };
      } else {
        n.schedule = { type: type || '' };
      }
      n.reads = Array.prototype.map.call(f.reads.selectedOptions, function (o) { return o.value; });
      n.loads = Array.prototype.map.call(f.loads.selectedOptions, function (o) { return o.value; });
      if (!ui.showErrors(f, model.checkJob(config(), n))) { return false; }
      return ui.save('config', [ui.put('jobs', n, isNew ? null : j)], isNew ? 'Job ' + n.name + ' added' : 'Job saved');
    });
  }

  function remove(coll, r) {
    ui.confirm('Delete ' + ui.describe(coll, r) + '?', '<p>This cannot be undone.</p>', 'Delete', 'Cancel', true).then(function (ok) {
      if (ok) { ui.save('config', [ui.del(coll, r)], ui.describe(coll, r) + ' deleted'); }
    });
  }

  /* ---- Screen ---- */

  screens.admin = {
    render: function (main, route) {
      var s = model.settings(config());
      var domains = model.list(config(), 'domains').slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      var jobs = model.list(config(), 'jobs').slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      var boot = !s.admins.length
        ? '<div class="dmh-note" data-test="bootstrap">No hub admin is named yet, so everyone who may edit this page can change these settings. Add the hub admins below.</div>' : '';

      main.innerHTML = '<div class="dmh-page-head"><h1>Admin settings</h1><p>People, applications, domains and reviewers, and the jobs that move data to the portal.</p></div>' + boot +
        '<form class="dmh-card dmh-form" data-test="settings" novalidate><h2>People and timing</h2>' +
        '<div class="dmh-cols">' +
        ui.row('Hub admins', 'admins', '<textarea name="admins" rows="3">' + esc(s.admins.join('\n')) + '</textarea>', 'Confluence display names, one per line. They see this screen and change tables.') +
        ui.row('Data governance team', 'governance', '<textarea name="governance" rows="3">' + esc(s.governance.join('\n')) + '</textarea>',
          'Reviews when a domain has no other reviewer than the submitter.') + '</div>' +
        ui.row('Change managers', 'changeManagers', '<textarea name="changeManagers" rows="2">' + esc(s.changeManagers.join('\n')) + '</textarea>',
          'With the hub admins, they register releases and CRs and click Go live.') +
        '<div class="dmh-cols">' +
        ui.row('DWH sync interval (minutes)', 'syncMinutes', '<input name="syncMinutes" type="number" min="1" max="1440" value="' + esc(s.syncMinutes) + '" class="dmh-narrow">',
          'Application DB to DWH. Used by "When will it show?".') +
        '<div class="dmh-row"><span class="dmh-label">Current release</span><span data-test="current-release">' + esc(s.currentRelease || 'None yet') +
        '</span><span class="dmh-hint">Set by Go live on Releases & CRs.</span></div></div>' +
        '<div class="dmh-form-actions"><button type="submit" class="dmh-btn dmh-primary" data-write>Save settings</button></div></form>' +

        '<div class="dmh-card" data-test="apps" id="dmh-apps"><div class="dmh-card-head"><div><h2>Applications</h2>' +
        '<p class="dmh-muted">The applications whose screens are recorded in the Screen registry. A source application is where users enter data; ' +
        'a reporting portal shows the extracted data.</p></div>' +
        '<button type="button" class="dmh-btn" data-act="add-app" data-write>+ Add application</button></div>' +
        '<table class="dmh-table"><thead><tr><th>Application</th><th>Role</th><th>Screens</th><th></th></tr></thead><tbody>' +
        model.apps(config()).map(function (a) {
          return '<tr data-id="' + esc(a.id) + '"><td class="dmh-strong">' + esc(a.name) + ' <span class="dmh-muted dmh-mono">' + esc(a.id) + '</span></td>' +
            '<td>' + esc(model.role(a.role).label) + '</td><td class="dmh-num">' + screensOf(a.id).length + '</td>' +
            '<td class="dmh-actions"><button type="button" class="dmh-link" data-act="edit-app" data-write>Edit</button>' +
            '<button type="button" class="dmh-link dmh-link-bad" data-act="delete-app" data-write>Delete</button></td></tr>';
        }).join('') + '</tbody></table></div>' +

        '<div class="dmh-card" data-test="domains"><div class="dmh-card-head"><h2>Domains and reviewers</h2>' +
        '<button type="button" class="dmh-btn" data-act="add-domain" data-write>+ Add domain</button></div>' +
        '<table class="dmh-table"><thead><tr><th>Domain</th><th>Owner</th><th>Reviewers</th><th></th></tr></thead><tbody>' +
        (domains.map(function (d) {
          return '<tr data-id="' + esc(d.id) + '"><td class="dmh-strong">' + esc(d.name) + '</td><td>' + esc(d.owner) + '</td><td>' + esc((d.reviewers || []).join(', ')) + '</td>' +
            '<td class="dmh-actions"><button type="button" class="dmh-link" data-act="edit-domain" data-write>Edit</button>' +
            '<button type="button" class="dmh-link dmh-link-bad" data-act="delete-domain" data-write>Delete</button></td></tr>';
        }).join('') || '<tr><td colspan="4" class="dmh-empty">No domains yet.</td></tr>') + '</tbody></table></div>' +

        '<div class="dmh-card" data-test="jobs"><div class="dmh-card-head"><h2>Extraction jobs</h2>' +
        '<button type="button" class="dmh-btn" data-act="add-job" data-write>+ Add job</button></div>' +
        '<table class="dmh-table"><thead><tr><th>Job</th><th>Schedule</th><th>Reads</th><th>Loads</th><th></th></tr></thead><tbody>' +
        (jobs.map(function (j) {
          return '<tr data-id="' + esc(j.id) + '"><td class="dmh-mono">' + esc(j.name) + '</td><td>' + esc(model.scheduleText(j.schedule)) + '</td>' +
            '<td class="dmh-mono">' + esc(tableNames(j.reads)) + '</td><td class="dmh-mono">' + esc(tableNames(j.loads)) + '</td>' +
            '<td class="dmh-actions"><button type="button" class="dmh-link" data-act="edit-job" data-write>Edit</button>' +
            '<button type="button" class="dmh-link dmh-link-bad" data-act="delete-job" data-write>Delete</button></td></tr>';
        }).join('') || '<tr><td colspan="5" class="dmh-empty">No jobs yet.</td></tr>') + '</tbody></table></div>';

      if (route && route.id === 'apps') { main.querySelector('[data-test=apps]').scrollIntoView({ block: 'start' }); }
      var form = main.querySelector('[data-test=settings]');
      form.onsubmit = function (e) { e.preventDefault(); saveSettings(form); };
      main.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        var act = b.getAttribute('data-act');
        var tr = b.closest('[data-id]');
        var id = tr && tr.getAttribute('data-id');
        if (act === 'add-app') { editApp(null); }
        if (act === 'edit-app') { editApp(model.app(config(), id)); }
        if (act === 'delete-app') { deleteApp(model.app(config(), id)); }
        if (act === 'add-domain') { editDomain(null); }
        if (act === 'edit-domain') { editDomain(model.get(config(), 'domains', id)); }
        if (act === 'delete-domain') { remove('domains', model.get(config(), 'domains', id)); }
        if (act === 'add-job') { editJob(null); }
        if (act === 'edit-job') { editJob(model.get(config(), 'jobs', id)); }
        if (act === 'delete-job') { remove('jobs', model.get(config(), 'jobs', id)); }
      };
    }
  };
}(window.DMH = window.DMH || {}));
