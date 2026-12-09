/*
 * tests/mock-env.js — TEST ONLY, never attach to Confluence.
 *
 * Replaces window.fetch with a fake Confluence so the hub runs in a plain
 * browser, as the Sprint Capacity Planner's mock does. Attachments of the hub
 * page live in localStorage, so two tabs of the same browser share them (two
 * people saving at once, US-28). The hub's own code files are served by the
 * test server.
 *
 * Switches, all in localStorage:
 *   dmh-mock-user        display name of the signed-in user
 *   dmh-mock-operations  'edit' (default) | 'view' (read-only) | 'none' (Confluence does not say)
 *   dmh-mock-xsrf        the XSRF header spelling this Confluence wants: 'no-check' (default) | 'nocheck'
 */
(function () {
  'use strict';

  var LS_ATT = 'dmh-mock-attachments';
  var PAGE_ID = '900100';
  var CODE = ['dmh-hub.css', 'dmh-hub.js'];

  var MOCK = window.DMH_MOCK = { requests: [] };

  function json(status, body) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: status, headers: { 'Content-Type': 'application/json' } }));
  }
  function text(status, body, type) {
    return Promise.resolve(new Response(body, { status: status, headers: { 'Content-Type': type || 'text/plain' } }));
  }

  function atts() {
    try { return JSON.parse(localStorage.getItem(LS_ATT) || '{}'); } catch (e) { return {}; }
  }
  function saveAtts(a) { localStorage.setItem(LS_ATT, JSON.stringify(a)); }
  function user() { return localStorage.getItem('dmh-mock-user') || 'Shripathi Raman'; }

  function attJson(a) {
    return {
      id: a.id, type: 'attachment', title: a.title,
      version: { number: a.version, when: a.when, by: { displayName: a.by } },
      _links: { download: '/download/attachments/' + PAGE_ID + '/' + encodeURIComponent(a.title) + '?version=' + a.version + '&api=v2' }
    };
  }

  function xsrfOk(init) {
    var want = localStorage.getItem('dmh-mock-xsrf') || 'no-check';
    return !!(init && init.headers && init.headers['X-Atlassian-Token'] === want);
  }

  function operations() {
    var mode = localStorage.getItem('dmh-mock-operations') || 'edit';
    if (mode === 'none') { return null; }
    var ops = [{ operation: 'read', targetType: 'page' }];
    if (mode === 'edit') { ops.push({ operation: 'update', targetType: 'page' }, { operation: 'create', targetType: 'attachment' }); }
    return ops;
  }

  function readFile(file) {
    if (/^image\//.test(file.type)) {
      return new Promise(function (resolve) {
        var r = new FileReader();
        r.onload = function () { resolve({ body: r.result, dataUrl: true }); };
        r.readAsDataURL(file);
      });
    }
    return file.text().then(function (t) { return { body: t, dataUrl: false }; });
  }

  function confluence(u, init) {
    var method = (init && init.method) || 'GET';
    var p = u.pathname;
    var m;
    MOCK.requests.push({ method: method, path: p + u.search, xsrf: init && init.headers && init.headers['X-Atlassian-Token'] });

    if ((m = /^\/rest\/api\/content\/(\d+)$/.exec(p)) && method === 'GET') {
      if (m[1] !== PAGE_ID) { return json(404, { message: 'No content' }); }
      var page = { id: PAGE_ID, type: 'page', title: 'Data Mapping Hub' };
      if (/operations/.test(u.searchParams.get('expand') || '')) {
        var ops = operations();
        if (ops) { page.operations = ops; }
      }
      return json(200, page);
    }

    if ((m = /^\/rest\/api\/content\/(\d+)\/child\/attachment(?:\/([^/]+)\/data)?$/.exec(p))) {
      var a = atts();
      if (method === 'GET') {
        var name = u.searchParams.get('filename');
        if (!name) {
          var list = Object.keys(a).map(function (k) { return attJson(a[k]); });
          CODE.forEach(function (n) { list.push({ id: 'code-' + n, title: n, version: { number: 1 } }); });
          return json(200, { results: list, size: list.length });
        }
        var f = a[name];
        return json(200, { results: f ? [attJson(f)] : [], size: f ? 1 : 0 });
      }
      if (method === 'POST') {
        if (!xsrfOk(init)) { return text(403, 'XSRF check failed'); }
        if ((localStorage.getItem('dmh-mock-operations') || 'edit') === 'view') { return text(403, 'Not permitted'); }
        var file = init.body.get('file');
        var isUpdate = !!m[2];
        return readFile(file).then(function (got) {
          var cur = atts();
          var prev = cur[file.name];
          if (isUpdate && !prev) { return text(404, 'no such attachment'); }
          var rec = {
            id: prev ? prev.id : 'att' + Math.floor(Math.random() * 1e9), title: file.name,
            version: prev ? prev.version + 1 : 1, when: new Date().toISOString(), by: user(),
            mediaType: file.type || 'application/octet-stream', body: got.body, dataUrl: got.dataUrl
          };
          cur[file.name] = rec;
          saveAtts(cur);
          return json(200, isUpdate ? attJson(rec) : { results: [attJson(rec)] });
        });
      }
    }

    if ((method === 'GET' || method === 'HEAD') && (m = /^\/download\/attachments\/(\d+)\/(.+)$/.exec(p))) {
      var nm = decodeURIComponent(m[2]);
      var g = atts()[nm];
      if (!g && CODE.indexOf(nm) !== -1) { return realFetch(u.href, init); }
      if (!g) { return text(404, 'no file'); }
      if (g.dataUrl) { return realFetch(g.body); }
      return text(200, g.body, g.mediaType);
    }
    return text(404, 'Mock Confluence has no route for ' + method + ' ' + p);
  }

  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input.url;
    var u = new URL(url, location.href);
    if (u.protocol !== 'data:' && (u.pathname.indexOf('/rest/api/content') === 0 || u.pathname.indexOf('/download/attachments/') === 0)) {
      return confluence(u, init);
    }
    return realFetch(input, init);
  };
}());
