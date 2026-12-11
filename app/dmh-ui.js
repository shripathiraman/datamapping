/*
 * dmh-ui.js — Data Mapping Hub · shared user interface
 *
 * The top bar (same on every screen), routing by address (#dmh:<screen>/<id>,
 * so links can be shared and Back works), in-page dialogs (never a browser
 * pop-up), the conflict dialog of FR-38, toasts, read-only mode (FR-39), and
 * ui.save, the one way screens save changed records.
 *
 * Every value that comes from a data file, from Confluence or from the user
 * goes through ui.esc before it reaches innerHTML.
 */
(function (DMH) {
  'use strict';

  var ui = DMH.ui = {};
  var model = DMH.model;
  var state = DMH.state = DMH.state || {};

  /* ------------------------------------------------------------------ */
  /* Text                                                                */
  /* ------------------------------------------------------------------ */

  ui.esc = function (v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var esc = ui.esc;

  /** "09 Dec 2026, 05:40" in the viewer's time zone. */
  ui.when = function (iso) {
    if (!iso) { return ''; }
    var d = new Date(iso);
    if (isNaN(d)) { return ''; }
    var m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function two(n) { return n < 10 ? '0' + n : '' + n; }
    return two(d.getDate()) + ' ' + m[d.getMonth()] + ' ' + d.getFullYear() + ', ' + two(d.getHours()) + ':' + two(d.getMinutes());
  };

  /** Comma or line separated names -> trimmed list without blanks or repeats. */
  ui.names = function (text) {
    var seen = {};
    return String(text || '').split(/[,;\n]/).map(function (s) { return s.trim(); }).filter(function (s) {
      var k = s.toLowerCase();
      if (!s || seen[k]) { return false; }
      seen[k] = true;
      return true;
    });
  };

  /** A labelled form row with room for its error message. */
  ui.row = function (label, name, control, hint) {
    return '<label class="dmh-row" data-row="' + esc(name) + '"><span class="dmh-label">' + esc(label) + '</span>' + control +
      (hint ? '<span class="dmh-hint">' + esc(hint) + '</span>' : '') + '<span class="dmh-err" data-err="' + esc(name) + '"></span></label>';
  };

  /** Show { field: message } on a form; returns true when there were none. verb: "save" (default) or "continue". */
  ui.showErrors = function (form, errors, verb) {
    form.querySelectorAll('[data-err]').forEach(function (el) { el.textContent = ''; });
    form.querySelectorAll('.dmh-invalid').forEach(function (el) { el.classList.remove('dmh-invalid'); });
    var keys = Object.keys(errors || {});
    keys.forEach(function (k) {
      var el = form.querySelector('[data-err="' + k + '"]') || form.querySelector('[data-err="_form"]');
      if (el) { el.textContent = (el.textContent ? el.textContent + ' ' : '') + errors[k]; }
      var input = form.querySelector('[name="' + k + '"]');
      if (input) { input.classList.add('dmh-invalid'); }
    });
    var sum = form.querySelector('[data-test=form-summary]');
    if (sum) {
      sum.textContent = keys.length ? 'Fix ' + keys.length + ' field' + (keys.length > 1 ? 's' : '') + ' before you ' + (verb || 'save') + '.' : '';
      sum.hidden = !keys.length;
    }
    return !keys.length;
  };

  /* ------------------------------------------------------------------ */
  /* Dialogs (in the page, never window.confirm)                         */
  /* ------------------------------------------------------------------ */

  function dialogEl() {
    var d = state.root.querySelector('dialog.dmh-dialog');
    if (!d) {
      d = document.createElement('dialog');
      d.className = 'dmh-dialog';
      d.setAttribute('data-test', 'confirm');
      state.root.appendChild(d);
    }
    return d;
  }

  /**
   * Open a dialog. buttons: [{ label, act, primary, danger }].
   * onAct(act, dialog) may return false to keep the dialog open (e.g. form errors),
   * or a Promise (the dialog waits for it). Resolves the act that closed it.
   */
  ui.modal = function (title, bodyHtml, buttons, onAct) {
    var d = dialogEl();
    d.innerHTML = '<form method="dialog" class="dmh-dialog-form"><h2>' + esc(title) + '</h2>' +
      '<div class="dmh-dialog-body" data-test="confirm-msg">' + bodyHtml + '</div>' +
      '<div class="dmh-dialog-actions">' + buttons.map(function (b) {
        return '<button type="button" class="dmh-btn' + (b.primary ? ' dmh-primary' : '') + (b.danger ? ' dmh-danger' : '') +
          '" data-act="' + esc(b.act) + '">' + esc(b.label) + '</button>';
      }).join('') + '</div></form>';
    delete d.dataset.answered;
    return new Promise(function (resolve) {
      var busy = false;
      function close(act) {
        d.close();
        resolve(act);
      }
      d.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || busy) { return; }
        var act = b.getAttribute('data-act');
        var r = onAct ? onAct(act, d) : true;
        if (r && typeof r.then === 'function') {
          busy = true;
          r.then(function (ok) { busy = false; if (ok !== false) { close(act); } }, function () { busy = false; });
          return;
        }
        if (r !== false) { close(act); }
      };
      d.oncancel = function (e) { e.preventDefault(); close(buttons[buttons.length - 1].act); };
      if (!d.open) { d.showModal(); }
      var first = d.querySelector('input, select, textarea');
      if (first) { first.focus(); }
    });
  };

  /** Yes / no question. Resolves true for OK. */
  ui.confirm = function (title, html, okLabel, cancelLabel, danger) {
    return ui.modal(title, html, [
      { label: okLabel || 'OK', act: 'confirm-ok', primary: !danger, danger: !!danger },
      { label: cancelLabel || 'Cancel', act: 'confirm-cancel' }
    ]).then(function (act) { return act === 'confirm-ok'; });
  };

  /** Plain message with one button. */
  ui.alert = function (title, html) {
    return ui.modal(title, html, [{ label: 'OK', act: 'confirm-ok', primary: true }]);
  };

  /** What a record is, in words, for messages. */
  ui.describe = function (coll, r) {
    r = r || {};
    switch (coll) {
      case 'tables': return 'Table ' + model.tableName(r);
      case 'screens': return 'Screen ' + r.id + (r.name ? ' (' + r.name + ')' : '');
      case 'screenFields': return 'Field "' + (r.label || r.id) + '"';
      case 'domains': return 'Domain ' + (r.name || r.id);
      case 'jobs': return 'Job ' + (r.name || r.id);
      case 'apps': return 'Application ' + (r.name || r.id);
      case 'settings': return 'Hub settings';
      case 'releases': return 'Release ' + (r.name || r.id);
      case 'crs': return r.key || r.id;
      case 'analyses': return 'Saved analysis ' + (r.name || r.id);
      case 'mappings': return 'Mapping ' + r.id + (r.field ? ' ' + r.field : '');
      default: return coll + ' ' + r.id;
    }
  };

  function short(v) {
    if (v == null || v === '') { return '(empty)'; }
    var s = typeof v === 'string' ? v : JSON.stringify(v);
    return s.length > 120 ? s.slice(0, 117) + '...' : s;
  }

  /**
   * FR-38: someone else changed the same record. Show both versions and ask,
   * per record, which to keep. Resolves the conflicts with .choice set;
   * rejects with err.cancelled when the user cancels.
   */
  ui.resolveConflicts = function (conflicts) {
    var html = '<p>While you were editing, someone else saved the same ' + (conflicts.length > 1 ? 'records' : 'record') +
      '. Choose which version to keep. Nothing has been saved yet.</p>' +
      conflicts.map(function (c, i) {
        var mine = c.change.op === 'delete' ? null : c.change.record;
        var theirs = c.theirs;
        var keys = {};
        [mine, theirs].forEach(function (r) { Object.keys(r || {}).forEach(function (k) { keys[k] = true; }); });
        var rows = Object.keys(keys).filter(function (k) {
          return ['rev', 'updatedBy', 'updatedAt', 'id'].indexOf(k) === -1 &&
            JSON.stringify((mine || {})[k]) !== JSON.stringify((theirs || {})[k]);
        }).map(function (k) {
          return '<tr><td>' + esc(k) + '</td><td>' + esc(mine ? short(mine[k]) : '(deleted)') + '</td><td>' +
            esc(theirs ? short(theirs[k]) : '(deleted)') + '</td></tr>';
        }).join('');
        return '<div class="dmh-conflict" data-test="conflict"><h3>' + esc(ui.describe(c.change.coll, theirs || mine)) + '</h3>' +
          '<p class="dmh-muted">Saved by ' + esc((theirs && theirs.updatedBy) || 'someone else') +
          (theirs && theirs.updatedAt ? ', ' + esc(ui.when(theirs.updatedAt)) : '') + '</p>' +
          '<table class="dmh-table"><thead><tr><th></th><th>Yours</th><th>Theirs</th></tr></thead><tbody>' + rows + '</tbody></table>' +
          '<label class="dmh-choice"><input type="radio" name="c' + i + '" value="mine" checked> Keep mine</label>' +
          '<label class="dmh-choice"><input type="radio" name="c' + i + '" value="theirs"> Keep theirs</label></div>';
      }).join('');
    var answered = null;
    return ui.modal('Someone else changed this', html, [
      { label: 'Save my choices', act: 'confirm-ok', primary: true },
      { label: 'Cancel', act: 'confirm-cancel' }
    ], function (act, d) {
      if (act === 'confirm-ok') {
        answered = conflicts.map(function (c, i) {
          var r = d.querySelector('input[name="c' + i + '"]:checked');
          c.choice = r ? r.value : 'mine';
          return c;
        });
      }
      return true;
    }).then(function (act) {
      if (act !== 'confirm-ok') {
        var err = new Error('Not saved');
        err.cancelled = true;
        throw err;
      }
      return answered;
    });
  };

  /* ------------------------------------------------------------------ */
  /* Toasts                                                              */
  /* ------------------------------------------------------------------ */

  ui.toast = function (text, bad) {
    var t = state.root.querySelector('.dmh-toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'dmh-toast';
      t.setAttribute('data-test', 'toast');
      t.setAttribute('role', 'status');
      state.root.appendChild(t);
    }
    t.textContent = text;
    t.classList.toggle('dmh-toast-bad', !!bad);
    t.hidden = false;
    clearTimeout(ui._toastTimer);
    ui._toastTimer = setTimeout(function () { t.hidden = true; }, bad ? 8000 : 3500);
  };

  /* ------------------------------------------------------------------ */
  /* Saving                                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Save changed records into one data file (fileKey: config, master, mappings).
   * Updates state, shows "Saved" (or why not), re-renders the screen.
   * Resolves true when something was saved. resolver replaces the conflict
   * dialog (it may reject with err.quiet to fail without a message).
   */
  ui.save = function (fileKey, changes, okText, resolver) {
    if (state.canWrite === false) {
      ui.toast('Read-only: you do not have Add Attachment permission on this page.', true);
      return Promise.resolve(false);
    }
    var name = model.FILES[fileKey];
    return DMH.store.commit(name, changes, resolver || ui.resolveConflicts).then(function (r) {
      state.files[fileKey] = { doc: model.normalise(r.doc), meta: r.meta };
      ui.toast(r.kept ? (okText || 'Saved') : 'Kept the other version; nothing of yours was saved');
      DMH.app.refreshRoles();
      DMH.app.render();
      return r.kept > 0;
    }, function (err) {
      if (err.quiet) { return false; }
      if (err.cancelled) { ui.toast('Not saved'); return false; }
      ui.toast('Not saved: ' + err.message + (err.status === 403 ? ' (no permission to add attachments?)' : ''), true);
      return false;
    });
  };

  /** A change for ui.save: put a record (new or edited). */
  ui.put = function (coll, record, original) {
    return { coll: coll, id: record.id, op: 'put', record: record, baseRev: original ? (original.rev || 0) : 0 };
  };

  /** A change for ui.save: delete a record. */
  ui.del = function (coll, record) {
    return { coll: coll, id: record.id, op: 'delete', baseRev: record.rev || 0 };
  };

  /** Download bytes or text as a file (exports, templates). */
  ui.download = function (name, data, mime) {
    var blob = new Blob([data], { type: mime || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  };

  /** Export rows (header first) as an .xlsx file (US-06). */
  ui.exportXlsx = function (name, sheet, rows) {
    ui.download(name, DMH.xlsx.table(sheet, rows), DMH.xlsx.MIME);
    ui.toast('Exported ' + (rows.length - 1) + ' row' + (rows.length === 2 ? '' : 's') + ' to ' + name);
  };

  /** Today as yyyy-mm-dd, for file names. */
  ui.today = function () {
    var d = new Date();
    function two(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  };

  /* ------------------------------------------------------------------ */
  /* Frame: top bar, read-only note, routing                             */
  /* ------------------------------------------------------------------ */

  /** Top-bar items (PRD Screens and navigation). Screens not built yet show disabled. */
  ui.NAV = [
    { id: 'search', label: 'Search' },
    { id: 'browse', label: 'Browse fields' },
    { id: 'impact', label: 'Impact analysis' },
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'review', label: 'Review queue' },
    { id: 'mywork', label: 'My work' },
    { id: 'screens', label: 'Screen registry' },
    { id: 'tables', label: 'Tables' },
    { id: 'releases', label: 'Releases & CRs' }
  ];

  /** Current route from the address: { screen, id }. */
  ui.route = function () {
    var m = /^#dmh:([a-z]+)(?:\/(.*))?$/.exec(location.hash || '');
    if (!m) { return { screen: 'search', id: null }; }
    return { screen: m[1], id: m[2] ? decodeURIComponent(m[2]) : null };
  };

  /** Address of a screen, e.g. ui.href('screens', 'APPA-INV-03'). */
  ui.href = function (screen, id) {
    return '#dmh:' + screen + (id ? '/' + encodeURIComponent(id) : '');
  };

  ui.go = function (screen, id) {
    var h = ui.href(screen, id);
    if (location.hash === h) { DMH.app.render(); } else { location.hash = h; }
  };

  ui.frame = function (route) {
    var built = DMH.screens || {};
    var nav = ui.NAV.map(function (n) {
      var on = n.id === route.screen || !!(built[route.screen] && built[route.screen].nav === n.id);
      if (!built[n.id]) {
        return '<span class="dmh-nav dmh-nav-off" title="Coming in a later increment" data-nav="' + esc(n.id) + '">' + esc(n.label) + '</span>';
      }
      var count = built[n.id].count ? built[n.id].count() : 0;
      return '<a class="dmh-nav' + (on ? ' dmh-nav-on' : '') + '" href="' + ui.href(n.id) + '" data-nav="' + esc(n.id) + '">' + esc(n.label) +
        (count ? ' <span class="dmh-count" data-test="nav-count">' + count + '</span>' : '') + '</a>';
    }).join('');
    var gear = state.isAdmin
      ? '<a class="dmh-nav dmh-gear' + (route.screen === 'admin' ? ' dmh-nav-on' : '') + '" href="' + ui.href('admin') +
        '" data-nav="admin" data-test="gear" title="Admin settings">&#9881; Admin</a>' : '';
    var ro = state.canWrite === false
      ? '<div class="dmh-readonly" data-test="readonly">Read-only - you do not have Add Attachment permission on this page.</div>' : '';
    return '<header class="dmh-top"><div class="dmh-brand">Data Mapping Hub</div><nav class="dmh-navs">' + nav + gear + '</nav>' +
      '<div class="dmh-top-actions">' + (built['import'] && state.canWrite !== false
        ? '<a class="dmh-btn" href="' + ui.href('import') + '" data-test="import">Import</a>'
        : '<button type="button" class="dmh-btn" disabled data-test="import">Import</button>') +
      (built.edit && state.canWrite !== false
        ? '<a class="dmh-btn dmh-primary" href="' + ui.href('edit', 'new') + '" data-test="new-mapping">New mapping</a>'
        : '<button type="button" class="dmh-btn dmh-primary" disabled data-test="new-mapping">New mapping</button>') + '</div></header>' +
      ro + '<main class="dmh-main" data-test="main"></main>';
  };

  /** Disable every control marked data-write when the user may not save (FR-39). */
  ui.applyReadOnly = function (el) {
    if (state.canWrite !== false) { return; }
    el.querySelectorAll('[data-write]').forEach(function (b) {
      b.disabled = true;
      b.title = 'Read-only: you do not have Add Attachment permission on this page';
    });
  };
}(window.DMH = window.DMH || {}));
