/*
 * dmh-screen-registry.js — Data Mapping Hub · screen registry and field lists
 * (FR-2, FR-3, FR-4; US-02, US-03)
 *
 * Each screen of every configured application (Admin settings) is recorded once with its
 * menu path and screenshot, and holds the list of every field on it. Mappings
 * point at those fields, so a renamed menu or label is fixed in one place and
 * unmapped fields show up as gaps. Anyone who may save on the page can
 * register screens and fields.
 *
 * Address: #dmh:screens, #dmh:screens/<screen id>, #dmh:screens/new.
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
  function apps() { return model.apps(config()); }
  function firstApp() { var a = apps()[0]; return a ? a.id : ''; }

  function pathText(p) { return (p || []).join(' › '); }
  function splitPath(text) {
    return String(text || '').split(/›|>/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function kindOptions(sel) {
    return model.FIELD_KINDS.map(function (k) {
      return '<option' + (k === sel ? ' selected' : '') + '>' + esc(k) + '</option>';
    }).join('');
  }

  function fieldStatus(f) {
    if (f.kind === 'Technical') { return '<span class="dmh-badge" data-status="technical">Technical · not traced</span>'; }
    var used = model.mappingsUsingField(mappings(), f.id);
    if (!used.length) { return '<span class="dmh-badge dmh-badge-warn" data-status="not-mapped">Not mapped · map it</span>'; }
    return '<span class="dmh-badge dmh-badge-ok" data-status="mapped" title="' + esc(used.map(function (m) { return m.id; }).join(', ')) + '">' +
      used.length + ' mapping' + (used.length > 1 ? 's' : '') + '</span>';
  }

  /* ---- Register a new screen ---- */

  function draft() {
    if (!state.regDraft) { state.regDraft = { app: state.screensApp || firstApp(), navPath: [], name: '', id: '', url: '', file: null }; }
    return state.regDraft;
  }

  function registerForm() {
    var d = draft();
    var chips = d.navPath.map(function (p, i) {
      return '<span class="dmh-chip">' + esc(p) + '<button type="button" class="dmh-chip-x" data-act="drop-level" data-i="' + i + '" title="Remove">×</button></span>' +
        (i < d.navPath.length - 1 ? '<span class="dmh-sep">›</span>' : '');
    }).join('');
    return '<form class="dmh-card dmh-form" data-test="register-form" novalidate><h2>Register a screen</h2>' +
      '<p class="dmh-form-sum" data-test="form-summary" hidden></p>' +
      ui.row('Application *', 'app', '<select name="app">' + apps().map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (a.id === d.app ? ' selected' : '') + '>' + esc(a.name) + '</option>';
      }).join('') + '</select>') +
      '<div class="dmh-row" data-row="navPath"><span class="dmh-label">Navigation path * <span class="dmh-muted">— add each menu level in order</span></span>' +
      '<div class="dmh-path" data-test="path-chips">' + (chips || '<span class="dmh-muted">No level yet</span>') + '</div>' +
      '<div class="dmh-inline"><input name="level" placeholder="Menu level, e.g. Investors" autocomplete="off">' +
      '<button type="button" class="dmh-btn" data-act="add-level">Add level</button></div><span class="dmh-err" data-err="navPath"></span></div>' +
      ui.row('Screen name *', 'name', '<input name="name" value="' + esc(d.name) + '" autocomplete="off">') +
      ui.row('Screen ID *', 'id', '<input name="id" value="' + esc(d.id) + '" autocomplete="off">', 'Unique, e.g. APPA-INV-03. Cannot be changed later.') +
      ui.row('Address (optional)', 'url', '<input name="url" value="' + esc(d.url) + '" autocomplete="off">') +
      '<div class="dmh-row" data-row="file"><span class="dmh-label">Screenshot</span>' +
      '<label class="dmh-drop" data-test="drop"><input type="file" name="file" accept="image/png,image/jpeg">' +
      '<span>' + (d.file ? esc(d.file.name) + ' · ' + Math.round(d.file.size / 1024) + ' KB' : 'Drop a screenshot or browse') + '</span></label>' +
      '<span class="dmh-hint">PNG or JPG up to 2 MB. No client data in screenshots: use a test environment or mask it.</span>' +
      '<span class="dmh-err" data-err="file"></span></div>' +
      '<p class="dmh-muted">After saving you add the fields on this screen, one by one.</p>' +
      '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="cancel-register">Cancel</button>' +
      '<button type="button" class="dmh-btn dmh-primary" data-act="save-register" data-write>Save and add fields</button></div></form>';
  }

  function readDraft(form) {
    var d = draft();
    d.app = form.app.value;
    d.name = form.name.value;
    d.id = form.id.value;
    d.url = form.url.value;
    return d;
  }

  function saveRegister(form) {
    var d = readDraft(form);
    var lvl = form.level.value.trim();
    if (lvl) { d.navPath.push(lvl); form.level.value = ''; }
    var s = { id: d.id.trim(), app: d.app, name: d.name.trim(), navPath: d.navPath.slice(), url: d.url.trim() };
    var e = model.checkScreen(master(), s, true, config());
    var imgErr = d.file ? model.checkImage(d.file) : null;
    if (imgErr) { e.file = imgErr; }
    if (!ui.showErrors(form, e)) { return; }
    var shot = d.file ? model.screenshotName(s.id, d.file.type) : null;
    var up = shot ? DMH.store.putImage(shot, d.file) : Promise.resolve(null);
    up.then(function (meta) {
      if (meta) { s.screenshot = { file: shot, version: meta.version }; }
      return ui.save('master', [ui.put('screens', s)], 'Screen ' + s.id + ' registered');
    }, function (err) {
      ui.toast('Screenshot not saved: ' + err.message, true);
      return false;
    }).then(function (ok) {
      if (ok) { state.regDraft = null; ui.go('screens', s.id); }
    });
  }

  /* ---- One screen: edit, screenshot, fields ---- */

  function editScreen(s) {
    var a = model.app(config(), s.app);
    var portal = a && a.role === 'portal';
    var extTables = model.list(master(), 'tables').filter(function (t) { return t.layer === 'EXTRACT' && !t.retired; });
    var picks = portal && extTables.length ? '<div class="dmh-row" data-row="extTables"><span class="dmh-label">Shows data from (extraction tables)</span>' +
      extTables.map(function (t) {
        return '<label class="dmh-check"><input type="checkbox" name="extTables" value="' + esc(t.id) + '"' + ((s.extTables || []).indexOf(t.id) !== -1 ? ' checked' : '') + '> ' +
          '<span class="dmh-mono">' + esc(model.tableName(t)) + '</span></label>';
      }).join('') + '<span class="dmh-hint">Optional. Lets "When will it show?" wait only for the jobs that load these tables.</span></div>' : '';
    ui.modal('Edit screen ' + s.id, '<form class="dmh-form" novalidate>' +
      ui.row('Screen name *', 'name', '<input name="name" value="' + esc(s.name) + '">') +
      ui.row('Navigation path *', 'navPath', '<input name="navPath" value="' + esc(pathText(s.navPath)) + '">', 'Levels separated by ›  or >') +
      ui.row('Address (optional)', 'url', '<input name="url" value="' + esc(s.url || '') + '">') + picks + '</form>', [
      { label: 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, d) {
      if (act !== 'ok') { return true; }
      var f = d.querySelector('form');
      var n = model.clone(s);
      n.name = f.name.value.trim();
      n.navPath = splitPath(f.navPath.value);
      n.url = f.url.value.trim();
      if (picks) {
        n.extTables = Array.prototype.map.call(f.querySelectorAll('[name=extTables]:checked'), function (c) { return c.value; });
        if (!n.extTables.length) { delete n.extTables; }
      }
      if (!ui.showErrors(f, model.checkScreen(master(), n, false, config()))) { return false; }
      return ui.save('master', [ui.put('screens', n, s)], 'Screen saved');
    });
  }

  function replaceShot(s, file) {
    var err = model.checkImage(file);
    if (err) { ui.toast('Screenshot not saved: ' + err, true); return; }
    var name = model.screenshotName(s.id, file.type);
    DMH.store.putImage(name, file).then(function (meta) {
      var n = model.clone(s);
      n.screenshot = { file: name, version: meta.version };
      return ui.save('master', [ui.put('screens', n, s)], 'Screenshot saved');
    }, function (e) { ui.toast('Screenshot not saved: ' + e.message, true); });
  }

  function deleteScreen(s) {
    var fields = model.fieldsOf(master(), s.id);
    var used = [];
    fields.forEach(function (f) { used = used.concat(model.mappingsUsingField(mappings(), f.id)); });
    if (used.length) {
      ui.alert('Cannot delete screen ' + s.id, '<p data-test="delete-refused">Fields on this screen are used by ' +
        esc(used.map(function (m) { return m.id; }).join(', ')) + '. Change those mappings first.</p>');
      return;
    }
    ui.confirm('Delete screen ' + s.id + '?', '<p>The screen and its ' + fields.length + ' fields are removed. This cannot be undone.</p>', 'Delete', 'Cancel', true)
      .then(function (ok) {
        if (!ok) { return; }
        var ch = [ui.del('screens', s)].concat(fields.map(function (f) { return ui.del('screenFields', f); }));
        ui.save('master', ch, 'Screen deleted').then(function (done) { if (done) { ui.go('screens'); } });
      });
  }

  function addField(s, form) {
    var f = { screen: s.id, label: form.label.value.trim(), kind: form.kind.value };
    f.id = model.fieldId(master(), s.id);
    f.position = model.nextPosition(master(), s.id);
    if (!ui.showErrors(form, model.checkField(master(), f))) { return; }
    state.lastKind = f.kind;
    ui.save('master', [ui.put('screenFields', f)], 'Field ' + f.position + ' added').then(function (ok) {
      if (ok) { var l = state.root.querySelector('[data-test=add-field] [name=label]'); if (l) { l.focus(); } }
    });
  }

  function editField(f) {
    ui.modal('Edit field ' + f.position, '<form class="dmh-form" novalidate>' +
      ui.row('Label *', 'label', '<input name="label" value="' + esc(f.label) + '">') +
      ui.row('Kind *', 'kind', '<select name="kind">' + kindOptions(f.kind) + '</select>') + '</form>', [
      { label: 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, d) {
      if (act !== 'ok') { return true; }
      var form = d.querySelector('form');
      var n = model.clone(f);
      n.label = form.label.value.trim();
      n.kind = form.kind.value;
      if (!ui.showErrors(form, model.checkField(master(), n))) { return false; }
      return ui.save('master', [ui.put('screenFields', n, f)], 'Field saved');
    });
  }

  function deleteField(f) {
    var used = model.mappingsUsingField(mappings(), f.id);
    if (used.length) {
      ui.alert('Cannot delete "' + f.label + '"', '<p data-test="delete-refused">It is used by ' +
        esc(used.map(function (m) { return m.id + (m.field ? ' ' + m.field : ''); }).join(', ')) + '.</p>');
      return;
    }
    ui.confirm('Delete field "' + f.label + '"?', '<p>No mapping uses it.</p>', 'Delete', 'Cancel', true).then(function (ok) {
      if (ok) { ui.save('master', [ui.del('screenFields', f)], 'Field deleted'); }
    });
  }

  function placePin(e, img) {
    var f = model.get(master(), 'screenFields', state.marking);
    state.marking = null;
    if (!f) { DMH.app.render(); return; }
    var r = img.getBoundingClientRect();
    var x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    var y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    var n = model.clone(f);
    n.pin = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    ui.save('master', [ui.put('screenFields', n, f)], 'Marker placed for field ' + f.position);
  }

  function detail(s) {
    var fields = model.fieldsOf(master(), s.id);
    var counts = model.screenCounts(master(), mappings(), s.id);
    var marking = state.marking ? model.get(master(), 'screenFields', state.marking) : null;
    var crumbs = s.navPath.map(function (p) { return '<span>' + esc(p) + '</span>'; }).join('<span class="dmh-sep">›</span>');
    var pins = fields.filter(function (f) { return f.pin; }).map(function (f) {
      return '<span class="dmh-pin" data-test="pin" data-pin="' + esc(f.id) + '" style="left:' + (f.pin.x * 100) + '%;top:' + (f.pin.y * 100) + '%">' + f.position + '</span>';
    }).join('');
    var shot = s.screenshot
      ? '<div class="dmh-shot' + (marking ? ' dmh-marking' : '') + '" data-test="shot"><img alt="Screenshot of ' + esc(s.name) + '" data-shot="' + esc(s.screenshot.file) +
        '" data-ver="' + esc(s.screenshot.version) + '">' + pins + '</div>'
      : '<div class="dmh-shot-empty">No screenshot yet.</div>';
    var rows = fields.map(function (f) {
      return '<tr data-field="' + esc(f.id) + '"' + (marking && marking.id === f.id ? ' class="dmh-sel"' : '') + '><td class="dmh-num">' + f.position + '</td>' +
        '<td>' + esc(f.label) + '</td><td>' + esc(f.kind) + '</td><td>' + fieldStatus(f) + '</td>' +
        '<td class="dmh-actions">' + (s.screenshot ? '<button type="button" class="dmh-link" data-act="mark" data-write>' + (f.pin ? 'Move marker' : 'Mark') + '</button>' : '') +
        '<button type="button" class="dmh-link" data-act="edit-field" data-write>Edit</button>' +
        '<button type="button" class="dmh-link dmh-link-bad" data-act="delete-field" data-write>Delete</button></td></tr>';
    }).join('');
    return '<div class="dmh-card" data-test="screen-detail"><div class="dmh-card-head"><div>' +
      '<div class="dmh-eyebrow">' + esc((model.app(config(), s.app) || { name: s.app + ' (application removed)' }).name) + '</div><div class="dmh-crumbs" data-test="crumbs">' + crumbs + '</div>' +
      '<h2>' + esc(s.name) + ' <span class="dmh-muted dmh-mono">' + esc(s.id) + '</span></h2>' +
      '<p class="dmh-muted" data-test="counts">' + counts.fields + ' fields · ' + counts.notMapped + ' not mapped</p></div>' +
      '<div class="dmh-head-actions"><button type="button" class="dmh-btn" data-act="edit-screen" data-write data-test="edit-screen">Edit</button>' +
      '<label class="dmh-btn dmh-file" data-write-label>' + (s.screenshot ? 'Replace screenshot' : 'Add screenshot') +
      '<input type="file" accept="image/png,image/jpeg" data-act-file="replace-shot" data-write></label>' +
      '<button type="button" class="dmh-btn dmh-danger" data-act="delete-screen" data-write>Delete</button></div></div>' +
      '<div class="dmh-two"><div><h3>Screenshot</h3>' + shot +
      '<p class="dmh-hint" data-test="mark-hint">' + (marking ? 'Click the screenshot where field ' + marking.position + ' "' + esc(marking.label) + '" is. Press Esc to stop.'
        : 'Numbers match the field list. Click "Mark" on a field, then click the screenshot.') + '</p></div>' +
      '<div><h3>Fields on this screen (' + fields.length + ')</h3>' +
      '<table class="dmh-table" data-test="fields"><thead><tr><th>#</th><th>Label</th><th>Kind</th><th>Mapping</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dmh-empty">No fields yet. Add every field on the screen, mapped or not.</td></tr>') + '</tbody></table>' +
      '<form class="dmh-inline dmh-addfield" data-test="add-field" novalidate><input name="label" placeholder="New field label" autocomplete="off">' +
      '<select name="kind">' + kindOptions(state.lastKind || 'Column') + '</select>' +
      '<button type="submit" class="dmh-btn dmh-primary" data-write>Add field</button><span class="dmh-err" data-err="label"></span><span class="dmh-err" data-err="kind"></span></form>' +
      '</div></div></div>';
  }

  /* ---- Screen ---- */

  screens.screens = {
    render: function (main, route) {
      var all = model.list(master(), 'screens');
      var isNew = route.id === 'new';
      var sel = !isNew && route.id ? model.get(master(), 'screens', route.id) : null;
      var app = sel ? sel.app : (model.app(config(), state.screensApp) ? state.screensApp : firstApp());
      state.screensApp = app;
      var mf = state.marking ? model.get(master(), 'screenFields', state.marking) : null;
      if (!sel || !mf || mf.screen !== sel.id) { state.marking = null; }

      var tabs = apps().map(function (a) {
        var n = all.filter(function (s) { return s.app === a.id; }).length;
        return '<button type="button" class="dmh-tab' + (a.id === app ? ' dmh-tab-on' : '') + '" data-app="' + esc(a.id) + '" title="' +
          esc(model.role(a.role).label) + '">' + esc(a.name) + ' <span class="dmh-count">' + n + '</span></button>';
      }).join('');
      var list = all.filter(function (s) { return s.app === app; }).sort(function (a, b) { return pathText(a.navPath) < pathText(b.navPath) ? -1 : 1; });
      var left = '<div class="dmh-tabs">' + tabs + '</div><ul class="dmh-list" data-test="screen-list">' + (list.length ? list.map(function (s) {
        var c = model.screenCounts(master(), mappings(), s.id);
        return '<li><a href="' + ui.href('screens', s.id) + '" class="' + (sel && sel.id === s.id ? 'dmh-sel' : '') + '">' +
          '<span class="dmh-strong">' + esc(s.name) + '</span> <span class="dmh-muted dmh-mono">' + esc(s.id) + '</span>' +
          '<span class="dmh-muted">' + esc(pathText(s.navPath)) + '</span>' +
          '<span class="dmh-muted">' + c.fields + ' fields' + (c.notMapped ? ' · <span class="dmh-warn-text">' + c.notMapped + ' not mapped</span>' : '') + '</span></a></li>';
      }).join('') : '<li class="dmh-empty">No screens here yet.</li>') + '</ul>' +
        '<a class="dmh-btn dmh-block" href="' + ui.href('screens', 'new') + '" data-test="register-link">+ Register a new screen</a>';

      var right = isNew ? registerForm() : sel ? detail(sel)
        : '<div class="dmh-placeholder"><h2>Screen registry</h2><p>Each screen, its menu path and every field on it are recorded once. ' +
          'Mappings point to these fields, so a renamed menu or label is fixed in one place, and unmapped fields show up as gaps.</p></div>';

      main.innerHTML = '<div class="dmh-page-head"><h1>Screen registry</h1><p>Screens of ' + esc(apps().map(function (a) { return a.name; }).join(', ')) + ', with the fields on each.' +
        (state.isAdmin ? ' <a class="dmh-link" href="' + ui.href('admin', 'apps') + '" data-test="configure-apps">Configure applications</a>' : '') + '</p></div>' +
        '<div class="dmh-split"><aside class="dmh-side">' + left + '</aside><section class="dmh-detail">' + right + '</section></div>';

      main.querySelectorAll('img[data-shot]').forEach(function (img) {
        DMH.store.imageUrl(img.getAttribute('data-shot'), Number(img.getAttribute('data-ver'))).then(function (u) { img.src = u; },
          function () { img.alt = 'Screenshot could not be loaded'; });
      });

      var form = main.querySelector('[data-test=register-form]');
      if (form) {
        form.addEventListener('input', function () { readDraft(form); });
        form.level.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); main.querySelector('[data-act=add-level]').click(); }
        });
        form.file.addEventListener('change', function () {
          draft().file = form.file.files[0] || null;
          var err = draft().file ? model.checkImage(draft().file) : null;
          readDraft(form);
          DMH.app.render();
          if (err) { ui.showErrors(state.root.querySelector('[data-test=register-form]'), { file: err }); }
        });
      }
      var add = main.querySelector('[data-test=add-field]');
      if (add) { add.onsubmit = function (e) { e.preventDefault(); addField(sel, add); }; }
      var rep = main.querySelector('[data-act-file=replace-shot]');
      if (rep) { rep.onchange = function () { if (rep.files[0]) { replaceShot(sel, rep.files[0]); } }; }
      var img = main.querySelector('.dmh-marking img');
      if (img) { img.onclick = function (e) { placePin(e, img); }; }

      main.onclick = function (e) {
        var b = e.target.closest('[data-app], [data-act]');
        if (!b || b.disabled) { return; }
        if (b.hasAttribute('data-app')) { state.screensApp = b.getAttribute('data-app'); state.regDraft = null; ui.go('screens', isNew ? 'new' : null); return; }
        var act = b.getAttribute('data-act');
        var tr = b.closest('[data-field]');
        var fld = tr ? model.get(master(), 'screenFields', tr.getAttribute('data-field')) : null;
        if (act === 'add-level') {
          readDraft(form);
          var v = form.level.value.trim();
          if (v) { draft().navPath.push(v); }
          DMH.app.render();
          state.root.querySelector('[data-test=register-form] [name=level]').focus();
        }
        if (act === 'drop-level') { draft().navPath.splice(Number(b.getAttribute('data-i')), 1); readDraft(form); DMH.app.render(); }
        if (act === 'cancel-register') { state.regDraft = null; ui.go('screens'); }
        if (act === 'save-register') { saveRegister(form); }
        if (act === 'edit-screen') { editScreen(sel); }
        if (act === 'delete-screen') { deleteScreen(sel); }
        if (act === 'mark') { state.marking = fld.id; DMH.app.render(); }
        if (act === 'edit-field') { editField(fld); }
        if (act === 'delete-field') { deleteField(fld); }
      };
    }
  };

  /* Esc stops marking. */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.marking) { state.marking = null; DMH.app.render(); }
  });
}(window.DMH = window.DMH || {}));
