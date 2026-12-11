/*
 * dmh-screen-tables.js — Data Mapping Hub · table register (FR-1, FR-4; US-01)
 *
 * Every table and column of the Application DB, DWH DB and Extraction layer,
 * recorded once. Mappings point at tables and columns by ID, so a rename here
 * shows everywhere. A table or column used by a mapping cannot be deleted; it
 * can be marked Retired instead. Only hub admins change tables; everyone can read.
 *
 * Address: #dmh:tables (list) and #dmh:tables/<table id> (one table).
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

  function usedBy(list) {
    if (!list.length) { return '<span class="dmh-muted">not used</span>'; }
    return '<span title="' + esc(list.map(function (m) { return m.id + ' ' + (m.field || ''); }).join('\n')) + '">' +
      list.length + ' mapping' + (list.length > 1 ? 's' : '') + '</span>';
  }

  function tableForm(t, lockLayer) {
    return '<form class="dmh-form" data-form="table" novalidate>' +
      ui.row('Layer *', 'layer', '<select name="layer"' + (lockLayer ? ' disabled' : '') + '>' + model.LAYERS.map(function (l) {
        return '<option value="' + l.id + '"' + (t.layer === l.id ? ' selected' : '') + '>' + esc(l.label) + '</option>';
      }).join('') + '</select>') +
      ui.row('Schema', 'schema', '<input name="schema" value="' + esc(t.schema || '') + '" autocomplete="off">', 'e.g. APP_A, DWH') +
      ui.row('Table name *', 'name', '<input name="name" value="' + esc(t.name || '') + '" autocomplete="off">') +
      '<p class="dmh-err" data-err="_form"></p></form>';
  }

  function columnForm(c) {
    return '<form class="dmh-form" data-form="column" novalidate>' +
      ui.row('Column name *', 'name', '<input name="name" value="' + esc(c.name || '') + '" autocomplete="off">') +
      ui.row('Data type *', 'type', '<input name="type" value="' + esc(c.type || '') + '" autocomplete="off">', 'e.g. DECIMAL(18,2), VARCHAR(50), DATE') +
      '<label class="dmh-check"><input type="checkbox" name="key"' + (c.key ? ' checked' : '') + '> Key column</label>' +
      '<label class="dmh-check"><input type="checkbox" name="nullable"' + (c.nullable !== false ? ' checked' : '') + '> Nullable</label>' +
      '<label class="dmh-check"><input type="checkbox" name="technical"' + (c.technical ? ' checked' : '') + '> Technical (listed in Browse fields, not counted in coverage)</label>' +
      '<p class="dmh-err" data-err="_form"></p></form>';
  }

  function readColumn(form, c) {
    var o = model.clone(c) || {};
    o.name = form.name.value.trim();
    o.type = model.parseType(form.type.value) ? model.parseType(form.type.value).text : form.type.value.trim();
    o.key = form.key.checked;
    o.nullable = form.nullable.checked;
    o.technical = form.technical.checked;
    return o;
  }

  /* ---- Dialogs ---- */

  function addTable(layer) {
    var created = null;
    ui.modal('Add a table', tableForm({ layer: layer }), [
      { label: 'Add table', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, d) {
      if (act !== 'ok') { return true; }
      var f = d.querySelector('form');
      var t = { layer: f.layer.value, schema: f.schema.value.trim().toUpperCase(), name: f.name.value.trim().toUpperCase(), retired: false, columns: [] };
      t.id = model.tableId(t.layer, t.schema, t.name);
      var e = model.checkTable(master(), t);
      if (!e.name && model.get(master(), 'tables', t.id)) { e.name = 'Already registered'; }
      if (!ui.showErrors(f, e)) { return false; }
      created = t;
      return ui.save('master', [ui.put('tables', t)], 'Table ' + model.tableName(t) + ' added');
    }).then(function (act) {
      if (act === 'ok' && created) { ui.go('tables', created.id); }
    });
  }

  function editTable(t) {
    ui.modal('Rename table', tableForm(t, true), [
      { label: 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, d) {
      if (act !== 'ok') { return true; }
      var f = d.querySelector('form');
      var n = model.clone(t);
      n.schema = f.schema.value.trim().toUpperCase();
      n.name = f.name.value.trim().toUpperCase();
      if (!ui.showErrors(f, model.checkTable(master(), n))) { return false; }
      return ui.save('master', [ui.put('tables', n, t)], 'Table renamed');
    });
  }

  function editColumn(t, c) {
    var isNew = !c;
    c = c || { nullable: true };
    ui.modal(isNew ? 'Add a column to ' + model.tableName(t) : 'Edit column ' + c.name, columnForm(c), [
      { label: isNew ? 'Add column' : 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, d) {
      if (act !== 'ok') { return true; }
      var f = d.querySelector('form');
      var col = readColumn(f, c);
      col.name = col.name.toUpperCase();
      if (isNew) { col.id = model.newId('C', function (id) { return (t.columns || []).some(function (x) { return x.id === id; }); }); col.retired = false; }
      var n = model.clone(t);
      n.columns = (n.columns || []).filter(function (x) { return x.id !== col.id; });
      if (isNew) { n.columns.push(col); } else {
        n.columns = (t.columns || []).map(function (x) { return x.id === col.id ? col : x; });
      }
      var e = model.checkTable(master(), n);
      var idx = n.columns.indexOf(col);
      var ce = {};
      Object.keys(e).forEach(function (k) {
        var m = /^columns\.(\d+)\.(\w+)$/.exec(k);
        if (m && Number(m[1]) === idx) { ce[m[2]] = e[k]; }
      });
      if (!ui.showErrors(f, ce)) { return false; }
      return ui.save('master', [ui.put('tables', n, t)], isNew ? 'Column ' + col.name + ' added' : 'Column saved');
    });
  }

  function setRetired(t, colId, retired) {
    var n = model.clone(t);
    var what;
    var used;
    if (colId) {
      n.columns.forEach(function (c) { if (c.id === colId) { c.retired = retired; what = 'Column ' + c.name; } });
      used = model.mappingsUsingColumn(mappings(), t.id, colId);
    } else {
      n.retired = retired;
      what = 'Table ' + model.tableName(t);
      used = model.mappingsUsingTable(mappings(), t.id);
    }
    if (!retired) { return ui.save('master', [ui.put('tables', n, t)], what + ' restored'); }
    return ui.confirm('Mark retired?', '<p>' + esc(what) + ' will stay in the register, marked Retired.</p>' +
      (used.length ? '<p data-test="retire-impact"><b>' + used.length + ' mapping' + (used.length > 1 ? 's' : '') +
        '</b> point at it and will show status Gap with "points at a retired column": ' +
        esc(used.map(function (m) { return m.id; }).join(', ')) + '.</p>' : '<p>No mapping uses it.</p>'), 'Mark retired')
      .then(function (ok) { return ok && ui.save('master', [ui.put('tables', n, t)], what + ' marked retired'); });
  }

  function remove(t, c) {
    var used = c ? model.mappingsUsingColumn(mappings(), t.id, c.id) : model.mappingsUsingTable(mappings(), t.id);
    var what = c ? 'column ' + c.name : 'table ' + model.tableName(t);
    if (used.length) {
      return ui.modal('Cannot delete ' + what, '<p data-test="delete-refused">' + used.length + ' mapping' + (used.length > 1 ? 's use' : ' uses') +
        ' it: ' + esc(used.map(function (m) { return m.id + (m.field ? ' ' + m.field : ''); }).join(', ')) +
        '.</p><p>Mark it retired instead: it stays in the register and those mappings show it as a gap.</p>', [
        { label: 'Mark retired', act: 'retire', primary: true }, { label: 'Cancel', act: 'cancel' }
      ]).then(function (act) { if (act === 'retire') { setRetired(t, c && c.id, true); } });
    }
    return ui.confirm('Delete ' + what + '?', '<p>No mapping uses it. This cannot be undone.</p>', 'Delete', 'Cancel', true).then(function (ok) {
      if (!ok) { return; }
      if (c) {
        var n = model.clone(t);
        n.columns = n.columns.filter(function (x) { return x.id !== c.id; });
        ui.save('master', [ui.put('tables', n, t)], 'Column deleted');
      } else {
        ui.save('master', [ui.del('tables', t)], 'Table deleted').then(function (ok2) { if (ok2) { ui.go('tables'); } });
      }
    });
  }

  /* ---- Screen ---- */

  screens.tables = {
    render: function (main, route) {
      var tables = model.list(master(), 'tables');
      var sel = route.id ? model.get(master(), 'tables', route.id) : null;
      var layer = sel ? sel.layer : (state.tablesLayer || 'APP_DB');
      state.tablesLayer = layer;
      var q = (state.tablesFilter || '').toLowerCase();
      var admin = state.isAdmin;

      var tabs = model.LAYERS.map(function (l) {
        var n = tables.filter(function (t) { return t.layer === l.id; }).length;
        return '<button type="button" class="dmh-tab' + (l.id === layer ? ' dmh-tab-on' : '') + '" data-layer="' + l.id + '">' +
          esc(l.label) + ' <span class="dmh-count">' + n + '</span></button>';
      }).join('');
      var list = tables.filter(function (t) {
        return t.layer === layer && (!q || model.tableName(t).toLowerCase().indexOf(q) !== -1 ||
          (t.columns || []).some(function (c) { return c.name.toLowerCase().indexOf(q) !== -1; }));
      }).sort(function (a, b) { return model.tableName(a) < model.tableName(b) ? -1 : 1; });

      var left = '<div class="dmh-tabs">' + tabs + '</div>' +
        '<input class="dmh-filter" data-test="table-filter" placeholder="Filter tables or columns" value="' + esc(state.tablesFilter || '') + '">' +
        '<ul class="dmh-list" data-test="table-list">' + (list.length ? list.map(function (t) {
          return '<li><a href="' + ui.href('tables', t.id) + '" class="' + (sel && sel.id === t.id ? 'dmh-sel' : '') + '">' +
            '<span class="dmh-strong">' + esc(model.tableName(t)) + '</span>' + (t.retired ? ' <span class="dmh-badge dmh-badge-bad">Retired</span>' : '') +
            '<span class="dmh-muted">' + (t.columns || []).length + ' columns</span></a></li>';
        }).join('') : '<li class="dmh-empty">No tables here yet.</li>') + '</ul>' +
        (admin ? '<button type="button" class="dmh-btn dmh-block" data-act="add-table" data-write>+ Add a table</button>' : '');

      var right;
      if (!sel) {
        right = '<div class="dmh-placeholder"><h2>Table register</h2><p>Every table and column of the Application DB, DWH and extraction layer, recorded once. ' +
          'Mappings pick columns from this list, so a rename here shows in every mapping.</p>' +
          (admin ? '<p>Choose a table on the left, or add one.</p>' : '<p data-test="admin-only">Only hub admins change tables. Choose a table to see its columns.</p>') + '</div>';
      } else {
        var tUsed = model.mappingsUsingTable(mappings(), sel.id);
        var cols = (sel.columns || []).map(function (c) {
          var used = model.mappingsUsingColumn(mappings(), sel.id, c.id);
          return '<tr data-col="' + esc(c.id) + '"' + (c.retired ? ' class="dmh-retired"' : '') + '><td class="dmh-mono">' + esc(c.name) + '</td>' +
            '<td class="dmh-mono">' + esc(c.type) + '</td><td>' + (c.key ? 'Key' : '') + (c.technical ? (c.key ? ', ' : '') + 'Technical' : '') + '</td><td>' + (c.nullable === false ? 'No' : 'Yes') + '</td>' +
            '<td>' + usedBy(used) + '</td><td>' + (c.retired ? '<span class="dmh-badge dmh-badge-bad">Retired</span>' : '<span class="dmh-badge">Active</span>') + '</td>' +
            '<td class="dmh-actions">' + (admin ? '<button type="button" class="dmh-link" data-act="edit-col" data-write>Edit</button>' +
              (c.retired ? '<button type="button" class="dmh-link" data-act="restore-col" data-write>Restore</button>'
                : '<button type="button" class="dmh-link" data-act="retire-col" data-write>Mark retired</button>') +
              '<button type="button" class="dmh-link dmh-link-bad" data-act="delete-col" data-write>Delete</button>' : '') + '</td></tr>';
        }).join('');
        right = '<div class="dmh-card" data-test="table-detail"><div class="dmh-card-head"><div><div class="dmh-eyebrow">' + esc(model.layer(sel.layer).label) + '</div>' +
          '<h2 class="dmh-mono">' + esc(model.tableName(sel)) + (sel.retired ? ' <span class="dmh-badge dmh-badge-bad">Retired</span>' : '') + '</h2>' +
          '<p class="dmh-muted">Used by ' + usedBy(tUsed) + (sel.updatedBy ? ' · last changed by ' + esc(sel.updatedBy) + ', ' + esc(ui.when(sel.updatedAt)) : '') + '</p></div>' +
          (admin ? '<div class="dmh-head-actions"><button type="button" class="dmh-btn" data-act="edit-table" data-write>Rename</button>' +
            (sel.retired ? '<button type="button" class="dmh-btn" data-act="restore-table" data-write>Restore</button>'
              : '<button type="button" class="dmh-btn" data-act="retire-table" data-write>Mark retired</button>') +
            '<button type="button" class="dmh-btn dmh-danger" data-act="delete-table" data-write>Delete</button></div>' : '') + '</div>' +
          '<table class="dmh-table" data-test="columns"><thead><tr><th>Column</th><th>Data type</th><th>Key</th><th>Nullable</th><th>Used by</th><th>Status</th><th></th></tr></thead><tbody>' +
          (cols || '<tr><td colspan="7" class="dmh-empty">No columns yet.</td></tr>') + '</tbody></table>' +
          (admin ? '<button type="button" class="dmh-btn" data-act="add-col" data-write>+ Add column</button>'
            : '<p class="dmh-muted" data-test="admin-only">Only hub admins change tables.</p>') + '</div>';
      }

      main.innerHTML = '<div class="dmh-page-head"><h1>Tables</h1><p>Tables and columns of the three database layers. Mappings point at these, so each is recorded once.</p></div>' +
        '<div class="dmh-split"><aside class="dmh-side">' + left + '</aside><section class="dmh-detail">' + right + '</section></div>';

      main.onclick = function (e) {
        var b = e.target.closest('[data-layer], [data-act]');
        if (!b || b.disabled) { return; }
        if (b.hasAttribute('data-layer')) { state.tablesLayer = b.getAttribute('data-layer'); ui.go('tables'); return; }
        var act = b.getAttribute('data-act');
        var tr = b.closest('[data-col]');
        var col = tr && sel ? (sel.columns || []).filter(function (c) { return c.id === tr.getAttribute('data-col'); })[0] : null;
        if (act === 'add-table') { addTable(layer); }
        if (act === 'edit-table') { editTable(sel); }
        if (act === 'retire-table') { setRetired(sel, null, true); }
        if (act === 'restore-table') { setRetired(sel, null, false); }
        if (act === 'delete-table') { remove(sel, null); }
        if (act === 'add-col') { editColumn(sel, null); }
        if (act === 'edit-col') { editColumn(sel, col); }
        if (act === 'retire-col') { setRetired(sel, col.id, true); }
        if (act === 'restore-col') { setRetired(sel, col.id, false); }
        if (act === 'delete-col') { remove(sel, col); }
      };
      var filter = main.querySelector('[data-test=table-filter]');
      filter.oninput = function () {
        state.tablesFilter = filter.value;
        var pos = filter.selectionStart;
        DMH.app.render();
        var f2 = state.root.querySelector('[data-test=table-filter]');
        f2.focus();
        f2.setSelectionRange(pos, pos);
      };
    }
  };
}(window.DMH = window.DMH || {}));
