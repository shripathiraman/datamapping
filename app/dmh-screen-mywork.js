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
  function same(a, b) { return String(a || '').toLowerCase() === String(b || '').toLowerCase(); }
  function mine(m) { return same(m.createdBy, state.user) || same(m.submittedBy, state.user); }

  var TABS = [
    { id: 'drafts', label: 'Drafts', pick: function (m) { return (m.workflow === 'draft' || m.workflow === 'requested' || !m.workflow) && mine(m); } },
    { id: 'returned', label: 'Returned to me', pick: function (m) { return m.workflow === 'returned' && mine(m); } },
    { id: 'waiting', label: 'Waiting for review', pick: function (m) { return m.workflow === 'review' && same(m.submittedBy, state.user); } },
    { id: 'approved', label: 'Recently approved', pick: function (m) {
      return m.workflow === 'approved' && same(m.submittedBy, state.user) &&
        (!m.approvedAt || Date.now() - new Date(m.approvedAt).getTime() < 30 * 864e5);
    } }
  ];

  function items(tab) {
    return model.list(mappings(), 'mappings').filter(tab.pick).sort(function (a, b) {
      return String(b.updatedAt || '') < String(a.updatedAt || '') ? -1 : 1;
    });
  }

  function rowHtml(tab, m) {
    var st = model.status(m, master());
    var extra = '';
    if (tab.id === 'returned' && m.reviewComment) {
      extra = '<div class="dmh-note dmh-note-bad">' + esc(m.reviewComment.by || 'Reviewer') + ': ' + esc(m.reviewComment.text) + '</div>';
    }
    if (tab.id === 'waiting') {
      extra = '<div class="dmh-muted">With ' + esc((m.reviewers || []).join(', ') || 'no reviewer') + ' since ' + esc(ui.when(m.submittedAt)) + '</div>';
    }
    var acts = '';
    if (tab.id === 'drafts') {
      acts = '<a class="dmh-btn" href="' + ui.href('edit', m.id) + '" data-test="continue">Continue editing</a>' +
        (same(m.createdBy, state.user) ? '<button type="button" class="dmh-link dmh-link-bad" data-act="delete" data-write>Delete</button>' : '');
    }
    if (tab.id === 'returned') { acts = '<a class="dmh-btn dmh-primary" href="' + ui.href('edit', m.id) + '" data-test="fix">Fix &amp; resubmit</a>'; }
    if (tab.id === 'waiting') { acts = '<button type="button" class="dmh-btn" data-act="withdraw" data-write>Withdraw</button>'; }
    if (tab.id === 'approved') { acts = '<a class="dmh-link" href="' + ui.href('mapping', m.id) + '">View</a>'; }
    return '<li class="dmh-work" data-map="' + esc(m.id) + '" data-test="work-item"><div><span class="dmh-mono">' + esc(m.id) + '</span> <a class="dmh-strong" href="' + ui.href('mapping', m.id) + '">' + esc(m.field) + '</a> ' +
      '<span class="dmh-badge" data-test="work-status">' + esc(st) + '</span>' +
      '<div class="dmh-muted">Saved ' + esc(ui.when(m.updatedAt)) + '</div>' + extra + '</div><div class="dmh-actions">' + acts + '</div></li>';
  }

  screens.mywork = {
    count: function () {
      return items(TABS[0]).length + items(TABS[1]).length;
    },
    render: function (main, route) {
      var tab = TABS.filter(function (t) { return t.id === route.id; })[0] || TABS[0];
      var tabs = TABS.map(function (t) {
        return '<a class="dmh-tab' + (t === tab ? ' dmh-tab-on' : '') + '" href="' + ui.href('mywork', t.id) + '" data-tab="' + t.id + '">' +
          esc(t.label) + ' <span class="dmh-count">' + items(t).length + '</span></a>';
      }).join('');
      var list = items(tab);
      main.innerHTML = '<div class="dmh-page-head"><h1>My work</h1><p>Mappings you started or submitted.</p></div>' +
        '<div class="dmh-tabs" data-test="mywork-tabs">' + tabs + '</div>' +
        '<ul class="dmh-list dmh-worklist" data-test="mywork-list" data-tab="' + tab.id + '">' +
        (list.length ? list.map(function (m) { return rowHtml(tab, m); }).join('') : '<li class="dmh-empty">Nothing here.</li>') + '</ul>';

      main.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) { return; }
        var m = model.get(mappings(), 'mappings', b.closest('[data-map]').getAttribute('data-map'));
        if (!m) { return; }
        if (b.getAttribute('data-act') === 'delete') {
          ui.confirm('Delete draft ' + m.id + '?', '<p>"' + esc(m.field) + '" is removed. This cannot be undone.</p>', 'Delete', 'Cancel', true).then(function (ok) {
            if (ok) { ui.save('mappings', [ui.del('mappings', m)], 'Draft ' + m.id + ' deleted'); }
          });
        }
        if (b.getAttribute('data-act') === 'withdraw') {
          var n = model.clone(m);
          n.workflow = 'draft';
          ui.save('mappings', [ui.put('mappings', n, m)], m.id + ' withdrawn; it is a draft again');
        }
      };
    }
  };
}(window.DMH = window.DMH || {}));
