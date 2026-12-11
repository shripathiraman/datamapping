/*
 * dmh-screen-releases.js — Data Mapping Hub · Releases & CRs (FR-35; US-22)
 * and the page of one CR
 *
 * Hub admins and change managers register releases (name, go-live date,
 * Planned or Live) and, under each, CRs (key, title, Jira link, and the
 * objects the CR changes). A CR page lists those objects, the mappings
 * created or changed for it with their review status, and the impact
 * analyses saved for it (US-21). Go live shows in a dialog how many mappings will be flagged Needs
 * re-check, then makes the release Live and current in one save.
 *
 * Address: #dmh:releases, #dmh:cr/<CR key>.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function master() { return state.files.master.doc; }
  function config() { return state.files.config.doc; }
  function mappings() { return state.files.mappings.doc; }
  function canManage() { return state.canWrite !== false && model.canManageReleases(config(), state.user); }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /** "12 Jan 2027" from yyyy-mm-dd. */
  function day(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    if (!m) { return d || ''; }
    return Number(m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1];
  }

  /** Words for where a mapping of a CR is: its review status. */
  function reviewText(m, key) {
    var forChange = m.pending && String(m.pending.cr || '').toLowerCase() === String(key).toLowerCase();
    var w = forChange ? model.proposed(m) : m;
    var st = model.status(w, master(), config());
    if (forChange && w.workflow !== 'approved') { return 'Change ' + (st === 'In review' ? 'in review' : st.toLowerCase()); }
    return st === 'Gap' ? 'Has gaps' : st;
  }

  /* ---- Release form ---- */

  function editRelease(r) {
    var isNew = !r;
    r = r || { status: 'Planned' };
    ui.modal(isNew ? 'Add a release' : 'Edit release ' + r.name, '<form class="dmh-form" novalidate>' +
      ui.row('Release name *', 'name', '<input name="name" value="' + esc(r.name || '') + '" autocomplete="off">', 'As in Jira, e.g. R25.2') +
      ui.row('Go-live date *', 'goLive', '<input name="goLive" type="date" value="' + esc(r.goLive || '') + '">') + '</form>', [
      { label: isNew ? 'Add release' : 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, dlg) {
      if (act !== 'ok') { return true; }
      var f = dlg.querySelector('form');
      var n = model.clone(r);
      n.id = r.id || model.newId('REL', function (id) { return !!model.get(config(), 'releases', id); });
      n.name = f.name.value.trim();
      n.goLive = f.goLive.value;
      n.status = r.status || 'Planned';
      if (!ui.showErrors(f, model.checkRelease(config(), n))) { return false; }
      return ui.save('config', [ui.put('releases', n, isNew ? null : r)], isNew ? 'Release ' + n.name + ' added' : 'Release saved');
    });
  }

  /* ---- CR form ---- */

  /** Lines of TABLE.COLUMN, screen IDs, field IDs or job names -> { keys, unmatched } (as in impact analysis). */
  function readObjects(text) {
    var all = model.impactObjects(master(), config());
    var keys = [], unmatched = [];
    String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).forEach(function (l) {
      var hit = all.filter(function (o) { return o.label.toLowerCase() === l.toLowerCase(); });
      if (!hit.length) { hit = model.matchObjects(l, all); }
      if (!hit.length) { unmatched.push(l); return; }
      hit.forEach(function (o) { if (keys.indexOf(o.key) === -1) { keys.push(o.key); } });
    });
    return { keys: keys, unmatched: unmatched };
  }

  /* ---- CR title from Jira (FR-36; US-22 AC-5) ---- */

  var jiraResult = null;   // the last lookup of the open dialog: { key, status: found | notFound | unavailable }

  /** Look the typed key up in Jira; fill title and link unless typed by hand. Never blocks saving. */
  function lookup(dlg) {
    var f = dlg.querySelector('form');
    var note = dlg.querySelector('[data-test=jira-note]');
    var key = String(f.key.value || '').trim().toUpperCase();
    if (!key || !DMH.jira) { return; }
    note.textContent = 'Looking up ' + key + ' in Jira…';
    note.className = 'dmh-hint';
    DMH.jira.lookupCr(key).then(function (res) {
      if (String(f.key.value || '').trim().toUpperCase() !== key) { return; }   // the key changed meanwhile
      if (res.found) {
        if (!f.title.value.trim() || f.title.dataset.auto) { f.title.value = res.title; f.title.dataset.auto = '1'; }
        if (res.link && (!f.link.value.trim() || f.link.dataset.auto)) { f.link.value = res.link; f.link.dataset.auto = '1'; }
        note.textContent = 'Found in Jira: ' + res.title + (res.status ? ' · ' + res.status : '');
        note.className = 'dmh-hint dmh-ok-text';
        jiraResult = { key: key, status: 'found' };
      } else {
        // an earlier lookup's title and link belong to another key: clear them, keep what was typed by hand (Codex, PR 25)
        ['title', 'link'].forEach(function (n) { if (f[n].dataset.auto) { f[n].value = ''; delete f[n].dataset.auto; } });
        note.textContent = res.note;
        note.className = 'dmh-hint dmh-warn-text';
        if (res.authUrl) {
          var a = document.createElement('a');
          a.href = res.authUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = ' Allow access';
          a.setAttribute('data-test', 'jira-allow');
          note.appendChild(a);
        }
        jiraResult = { key: key, status: res.kind === 'notFound' || res.kind === 'noPermission' ? 'notFound' : 'unavailable' };
      }
    });
  }

  function editCr(c, releaseId) {
    jiraResult = null;
    var isNew = !c;
    c = c || { release: releaseId || '' };
    var planned = model.releases(config()).filter(function (r) { return r.status !== 'Live' || r.id === c.release; });
    var cur = model.get(config(), 'releases', c.release);
    // A CR of a live release stays there: Go live froze it on that release (Codex finding on PR 19).
    var locked = !isNew && cur && cur.status === 'Live';
    var lines = (c.objects || []).map(function (k) { return model.objectLabel(master(), config(), k); }).join('\n');
    ui.modal(isNew ? 'Add a CR' : 'Edit ' + c.key, '<form class="dmh-form" novalidate>' +
      ui.row('CR key *', 'key', '<input name="key" value="' + esc(c.key || '') + '" placeholder="CR-2481" autocomplete="off"' + (isNew ? '' : ' readonly') + '>',
        isNew ? 'As in Jira. The hub never writes to Jira.' : 'The key cannot change: mappings refer to it.') +
      '<div class="dmh-jira-row"><button type="button" class="dmh-btn" data-act="jira-lookup" data-test="jira-lookup">Look up in Jira</button>' +
        '<span class="dmh-hint" data-test="jira-note" aria-live="polite"></span></div>' +
      ui.row('Title', 'title', '<input name="title" value="' + esc(c.title || '') + '" autocomplete="off">') +
      ui.row('Release *', 'release', '<select name="release"' + (locked ? ' disabled' : '') + '><option value="">Choose release</option>' + planned.map(function (r) {
        return '<option value="' + esc(r.id) + '"' + (r.id === c.release ? ' selected' : '') + '>' + esc(r.name + ' · ' + day(r.goLive)) + '</option>';
      }).join('') + '</select>', locked ? cur.name + ' is live, so this CR stays in it.' : '') +
      ui.row('Jira link', 'link', '<input name="link" value="' + esc(c.link || '') + '" placeholder="https://jira.example.com/browse/CR-2481" autocomplete="off">') +
      ui.row('Objects this CR changes', 'objects', '<textarea name="objects" rows="5" data-test="cr-objects">' + esc(lines) + '</textarea>',
        'One per line: TABLE.COLUMN, a table, a screen ID, a field ID or a job. The columns and fields of mappings made for this CR count too, without listing them here.') +
      '</form>', [
      { label: isNew ? 'Add CR' : 'Save', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act, dlg) {
      if (act === 'jira-lookup') { lookup(dlg); return false; }
      if (act !== 'ok') { return true; }
      var f = dlg.querySelector('form');
      var n = model.clone(c);
      n.key = String(f.key.value || '').trim().toUpperCase();
      n.id = c.id || n.key;
      n.title = f.title.value.trim();
      n.release = locked ? c.release : f.release.value;
      n.link = f.link.value.trim();
      if (jiraResult && jiraResult.key === n.key) { n.jira = { status: jiraResult.status, at: new Date().toISOString() }; }
      var objs = readObjects(f.objects.value);
      n.objects = objs.keys;
      var e = model.checkCr(config(), n, isNew);
      if (!isNew && c.release === n.release) { delete e.release; }   // a CR of a live release can still be edited
      if (objs.unmatched.length) { e.objects = 'Not found in the registers: ' + objs.unmatched.join(', '); }
      if (!ui.showErrors(f, e)) { return false; }
      return ui.save('config', [ui.put('crs', n, isNew ? null : c)], isNew ? n.key + ' added' : n.key + ' saved');
    });
    var dlg = document.querySelector('dialog[open]');
    var form = dlg && dlg.querySelector('form');
    if (form) {
      if (isNew) { form.key.addEventListener('change', function () { lookup(dlg); }); }
      ['title', 'link'].forEach(function (n) { form[n].addEventListener('input', function () { delete form[n].dataset.auto; }); });
    }
  }

  /* ---- Go live (US-22 AC-3, AC-4) ---- */

  function goLive(r) {
    var p = model.goLivePreview(r, config(), mappings(), master());
    var crs = p.crs.length ? p.crs.join(', ') : 'no CRs';
    var body;
    if (!p.objects.length) {
      body = '<p class="dmh-note dmh-note-warn" data-test="golive-empty"><b>Nothing will be flagged.</b> ' + esc(r.name) + ' has ' + esc(crs) +
        ', and none of them lists an object or has a mapping made for it. Add the objects to its CRs first if the release changes tables, columns, screens or jobs.</p>' +
        '<p>Go live anyway? ' + esc(r.name) + ' becomes the current release.</p>';
    } else {
      var list = p.flagged.slice(0, 15).map(function (m) {
        return '<li><span class="dmh-mono">' + esc(m.id) + '</span> ' + esc(m.field) + '</li>';
      }).join('');
      body = '<p data-test="golive-count"><b>' + plural(p.flagged.length, 'mapping') + ' will be flagged Needs re-check.</b></p>' +
        '<p class="dmh-muted">' + esc(r.name) + ' (' + esc(crs) + ') changes ' + plural(p.objects.length, 'object') + '. Complete mappings that use one of them, ' +
        'other than those made for these CRs, are flagged until someone marks them verified.</p>' +
        (list ? '<ul class="dmh-plain" data-test="golive-list">' + list + (p.flagged.length > 15 ? '<li class="dmh-muted">and ' + (p.flagged.length - 15) + ' more</li>' : '') + '</ul>' : '') +
        '<p>' + esc(r.name) + ' becomes the current release. Go live cannot be undone.</p>';
    }
    ui.modal('Go live with ' + r.name + '?', body, [
      { label: 'Go live', act: 'ok', primary: true }, { label: 'Cancel', act: 'cancel' }
    ], function (act) {
      if (act !== 'ok') { return true; }
      var now = new Date().toISOString();
      var live = model.goLive(r, p, state.user, now);
      var stored = model.get(config(), 'settings', 'main');
      var s = model.clone(stored) || { id: 'main' };
      s.currentRelease = r.name;
      return ui.save('config', [ui.put('releases', live, r), ui.put('settings', s, stored)],
        r.name + ' is live · ' + plural(p.flagged.length, 'mapping') + ' flagged Needs re-check');
    });
  }

  function remove(coll, rec, what) {
    ui.confirm('Delete ' + what + '?', '<p>' + esc(what) + ' is removed from the hub. Mappings that name it keep the name as text.</p>', 'Delete', 'Cancel', true)
      .then(function (ok) { return ok && ui.save('config', [ui.del(coll, rec)], what + ' deleted'); })
      .then(function (done) { if (done && coll === 'crs') { ui.go('releases'); } });
  }

  /* ---- Releases list ---- */

  function releaseCard(r, current) {
    var crs = model.crs(config(), r.id);
    var manage = canManage();
    var live = r.status === 'Live';
    var rows = crs.map(function (c) {
      var maps = model.crMappings(mappings(), c.key);
      var objs = model.crObjectKeys(c, mappings(), config());
      return '<tr data-test="cr-row" data-cr="' + esc(c.key) + '"><td><a class="dmh-link dmh-mono" href="' + ui.href('cr', c.key) + '">' + esc(c.key) + '</a></td>' +
        '<td>' + esc(c.title || '') + '</td><td>' + plural(maps.length, 'mapping') + '</td><td>' + plural(objs.length, 'object') + '</td></tr>';
    }).join('');
    var actions = manage ? (live ? '' :
      '<button type="button" class="dmh-btn" data-act="add-cr" data-rel="' + esc(r.id) + '" data-write data-test="add-cr">Add CR</button>' +
      '<button type="button" class="dmh-btn" data-act="edit-rel" data-rel="' + esc(r.id) + '" data-write data-test="edit-release">Edit</button>' +
      (crs.length ? '' : '<button type="button" class="dmh-btn dmh-danger" data-act="del-rel" data-rel="' + esc(r.id) + '" data-write data-test="delete-release">Delete</button>') +
      '<button type="button" class="dmh-btn dmh-primary" data-act="go-live" data-rel="' + esc(r.id) + '" data-write data-test="go-live">Go live</button>') : '';
    return '<div class="dmh-card" data-test="release" data-release="' + esc(r.name) + '"><div class="dmh-card-head"><div>' +
      '<h2>' + esc(r.name) + ' <span class="dmh-badge' + (live ? ' dmh-badge-ok' : '') + '" data-test="release-status">' + esc(live ? 'Live' : 'Planned') + '</span>' +
      (current ? ' <span class="dmh-badge" data-test="current">Current release</span>' : '') + '</h2>' +
      '<p class="dmh-muted">Go-live ' + esc(day(r.goLive)) + (live ? ' · went live ' + esc(ui.when(r.liveAt)) + (r.liveBy ? ' by ' + esc(r.liveBy) : '') +
        ' · ' + plural((r.objects || []).length, 'object') + ' changed' : '') + '</p></div>' +
      '<div class="dmh-head-actions">' + actions + '</div></div>' +
      (rows ? '<table class="dmh-table"><thead><tr><th>CR</th><th>Title</th><th>Mappings</th><th>Objects changed</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<p class="dmh-empty">No CRs yet.</p>') + '</div>';
  }

  screens.releases = {
    render: function (main) {
      var list = model.releases(config()).slice().reverse();
      var cur = model.settings(config()).currentRelease;
      var manage = canManage();
      main.innerHTML = '<div class="dmh-page-head"><div class="dmh-card-head"><div><h1>Releases &amp; CRs</h1>' +
        '<p>Releases and their change requests. Go live flags the mappings a release changed as Needs re-check. Jira stays the owner of CRs: the hub only links to them.</p>' +
        '<p data-test="current-release">Current release: <b>' + esc(cur || 'none yet') + '</b></p></div>' +
        '<div class="dmh-head-actions">' + (manage ? '<button type="button" class="dmh-btn dmh-primary" data-act="add-rel" data-write data-test="add-release">Add release</button>' : '') +
        '</div></div>' + (manage ? '' : '<p class="dmh-muted" data-test="manage-note">Hub admins and change managers register releases and CRs.</p>') + '</div>' +
        (list.length ? list.map(function (r) { return releaseCard(r, r.name === cur); }).join('')
          : '<div class="dmh-placeholder" data-test="no-releases"><p>No releases yet.' + (manage ? ' Add the next release, then its CRs.' : '') + '</p></div>');
      main.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        var act = b.getAttribute('data-act');
        var r = model.get(config(), 'releases', b.getAttribute('data-rel'));
        if (act === 'add-rel') { editRelease(null); }
        if (act === 'edit-rel' && r) { editRelease(r); }
        if (act === 'del-rel' && r) { remove('releases', r, 'Release ' + r.name); }
        if (act === 'add-cr' && r) { editCr(null, r.id); }
        if (act === 'go-live' && r) { goLive(r); }
      };
    }
  };

  /* ---- One CR (US-22 AC-2) ---- */

  screens.cr = {
    nav: 'releases',
    render: function (main, route) {
      var c = model.crOf(config(), route.id);
      if (!c) {
        main.innerHTML = '<div class="dmh-placeholder" data-test="not-found"><h2>' + esc(route.id || 'CR') + ' is not registered</h2>' +
          '<p><a class="dmh-link" href="' + ui.href('releases') + '">Releases &amp; CRs</a></p></div>';
        return;
      }
      var r = model.get(config(), 'releases', c.release);
      var maps = model.crMappings(mappings(), c.key);
      var keys = model.crObjectKeys(c, mappings(), config());
      var listed = c.objects || [];
      var manage = canManage();
      var saved = model.analyses(config(), { cr: c.key });
      var fromAnalysis = [];
      saved.forEach(function (a) { (a.objects || []).forEach(function (k) { if (fromAnalysis.indexOf(k) === -1) { fromAnalysis.push(k); } }); });
      var objs = keys.map(function (k) {
        return '<li data-test="cr-object"><span class="dmh-mono">' + esc(model.objectLabel(master(), config(), k)) + '</span> <span class="dmh-tag">' +
          (listed.indexOf(k) !== -1 ? 'listed on the CR' : fromAnalysis.indexOf(k) !== -1 ? 'from a saved analysis' : 'from a mapping') + '</span></li>';
      }).join('');
      var savedRows = saved.map(function (a) {
        var n = ((a.result && a.result.rows) || []).length;
        return '<li data-test="cr-analysis" data-analysis="' + esc(a.id) + '"><a class="dmh-link" href="' + ui.href('analysis', a.id) + '">' + esc(a.name) + '</a> ' +
          '<span class="dmh-muted">' + plural(n, 'mapping') + ' affected · saved by ' + esc(a.savedBy || '') + ', ' + esc(ui.when(a.savedAt)) + '</span></li>';
      }).join('');
      var rows = maps.map(function (m) {
        return '<tr data-test="cr-mapping" data-map="' + esc(m.id) + '"><td><a class="dmh-link" href="' + ui.href('mapping', m.id) + '">' + esc(m.field) + '</a>' +
          '<div class="dmh-muted dmh-mono">' + esc(m.id) + '</div></td><td data-test="review-status">' + esc(reviewText(m, c.key)) + '</td>' +
          '<td>' + esc(m.version ? 'v' + m.version : '') + '</td></tr>';
      }).join('');
      main.innerHTML = '<div class="dmh-card dmh-maphead" data-test="cr-head"><div>' +
        '<div class="dmh-eyebrow"><a class="dmh-link" href="' + ui.href('releases') + '">Releases &amp; CRs</a> · ' + esc(r ? r.name + ' (' + (r.status === 'Live' ? 'Live' : 'Planned') + ')' : 'no release') + '</div>' +
        '<h1><span class="dmh-mono">' + esc(c.key) + '</span> ' + esc(c.title || '') + '</h1>' +
        (/^https?:\/\//i.test(c.link || '') ? '<p><a class="dmh-link" href="' + esc(c.link) + '" target="_blank" rel="noopener noreferrer" data-test="jira-link">Open in Jira</a></p>' : '') +
        (c.jira && c.jira.status === 'notFound' ? '<p class="dmh-warn-text" data-test="jira-not-found">Not found in Jira when it was added (' + esc(ui.when(c.jira.at)) + '): saved as typed.</p>' : '') + '</div>' +
        '<div class="dmh-head-actions">' + (manage ? '<button type="button" class="dmh-btn" data-act="edit" data-write data-test="edit-cr">Edit</button>' +
          (r && r.status !== 'Live' ? '<button type="button" class="dmh-btn dmh-danger" data-act="delete" data-write data-test="delete-cr">Delete</button>' : '') : '') +
        (keys.length ? '<button type="button" class="dmh-btn" data-act="impact" data-test="cr-impact">Impact analysis for this CR</button>' : '') + '</div></div>' +
        '<div class="dmh-two"><div class="dmh-card" data-test="cr-objects-card"><h2>Objects this CR changes <span class="dmh-count">' + keys.length + '</span></h2>' +
        (objs ? '<ul class="dmh-plain">' + objs + '</ul>' : '<p class="dmh-empty">None listed and no mapping made for it yet. Go live of its release flags nothing for this CR.</p>') + '</div>' +
        '<div class="dmh-card" data-test="cr-analyses"><h2>Saved impact analyses <span class="dmh-count">' + saved.length + '</span></h2>' +
        (savedRows ? '<ul class="dmh-plain">' + savedRows + '</ul>' : '<p class="dmh-empty">None saved for this CR yet. In Impact analysis, use Save this analysis and link it to ' + esc(c.key) + '.</p>') + '</div></div>' +
        '<div class="dmh-card"><h2>Mappings created or changed for it <span class="dmh-count">' + maps.length + '</span></h2>' +
        (rows ? '<table class="dmh-table" data-test="cr-mappings"><thead><tr><th>Mapping</th><th>Status</th><th>Version</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : '<p class="dmh-empty">No mapping names this CR yet. Pick it as Linked CR in the mapping wizard.</p>') + '</div>';
      main.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        var act = b.getAttribute('data-act');
        if (act === 'edit') { editCr(c); }
        if (act === 'delete') { remove('crs', c, c.key); }
        if (act === 'impact') {
          // US-19 AC-3: the CR's objects are the start list.
          state.impact = { keys: keys.slice(), change: 'logic', newType: '', view: 'ba', unmatched: [], from: null, cr: c.key };
          ui.go('impact');
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
