/*
 * dmh-screen-mywork.js — Data Mapping Hub · My work (FR-37, first part)
 *
 * Where a saved draft is found again (US-12 AC-3). Tabs: Drafts (with
 * Requested items), Returned to me, Waiting for review (Withdraw), Recently
 * approved. The top-bar count is drafts plus returned items.
 *
 * Address: #dmh:mywork, #dmh:mywork/<tab>.
 */
(function (DMH) {
  'use strict';

  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;
  var esc = ui.esc;
  var screens = DMH.screens = DMH.screens || {};

  function mappings() { return state.files.mappings.doc; }
  function master() { return state.files.master.doc; }
  function config() { return state.files.config.doc; }
  function same(a, b) { return String(a || '').toLowerCase() === String(b || '').toLowerCase(); }
  function mine(w) { return same(w.isChange ? w.editedBy : w.createdBy, state.user) || same(w.submittedBy, state.user); }
  /** The version being worked on: a pending change to an approved mapping, or the mapping itself. */
  function work(m) { return model.proposed(m); }
  function flow(m) { var w = work(m); return w.isChange || m.workflow !== 'approved' ? w.workflow || 'draft' : null; }

  var TABS = [
    { id: 'drafts', label: 'Drafts', pick: function (m) { return (flow(m) === 'draft' || flow(m) === 'requested') && mine(work(m)); } },
    { id: 'returned', label: 'Returned to me', pick: function (m) { return flow(m) === 'returned' && mine(work(m)); } },
    { id: 'waiting', label: 'Waiting for review', pick: function (m) { return flow(m) === 'review' && same(work(m).submittedBy, state.user); } },
    { id: 'approved', label: 'Recently approved', pick: function (m) {
      return m.workflow === 'approved' && same(m.submittedBy, state.user) &&
        (!m.approvedAt || Date.now() - new Date(m.approvedAt).getTime() < 30 * 864e5);
    } }
  ];

  /** Import batches I submitted that wait or came back (FR-31). */
  function myBatches(tab) {
    var wf = tab.id === 'waiting' ? 'review' : tab.id === 'returned' ? 'returned' : null;
    if (!wf) { return []; }
    return [state.files.mappings.doc, state.files.master.doc].reduce(function (a, d) { return a.concat(model.list(d, 'imports')); }, [])
      .filter(function (b) { return b.workflow === wf && same(b.submittedBy, state.user); });
  }

  function batchRowHtml(tab, b) {
    var k = model.imports.kind(b.kind);
    var extra = tab.id === 'returned' && b.reviewComment
      ? '<div class="dmh-note dmh-note-bad" data-test="work-comment">' + esc(b.reviewComment.by || 'Reviewer') + ': ' + esc(b.reviewComment.text) + '</div>'
      : '<div class="dmh-muted" data-test="with">With ' + esc((b.reviewers || []).join(', ') || 'no reviewer') + ' since ' + esc(ui.when(b.submittedAt)) + '</div>';
    var acts = tab.id === 'waiting'
      ? '<a class="dmh-btn" href="' + ui.href('review', b.id) + '">Open</a>'
      : '<a class="dmh-btn dmh-primary" href="' + ui.href('import') + '" data-test="reimport">Import a corrected file</a>' +
        '<button type="button" class="dmh-link" data-act="close-batch" data-batch="' + esc(b.id) + '" data-write>Close</button>';
    return '<li class="dmh-work" data-map="' + esc(b.id) + '" data-test="work-item"><div><span class="dmh-mono">' + esc(b.id) + '</span> <b>' + esc(k.label) + ' import</b> ' +
      '<span class="dmh-badge">Batch · ' + b.counts.importable + ' rows</span><div class="dmh-muted">' + esc(b.file) + '</div>' + extra + '</div><div class="dmh-actions">' + acts + '</div></li>';
  }

  function items(tab) {
    return model.list(mappings(), 'mappings').filter(tab.pick).sort(function (a, b) {
      return String(b.updatedAt || '') < String(a.updatedAt || '') ? -1 : 1;
    });
  }

  function rowHtml(tab, m) {
    var w = work(m);
    var st = tab.id === 'approved' ? model.status(m, master(), config()) : model.status(w, master(), config());
    var extra = '';
    if (tab.id === 'returned' && w.reviewComment) {
      extra = '<div class="dmh-note dmh-note-bad" data-test="work-comment">' + esc(w.reviewComment.by || 'Reviewer') + ': ' + esc(w.reviewComment.text) + '</div>';
    }
    if (tab.id === 'waiting') {
      extra = '<div class="dmh-muted" data-test="with">With ' + esc((w.reviewers || []).join(', ') || 'no reviewer') + ' since ' + esc(ui.when(w.submittedAt)) + '</div>';
    }
    var acts = '';
    if (tab.id === 'drafts') {
      var del = w.isChange
        ? (same(w.editedBy, state.user) ? '<button type="button" class="dmh-link dmh-link-bad" data-act="discard" data-write>Discard change</button>' : '')
        : (same(m.createdBy, state.user) ? '<button type="button" class="dmh-link dmh-link-bad" data-act="delete" data-write>Delete</button>' : '');
      acts = '<a class="dmh-btn" href="' + ui.href('edit', m.id) + '" data-test="continue">Continue editing</a>' + del;
    }
    if (tab.id === 'returned') { acts = '<a class="dmh-btn dmh-primary" href="' + ui.href('edit', m.id) + '" data-test="fix">Fix &amp; resubmit</a>'; }
    if (tab.id === 'waiting') { acts = '<button type="button" class="dmh-btn" data-act="withdraw" data-write>Withdraw</button>'; }
    if (tab.id === 'approved') { acts = '<a class="dmh-link" href="' + ui.href('mapping', m.id) + '">View</a>'; }
    return '<li class="dmh-work" data-map="' + esc(m.id) + '" data-test="work-item"><div><span class="dmh-mono">' + esc(m.id) + '</span> <a class="dmh-strong" href="' + ui.href('mapping', m.id) + '">' + esc(w.field) + '</a> ' +
      '<span class="dmh-badge" data-test="work-status">' + esc(st) + '</span>' +
      (w.isChange && tab.id !== 'approved' ? ' <span class="dmh-badge" data-test="change-tag">Change to approved</span>' : '') +
      '<div class="dmh-muted">Saved ' + esc(ui.when(w.editedAt || m.updatedAt)) + '</div>' + extra + '</div><div class="dmh-actions">' + acts + '</div></li>';
  }

  screens.mywork = {
    count: function () {
      return items(TABS[0]).length + items(TABS[1]).length + myBatches(TABS[1]).length;
    },
    render: function (main, route) {
      var tab = TABS.filter(function (t) { return t.id === route.id; })[0] || TABS[0];
      var tabs = TABS.map(function (t) {
        return '<a class="dmh-tab' + (t === tab ? ' dmh-tab-on' : '') + '" href="' + ui.href('mywork', t.id) + '" data-tab="' + t.id + '">' +
          esc(t.label) + ' <span class="dmh-count">' + (items(t).length + myBatches(t).length) + '</span></a>';
      }).join('');
      var list = items(tab);
      var bl = myBatches(tab);
      main.innerHTML = '<div class="dmh-page-head"><h1>My work</h1><p>Mappings you started or submitted.</p></div>' +
        '<div class="dmh-tabs" data-test="mywork-tabs">' + tabs + '</div>' +
        '<ul class="dmh-list dmh-worklist" data-test="mywork-list" data-tab="' + tab.id + '">' +
        (list.length + bl.length ? bl.map(function (b) { return batchRowHtml(tab, b); }).join('') + list.map(function (m) { return rowHtml(tab, m); }).join('')
          : '<li class="dmh-empty">Nothing here.</li>') + '</ul>';

      main.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        if (b.getAttribute('data-act') === 'close-batch') {
          var id = b.getAttribute('data-batch');
          var key = model.get(state.files.mappings.doc, 'imports', id) ? 'mappings' : 'master';
          var bt = model.get(state.files[key].doc, 'imports', id);
          var closed = model.clone(bt);
          closed.workflow = 'closed';
          ui.save(key, [ui.put('imports', closed, bt)], id + ' closed');
          return;
        }
        var m = model.get(mappings(), 'mappings', b.closest('[data-map]').getAttribute('data-map'));
        if (!m) { return; }
        if (b.getAttribute('data-act') === 'delete') {
          ui.confirm('Delete draft ' + m.id + '?', '<p>"' + esc(m.field) + '" is removed. This cannot be undone.</p>', 'Delete', 'Cancel', true).then(function (ok) {
            if (ok) { ui.save('mappings', [ui.del('mappings', m)], 'Draft ' + m.id + ' deleted'); }
          });
        }
        if (b.getAttribute('data-act') === 'discard') {
          ui.confirm('Discard your change to ' + m.id + '?', '<p>The approved version of "' + esc(m.field) + '" stays as it is.</p>', 'Discard change', 'Keep it', true).then(function (ok) {
            if (ok) { ui.save('mappings', [ui.put('mappings', model.withoutPending(m), m)], 'Change to ' + m.id + ' discarded'); }
          });
        }
        if (b.getAttribute('data-act') === 'withdraw') {
          ui.save('mappings', [ui.put('mappings', model.withdraw(m), m)], m.id + ' withdrawn; it is a draft again');
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
