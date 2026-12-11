/*
 * dmh-screen-mapping.js — Data Mapping Hub · one mapping and its lineage
 * (FR-11 to FR-14, FR-18; US-07)
 *
 * The header (field, ID, status, domain, description, "Derived field" tag,
 * Edit, See impact, Copy link), the end-to-end lineage in five columns from
 * the screens where data is entered to the portal screens, the details of the
 * selected item (with the screenshot and marker for a screen item), and who
 * owns and approved it, and when a change made in the source application
 * shows on each portal screen (FR-16; US-24).
 *
 * Address: #dmh:mapping/<mapping id>.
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

  var COLUMNS = [
    { key: 'sourceScreens', title: 'Source application screens', cls: 'appscreen' },
    { key: 'app', title: 'Application DB', cls: 'appdb' },
    { key: 'dwh', title: 'DWH DB', cls: 'dwh' },
    { key: 'ext', title: 'Extraction', cls: 'ext' },
    { key: 'portalScreens', title: 'Portal screens', cls: 'portal' }
  ];

  function tag(i) {
    if (i.kind === 'field') { return i.appName; }
    if (i.usedAs === 'Join key') { return 'Join key'; }
    if (i.usedAs === 'Filter') { return 'Filter'; }
    if (i.usedAs === 'Calc input') { return 'Calculation input'; }
    if (i.usedAs) { return i.usedAs; }
    return i.transform || i.rule || '';
  }

  function itemHtml(col, i, n, selKey) {
    var key = col.key + ':' + n;
    var title = i.kind === 'field' ? i.screenName + ' › ' + i.label : i.name;
    var extra = i.usedAs === 'Join key' && i.joinsTo ? '<span class="dmh-muted">= ' + esc(i.joinsTo.name) + '</span>'
      : i.usedAs === 'Filter' ? '<span class="dmh-muted dmh-mono">' + esc(i.condition) + '</span>'
        : i.type ? '<span class="dmh-muted">' + esc(i.type) + '</span>' : '';
    return '<button type="button" class="dmh-litem dmh-l-' + col.cls + (selKey === key ? ' dmh-litem-on' : '') + (i.retired ? ' dmh-litem-retired' : '') +
      '" data-item="' + esc(key) + '" data-name="' + esc(title) + '"><span class="dmh-litem-name">' + esc(title) + '</span>' +
      '<span class="dmh-tag" data-test="tag">' + esc(tag(i)) + '</span>' + extra + (i.retired ? '<span class="dmh-badge dmh-badge-bad">Retired</span>' : '') + '</button>';
  }

  function detailPanel(lin, selKey) {
    if (!selKey) { return '<p class="dmh-muted">Select an item to see its details.</p>'; }
    var p = selKey.split(':');
    var i = (lin[p[0]] || [])[Number(p[1])];
    if (!i) { return ''; }
    function row(label, v) { return v ? '<tr><th>' + esc(label) + '</th><td>' + v + '</td></tr>' : ''; }
    if (i.kind === 'field') {
      var pins = i.pin ? '<span class="dmh-pin dmh-pin-on" data-test="pin" style="left:' + (i.pin.x * 100) + '%;top:' + (i.pin.y * 100) + '%">' + esc(i.position) + '</span>' : '';
      return '<h3>' + esc(i.screenName) + ' › ' + esc(i.label) + '</h3><table class="dmh-kv">' +
        row('Application', esc(i.appName)) + row('Screen', '<a class="dmh-link" href="' + ui.href('screens', i.screen) + '">' + esc(i.screen) + '</a>') +
        row('Menu path', esc((i.navPath || []).join(' › '))) + row('Field', esc(i.position + ' · ' + i.label)) + '</table>' +
        (i.screenshot ? '<div class="dmh-shot" data-test="shot"><img alt="Screenshot of ' + esc(i.screenName) + '" data-shot="' + esc(i.screenshot.file) +
          '" data-ver="' + esc(i.screenshot.version) + '">' + pins + '</div>' + (i.pin ? '' : '<p class="dmh-hint">No marker placed for this field yet.</p>')
          : '<p class="dmh-hint">No screenshot for this screen yet.</p>');
    }
    var layer = model.layer(i.layer);
    var job = i.job ? model.get(config(), 'jobs', i.job) : null;
    return '<h3 class="dmh-mono">' + esc(i.name) + '</h3><table class="dmh-kv" data-test="item-detail">' +
      row('Layer', esc(layer ? layer.label : i.layer)) + row('Table', '<a class="dmh-link" href="' + ui.href('tables', i.table) + '">' + esc(i.tableName) + '</a>') +
      row('Column', esc(i.columnName)) + row('Data type', esc(i.type)) + row('Used as', esc(tag(i))) +
      row('Joins to', i.joinsTo ? esc(i.joinsTo.name) : '') + row('Condition', esc(i.condition)) +
      row('Transformation', esc(i.transform)) + row('Rule', i.rule ? '<span class="dmh-mono">' + esc(i.rule) + '</span>' : '') +
      row('Job', job ? esc(job.name + ' · ' + model.scheduleText(job.schedule)) : i.job ? esc(i.job + ' (removed)') : '') + '</table>' +
      '<p class="dmh-hint">Screenshots belong to screens: select a screen item to see one.</p>';
  }

  function copyLink() {
    var url = location.href;
    var done = function () { ui.toast('Link copied'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () { ui.alert('Copy this link', '<input class="dmh-wide" value="' + esc(url) + '" readonly>'); });
    } else {
      ui.alert('Copy this link', '<input class="dmh-wide" value="' + esc(url) + '" readonly>');
    }
    state.copiedLink = url;
  }

  /* ---- When will a change show on the portal? (FR-16; US-24) ---- */

  function localValue(d) {
    function two(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function parseLocal(v) {
    var x = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '');
    return x ? new Date(Number(x[1]), Number(x[2]) - 1, Number(x[3]), Number(x[4]), Number(x[5])) : null;
  }

  function timingCard(m) {
    if (!state.whenAt || state.whenAt.id !== m.id) { state.whenAt = { id: m.id, value: localValue(new Date()) }; }
    var at = parseLocal(state.whenAt.value) || new Date();
    var w = model.whenShows(m, master(), config(), at);
    var steps = '<li data-test="step-change">Change saved in the source application: <b>' + esc(model.whenText(w.at)) + '</b></li>' +
      '<li data-test="step-dwh">In the DWH DB by <b>' + esc(model.whenText(w.dwhAt)) + '</b> <span class="dmh-muted">(sync every ' + w.sync + ' min)</span></li>' +
      (w.notExtracted ? '<li data-test="step-ext">Not extracted yet: it does not reach the extraction layer.</li>'
        : w.jobs.map(function (j) {
          return '<li data-test="step-job">Extraction: <b>' + esc(j.name) + '</b> ' + (j.runAt ? 'runs <b>' + esc(model.whenText(j.runAt)) + '</b>' : '<span class="dmh-warn-text">has no schedule, so the time cannot be worked out</span>') +
            ' <span class="dmh-muted">(' + esc(j.schedule) + ')</span></li>';
        }).join('')) +
      w.screens.map(function (x) {
        return '<li data-test="step-portal" data-screen="' + esc(x.screen) + '">Portal: <b>' + esc(x.screenName) + '</b> (' + esc(x.fields.join(', ')) + ') ' +
          (x.showsAt ? 'from <b>' + esc(model.whenText(x.showsAt)) + '</b>, after ' + esc(x.jobs.join(', '))
            : w.notExtracted ? 'not reached' : '<span class="dmh-warn-text">cannot be worked out</span>') +
          (x.showsAt && !x.exact && w.jobs.length > 1 ? ' <span class="dmh-muted" data-test="not-exact">(waits for every job of the mapping: set the screen’s extraction tables in the Screen registry for an exact time)</span>' : '') + '</li>';
      }).join('');
    return '<div class="dmh-card" data-test="timing"><h2>When will a change show on the portal?</h2>' +
      '<div class="dmh-inline"><label class="dmh-label" for="dmh-when-at">Change made at</label>' +
      '<input id="dmh-when-at" type="datetime-local" value="' + esc(state.whenAt.value) + '" data-test="when-at"></div>' +
      '<ol class="dmh-steps-list" data-test="when-steps">' + steps + '</ol>' +
      '<p class="dmh-note" data-test="when-answer">' + esc(w.answer) + '</p>' +
      '<p class="dmh-hint">Based on the jobs register and the DWH sync interval in Admin settings. Job run times are not known, so allow for the run itself.</p></div>';
  }

  screens.mapping = {
    render: function (main, route) {
      var m = model.get(mappings(), 'mappings', route.id);
      if (!m) {
        main.innerHTML = '<div class="dmh-placeholder" data-test="not-found"><h2>Mapping ' + esc(route.id || '') + ' not found</h2>' +
          '<p><a class="dmh-link" href="' + ui.href('search') + '">Search mappings</a></p></div>';
        return;
      }
      if (!state.mapSel || state.mapSel.id !== m.id) { state.mapSel = { id: m.id, key: null }; }
      var lin = model.lineage(m, master(), config());
      var status = model.status(m, master(), config());
      var dom = model.get(config(), 'domains', m.domain);
      var editable = model.canEdit(m);
      var p = model.proposed(m);
      var editBtn = editable
        ? '<a class="dmh-btn" href="' + ui.href('edit', m.id) + '" data-test="edit" data-write>' + (model.isLive(m) && !m.pending ? 'Change mapping' : 'Edit mapping') + '</a>'
        : '<button type="button" class="dmh-btn" disabled data-test="edit" title="' + (p.isChange ? 'A change is waiting for review' : 'Waiting for review') +
          ': withdraw it from My work to change it">Edit mapping</button>';
      var decide = model.canDecide(config(), m, state.user).ok
        ? ' <a class="dmh-btn dmh-primary" href="' + ui.href('review', m.id) + '" data-test="open-review">Review it</a>' : '';
      var bar = '';
      if (p.isChange) {
        var words = { draft: 'is a draft', requested: 'is a draft', review: 'is waiting for review', returned: 'was returned for changes' }[p.workflow] || 'is open';
        bar = '<div class="dmh-note" data-test="status-bar" data-kind="change">A change to this mapping ' + words +
          (p.editedBy ? ' (' + esc(p.editedBy) + ')' : '') + '. This page shows the approved version until the change is approved. ' +
          (editable ? '<a class="dmh-btn" href="' + ui.href('edit', m.id) + '" data-write data-test="continue-change">Continue the change</a>' : '') + decide + '</div>';
      } else if (!model.isLive(m) && editable && m.workflow !== 'requested') {
        bar = '<div class="dmh-note" data-test="status-bar">' + (m.workflow === 'returned' ? 'Returned to ' + esc(m.submittedBy || 'the submitter') + ' for changes. ' : 'This is a draft. ') +
          '<button type="button" class="dmh-btn dmh-primary" data-act="submit-step" data-write data-test="bar-submit">Submit for review</button> ' +
          '<a class="dmh-btn" href="' + ui.href('edit', m.id) + '" data-write data-test="bar-edit">Edit</a></div>';
      } else if (m.workflow === 'review') {
        bar = '<div class="dmh-note" data-test="status-bar">Waiting for review by ' + esc((m.reviewers || []).join(', ') || 'a reviewer') +
          (m.submittedAt ? ' since ' + esc(ui.when(m.submittedAt)) : '') + '.' + decide + '</div>';
      }
      var re = status === 'Needs re-check' ? model.recheck(m, master(), config()) : [];
      var verifyFor = re.length ? (model.settings(config()).currentRelease || re[re.length - 1].release.name) : '';
      if (re.length) {
        var changed = re.map(function (x) {
          return '<li data-test="recheck-release"><b>' + esc(x.release.name) + '</b> (live ' + esc(ui.when(x.release.liveAt)) + ') changed ' +
            x.objects.map(function (k) { return '<span class="dmh-mono">' + esc(model.objectLabel(master(), config(), k)) + '</span>'; }).join(', ') + '</li>';
        }).join('');
        bar = '<div class="dmh-note dmh-note-warn" data-test="recheck-banner"><b>Needs re-check.</b> Last verified for ' +
          esc(m.verifiedRelease || 'no release recorded') + '. Since then:<ul class="dmh-plain">' + changed + '</ul>' +
          'If the mapping is still right, mark it verified. If not, change it: the change goes through review as usual. ' +
          '<button type="button" class="dmh-btn dmh-primary" data-act="verify" data-write data-test="mark-verified">Mark verified for ' + esc(verifyFor) + '</button>' +
          (editable ? ' <a class="dmh-btn" href="' + ui.href('edit', m.id) + '" data-write data-test="recheck-edit">' + (m.pending ? 'Continue the change' : 'Change mapping') + '</a>' : '') +
          '</div>' + bar;
      }
      var cols = COLUMNS.map(function (c) {
        var list = lin[c.key];
        var empty = c.key === 'ext' && m.notExtracted ? 'Not extracted yet (gap)' : 'Nothing recorded';
        return '<div class="dmh-lcol" data-col="' + c.key + '"><h3 class="dmh-l-' + c.cls + '-text">' + esc(c.title) + ' <span class="dmh-count">' + list.length + '</span></h3>' +
          (list.map(function (i, n) { return itemHtml(c, i, n, state.mapSel.key); }).join('') || '<p class="dmh-empty">' + esc(empty) + '</p>') + '</div>';
      }).join('<div class="dmh-lflow" aria-hidden="true">→</div>');
      main.innerHTML = '<div class="dmh-card dmh-maphead" data-test="mapping-head"><div>' +
        '<div class="dmh-eyebrow">' + esc(dom ? dom.name : 'No domain') + ' · <span class="dmh-mono">' + esc(m.id) + '</span></div>' +
        '<h1>' + esc(m.field) + ' <span class="dmh-badge' + (status === 'Complete' ? ' dmh-badge-ok' : status === 'Gap' || status === 'Needs re-check' ? ' dmh-badge-warn' : '') + '" data-test="status">' + esc(status) + '</span>' +
        (lin.derived ? ' <span class="dmh-badge" data-test="derived">Derived field</span>' : '') + '</h1>' +
        (m.description ? '<p>' + esc(m.description) + '</p>' : '') +
        (m.cr ? '<p class="dmh-muted">' + esc(m.cr) + (m.targetRelease ? ' · target ' + esc(m.targetRelease) : '') + '</p>' : '') + '</div>' +
        '<div class="dmh-head-actions">' + editBtn +
        '<a class="dmh-btn" href="' + ui.href('impact', m.id) + '" data-test="see-impact">See impact</a>' +
        '<button type="button" class="dmh-btn" data-act="copy" data-test="copy-link">Copy link</button></div></div>' + bar +
        '<div class="dmh-card"><h2>End-to-end lineage</h2><p class="dmh-muted" data-test="summary">' + esc(lin.summary) + '</p>' +
        '<div class="dmh-lineage" data-test="lineage">' + cols + '</div></div>' + timingCard(m) +
        '<div class="dmh-two"><div class="dmh-card" data-test="detail-panel">' + detailPanel(lin, state.mapSel.key) + '</div>' +
        '<div class="dmh-card" data-test="ownership"><h2>Ownership</h2><table class="dmh-kv">' +
        '<tr><th>Business owner</th><td data-test="owner">' + esc(m.owner || (dom ? dom.owner + ' (domain owner)' : '—')) + '</td></tr>' +
        '<tr><th>Approved by</th><td data-test="approver">' + esc(m.approvedBy || (m.workflow === 'approved' ? 'Not recorded' : 'Not approved yet')) + '</td></tr>' +
        '<tr><th>Last verified release</th><td data-test="verified">' + esc(m.verifiedRelease || 'Not verified yet') +
          (m.verifiedBy ? ' <span class="dmh-muted">(' + esc(m.verifiedBy) + ', ' + esc(ui.when(m.verifiedAt)) + ')</span>' : '') + '</td></tr>' +
        '<tr><th>Version</th><td data-test="version">' + esc(String(m.version || (model.isLive(m) ? 1 : 0) || '—')) + '</td></tr>' +
        '<tr><th>Last saved</th><td>' + esc((m.updatedBy || '') + (m.updatedAt ? ', ' + ui.when(m.updatedAt) : '')) + '</td></tr></table></div></div>';

      main.querySelectorAll('img[data-shot]').forEach(function (img) {
        DMH.store.imageUrl(img.getAttribute('data-shot'), Number(img.getAttribute('data-ver'))).then(function (u) { img.src = u; },
          function () { img.alt = 'Screenshot could not be loaded'; });
      });
      var whenInput = main.querySelector('[data-test=when-at]');
      if (whenInput) {
        whenInput.onchange = function () { if (whenInput.value) { state.whenAt.value = whenInput.value; DMH.app.render(); } };
      }
      main.onclick = function (e) {
        var it = e.target.closest('[data-item]');
        if (it) { state.mapSel.key = it.getAttribute('data-item'); DMH.app.render(); return; }
        if (e.target.closest('[data-act=copy]')) { copyLink(); }
        var v = e.target.closest('[data-act=verify]');
        if (v && !v.disabled) {
          v.disabled = true;
          var rec = model.markVerified(m, verifyFor, state.user, new Date().toISOString());
          ui.save('mappings', [ui.put('mappings', rec, m)], 'Verified for ' + verifyFor + ' by you. Version ' + rec.version + ' saved.');
        }
        if (e.target.closest('[data-act=submit-step]')) {
          // Submitting goes through the wizard's last step, where the checks and the reviewer are shown (US-16 AC-4).
          state.wiz = null;
          state.openStep = { id: m.id, step: 5 };
          ui.go('edit', m.id);
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
