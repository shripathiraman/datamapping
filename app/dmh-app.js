/*
 * dmh-app.js — Data Mapping Hub · start-up
 *
 * Loaded last (build.py order), so every screen has registered itself in
 * DMH.screens. Reads the data files and the user's permission, then shows the
 * screen named in the address and follows the address from then on.
 */
(function (DMH) {
  'use strict';

  var app = DMH.app = {};
  var model = DMH.model;
  var ui = DMH.ui;
  var state = DMH.state;

  /** Show the current route. Screens draw into <main>. */
  app.render = function () {
    var route = ui.route();
    var screens = DMH.screens || {};
    if (!screens[route.screen] || (route.screen === 'admin' && !state.isAdmin)) {
      route = { screen: 'screens', id: null };
    }
    state.route = route;
    var root = state.root;
    root.querySelector('.dmh-frame').innerHTML = ui.frame(route);
    var main = root.querySelector('[data-test=main]');
    screens[route.screen].render(main, route);
    ui.applyReadOnly(main);
  };

  /** Re-read who is admin after config changes. */
  app.refreshRoles = function () {
    state.isAdmin = state.canWrite !== false && model.isAdmin(state.files.config.doc, state.user);
  };

  app.start = function (root) {
    state.root = root;
    root.classList.add('dmh');
    root.innerHTML = '<div class="dmh-frame"><div class="dmh-loading">Loading the Data Mapping Hub...</div></div>';
    state.user = DMH.store.currentUser();
    state.files = {};
    var keys = Object.keys(model.FILES);
    Promise.all([DMH.store.canWrite()].concat(keys.map(function (k) { return DMH.store.load(model.FILES[k]); })))
      .then(function (r) {
        state.canWrite = r[0];
        keys.forEach(function (k, i) {
          state.files[k] = { doc: model.normalise(r[i + 1].data), meta: r[i + 1].meta };
        });
        app.refreshRoles();
        root.setAttribute('data-test', 'ready');
        window.addEventListener('hashchange', function (e) {
          if (!(/^#dmh:/.test(location.hash) || !location.hash)) { return; }
          // A screen with unsaved work (the wizard, FR-20) may stop the move and ask first.
          if (state.leaving && state.leaving(e)) { return; }
          app.render();
        });
        window.addEventListener('beforeunload', function (e) {
          // Leaving the Confluence page itself: only the browser can ask then.
          if (state.unsaved && state.unsaved()) { e.preventDefault(); e.returnValue = ''; }
        });
        app.render();
      }, function (err) {
        root.querySelector('.dmh-frame').innerHTML = '<div class="dmh-loaderror" data-test="data-error"><b>The hub data could not be read.</b><br>' +
          ui.esc(err.message) + '<br>Reload the page. If it keeps failing, check that you may view the attachments of this page.</div>';
      });
  };

}(window.DMH = window.DMH || {}));
