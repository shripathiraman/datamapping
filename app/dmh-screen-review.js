/*
 * dmh-screen-review.js — Data Mapping Hub · Review queue (FR-26, FR-27; US-15)
 *
 * New mappings and changes to approved mappings that wait for review, oldest
 * first. For the selected item: what kind it is, who sent it and when, the
 * automatic checks, Current against Proposed for each part of the mapping,
 * and Approve & publish or Return with comment. Whoever submitted an item
 * cannot approve it (four eyes); they see Withdraw instead.
 *
 * Address: #dmh:review, #dmh:review/<mapping id>.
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
  function ctx() { return { master: master(), mappings: mappings(), config: config() }; }

  function queue() { return model.reviewQueue(mappings(), config(), state.user); }

  function itemHtml(m, on) {
    var p = model.proposed(m);
    var dom = model.get(config(), 'domains', p.domain);
    return '<li><a class="dmh-qitem' + (on ? ' dmh-qitem-on' : '') + '" href="' + ui.href('review', m.id) + '" data-test="queue-item" data-map="' + esc(m.id) + '">' +
      '<span class="dmh-mono">' + esc(m.id) + '</span> <b>' + esc(p.field) + '</b> ' +
      '<span class="dmh-badge" data-test="kind">' + (p.isChange ? 'Change' : 'New') + '</span>' +
      '<span class="dmh-muted">' + esc(dom ? dom.name : '') + ' · ' + esc(p.submittedBy || '') + ' · ' + esc(ui.when(p.submittedAt)) + '</span></a></li>';
  }

  function cell(t) { return t ? esc(t) : '<span class="dmh-muted">—</span>'; }

  function detailHtml(m) {
    var p = model.proposed(m);
    var live = p.isChange ? m : null;
    var rec = p;
    var checks = model.reviewChecks(rec, ctx()).map(function (c) {
      return '<li class="dmh-check-' + c.level + '" data-check="' + esc(c.check) + '" data-level="' + c.level + '">' +
        (c.level === 'ok' ? '✓' : c.level === 'warn' ? '!' : '✕') + ' ' + esc(c.text) + '</li>';
    }).join('');
    var rows = model.diff(live, rec, master(), config()).filter(function (r) { return r.current || r.proposed; }).map(function (r) {
      return '<tr class="' + (r.changed ? 'dmh-changed' : '') + '" data-row="' + esc(r.label) + '"' + (r.changed ? ' data-changed' : '') + '><th>' + esc(r.label) + '</th>' +
        (live ? '<td data-test="current">' + cell(r.current) + '</td>' : '') + '<td data-test="proposed">' + cell(r.proposed) + '</td></tr>';
    }).join('');
    var can = model.canDecide(config(), m, state.user);
    var mineToo = String(p.submittedBy || '').toLowerCase() === String(state.user || '').toLowerCase();
    var actions = can.ok
      ? '<div class="dmh-form">' + ui.row('Comment', 'comment', '<textarea name="comment" rows="3" data-test="comment"></textarea>', 'Required when you return it. Shown first to the submitter.') + '</div>' +
        '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="return" data-test="return" data-write>Return with comment</button>' +
        '<button type="button" class="dmh-btn dmh-primary" data-act="approve" data-test="approve" data-write>Approve &amp; publish</button></div>'
      : '<p class="dmh-note" data-test="four-eyes">' + esc(can.why) + '.</p>' +
        (mineToo ? '<div class="dmh-form-actions"><button type="button" class="dmh-btn" data-act="withdraw" data-test="withdraw" data-write>Withdraw</button></div>' : '');
    return '<div class="dmh-card" data-test="review-item" data-map="' + esc(m.id) + '">' +
      '<div class="dmh-eyebrow">' + (p.isChange ? 'Change to approved mapping' : 'New mapping') + ' · <span class="dmh-mono">' + esc(m.id) + '</span></div>' +
      '<h2>' + esc(p.field) + '</h2>' +
      '<p class="dmh-muted" data-test="sent">Sent by ' + esc(p.submittedBy || 'unknown') + ' ' + esc(ui.when(p.submittedAt)) +
      ' to ' + esc((p.reviewers || []).join(', ') || 'the reviewers') + '.' +
      (p.isChange ? ' Live version ' + esc(String(m.version || 1)) + ', approved by ' + esc(m.approvedBy || 'not recorded') + '.' : '') +
      ' <a class="dmh-link" href="' + ui.href('mapping', m.id) + '">Open the mapping page</a></p>' +
      '<h3>Automatic checks</h3><ul class="dmh-checks" data-test="checks">' + checks + '</ul>' +
      '<h3>' + (live ? 'Current and proposed' : 'Proposed') + '</h3>' +
      '<table class="dmh-table dmh-diff" data-test="diff"><thead><tr><th></th>' + (live ? '<th>Current</th>' : '') + '<th>Proposed</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      actions + '</div>';
  }

  function decide(m, act) {
    var now = new Date().toISOString();
    if (act === 'approve') {
      var rec = model.approve(m, state.user, now);
      var st = model.status(rec, master());
      return ui.save('mappings', [ui.put('mappings', rec, m)], m.id + ' approved and published · ' + (st === 'Complete' ? 'Complete' : 'Has gaps'));
    }
    if (act === 'return') {
      var box = state.root.querySelector('[data-test=comment]');
      var err = state.root.querySelector('[data-err=comment]');
      var r = model.returnWith(m, state.user, box ? box.value : '', now);
      if (!r) {
        if (err) { err.textContent = 'Write what has to change before you return it'; }
        if (box) { box.focus(); }
        return Promise.resolve(false);
      }
      return ui.save('mappings', [ui.put('mappings', r, m)], m.id + ' returned to ' + (model.proposed(m).submittedBy || 'the submitter'));
    }
    if (act === 'withdraw') {
      return ui.save('mappings', [ui.put('mappings', model.withdraw(m), m)], m.id + ' withdrawn; it is a draft again');
    }
    return Promise.resolve(false);
  }

  screens.review = {
    /** Top-bar count: items this user can decide on (US-15 AC-1). */
    count: function () {
      return queue().filter(function (m) { return model.canDecide(config(), m, state.user).ok; }).length;
    },
    render: function (main, route) {
      var list = queue();
      var sel = list.filter(function (m) { return m.id === route.id; })[0] || list[0] || null;
      main.innerHTML = '<div class="dmh-page-head"><h1>Review queue</h1><p>New mappings and changes waiting for your decision, oldest first.</p></div>' +
        (list.length
          ? '<div class="dmh-split"><aside class="dmh-side"><ul class="dmh-list dmh-queue" data-test="queue">' +
            list.map(function (m) { return itemHtml(m, sel && m.id === sel.id); }).join('') + '</ul></aside>' +
            '<section class="dmh-detail">' + detailHtml(sel) + '</section></div>'
          : '<div class="dmh-placeholder" data-test="queue-empty"><h2>Nothing is waiting for your review</h2>' +
            '<p><a class="dmh-link" href="' + ui.href('search') + '">Search mappings</a></p></div>');
      main.onclick = function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled || !sel) { return; }
        decide(sel, b.getAttribute('data-act'));
      };
    }
  };
}(window.DMH = window.DMH || {}));
