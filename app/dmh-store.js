/*
 * dmh-store.js — Data Mapping Hub · JSON attachments and screenshots on the hub page
 *
 * Reads and writes the hub's data files (dmh-config.json, dmh-master.json,
 * dmh-mappings.json) and screenshots as attachments of the page the macro
 * sits on, through the Confluence REST API. The Confluence calls are those of
 * the Sprint Capacity Planner's scp-store.js (XSRF header with one retry,
 * attachment versions, Add Attachment permission).
 *
 * What is new here is store.commit (FR-38): many people edit the hub at once,
 * so a save sends only the records the user changed. If the file changed since
 * it was loaded, the hub re-reads it, re-applies those records on top and
 * saves again; only when someone else changed the SAME record does the user
 * get asked which version to keep.
 */
(function (DMH) {
  'use strict';

  var store = DMH.store = {};
  var model = DMH.model;

  function meta(name) {
    var m = document.querySelector('meta[name="' + name + '"]');
    return m ? m.getAttribute('content') || '' : '';
  }

  store.contextPath = function () { return meta('ajs-context-path'); };
  store.pageId = function () { return meta('ajs-page-id'); };

  /** Name of the signed-in Confluence user, as Confluence prints it in the page. */
  store.currentUser = function () {
    return meta('ajs-current-user-fullname') || meta('ajs-remote-user') || '';
  };

  function api(path) {
    return store.contextPath() + '/rest/api/content/' + encodeURIComponent(store.pageId()) + path;
  }

  /**
   * Atlassian documents the XSRF header spelled both "no-check" and "nocheck",
   * and the wrong one makes every write fail with 403. Send one, and on a 403
   * retry once with the other: a 403 means nothing was written, so the retry
   * is safe. The spelling that works is remembered for the rest of the visit.
   */
  var XSRF = ['no-check', 'nocheck'];

  store.write = function (url, init) {
    function attempt(i) {
      var headers = {};
      Object.keys(init.headers || {}).forEach(function (k) { headers[k] = init.headers[k]; });
      headers['X-Atlassian-Token'] = XSRF[i];
      var opts = { method: init.method || 'POST', credentials: 'same-origin', cache: 'no-store', headers: headers, body: init.body };
      return fetch(url, opts).then(function (res) {
        if (res.status === 403 && i + 1 < XSRF.length) { return attempt(i + 1); }
        if (res.status !== 403 && i > 0) { XSRF = [XSRF[i], XSRF[0]]; }
        return res;
      });
    }
    return attempt(0);
  };

  function check(res, what) {
    if (!res.ok) {
      var err = new Error(what + ' failed (HTTP ' + res.status + ')');
      err.status = res.status;
      throw err;
    }
    return res;
  }

  function describe(att) {
    var v = att.version || {};
    return {
      id: att.id,
      version: v.number || 0,
      by: (v.by && (v.by.displayName || v.by.username)) || '',
      when: v.when || '',
      download: att._links && att._links.download
    };
  }

  /** Attachment metadata, or null when the file does not exist yet. */
  store.info = function (filename) {
    return fetch(api('/child/attachment?filename=' + encodeURIComponent(filename) + '&expand=version'), {
      credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' }
    }).then(function (res) {
      return check(res, 'Reading ' + filename).json();
    }).then(function (body) {
      var att = body && body.results && body.results[0];
      return att ? describe(att) : null;
    });
  };

  /** Load a JSON attachment: { data, meta }, or { data: null, meta: null } when it does not exist yet. */
  store.load = function (filename) {
    return store.info(filename).then(function (info) {
      if (!info) { return { data: null, meta: null }; }
      return fetch(store.contextPath() + info.download, { credentials: 'same-origin', cache: 'no-store' })
        .then(function (res) { return check(res, 'Downloading ' + filename).json(); })
        .then(function (data) { return { data: data, meta: info }; });
    });
  };

  /** Upload a file as a new attachment or a new version of it. Resolves the fresh meta. */
  function upload(filename, blob, comment) {
    return store.info(filename).then(function (current) {
      var form = new FormData();
      form.append('file', blob, filename);
      form.append('minorEdit', 'true');
      form.append('comment', comment || 'Saved by Data Mapping Hub');
      var path = current ? '/child/attachment/' + encodeURIComponent(current.id) + '/data' : '/child/attachment';
      return store.write(api(path), { method: 'POST', headers: { 'Accept': 'application/json' }, body: form })
        .then(function (res) { return check(res, 'Saving ' + filename); })
        .then(function () { return store.info(filename); });
    });
  }

  /**
   * Save a whole JSON attachment, only if it is still at expectedVersion
   * (0 = must not exist). Otherwise rejects with err.conflict = true.
   */
  store.save = function (filename, data, expectedVersion) {
    return store.info(filename).then(function (current) {
      var currentVersion = current ? current.version : 0;
      if (currentVersion !== (expectedVersion || 0)) {
        var err = new Error(filename + ' changed since it was opened');
        err.conflict = true;
        throw err;
      }
      return upload(filename, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    });
  };

  /**
   * Save changed records into a data file (FR-38).
   *
   * changes   [{ coll, id, op, record, baseRev }] (see model.applyChanges)
   * resolve   function (conflicts) -> Promise of the same conflicts, each with
   *           choice 'mine' or 'theirs' set by the user (an in-page dialog)
   *
   * Resolves { doc, meta } of the file as saved. Rejects when the user cancels
   * (err.cancelled) or after 3 attempts lost to other savers (err.busy).
   */
  store.commit = function (filename, changes, resolve, attempt) {
    attempt = attempt || 1;
    var who = store.currentUser();
    return store.load(filename).then(function (cur) {
      var res = model.applyChanges(cur.data, changes, who, new Date().toISOString());
      if (res.conflicts.length) {
        return resolve(res.conflicts).then(function (answered) {
          var keep = changes.filter(function (ch) {
            var c = answered.filter(function (a) { return a.change === ch; })[0];
            if (!c) { return true; }
            if (c.choice === 'mine') { ch.force = true; return true; }
            return false;   // theirs: drop my change of that record
          });
          if (!keep.length) { return { doc: model.normalise(cur.data), meta: cur.meta, kept: 0 }; }
          return store.commit(filename, keep, resolve, attempt);
        });
      }
      return store.save(filename, res.doc, cur.meta ? cur.meta.version : 0).then(function (meta) {
        return { doc: res.doc, meta: meta, kept: res.applied };
      }, function (err) {
        if (err.conflict && attempt < 3) { return store.commit(filename, changes, resolve, attempt + 1); }
        if (err.conflict) { err.busy = true; err.message = 'Others kept saving at the same moment. Try again.'; }
        throw err;
      });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Screenshots (FR-2)                                                  */
  /* ------------------------------------------------------------------ */

  /** Upload a screenshot; resolves its meta (version included). */
  store.putImage = function (filename, file) {
    return upload(filename, file, 'Screenshot saved by Data Mapping Hub');
  };

  var imageCache = {};

  /**
   * A URL the page can show for a screenshot. The image is fetched as data and
   * turned into an object URL, so it always comes from the same attachment
   * version as the record says, with no browser cache in the way.
   */
  store.imageUrl = function (filename, version) {
    var key = filename + '@' + (version || 0);
    if (imageCache[key]) { return imageCache[key]; }
    imageCache[key] = fetch(store.contextPath() + '/download/attachments/' + encodeURIComponent(store.pageId()) + '/' +
      encodeURIComponent(filename) + '?api=v2' + (version ? '&version=' + version : ''), { credentials: 'same-origin', cache: 'no-store' })
      .then(function (res) { return check(res, 'Loading ' + filename).blob(); })
      .then(function (blob) { return URL.createObjectURL(blob); });
    imageCache[key].catch(function () { delete imageCache[key]; });
    return imageCache[key];
  };

  /* ------------------------------------------------------------------ */
  /* Permission (FR-39)                                                  */
  /* ------------------------------------------------------------------ */

  /**
   * Can the signed-in user add attachments on this page? Resolves true, false,
   * or null when Confluence does not say. null leaves the buttons enabled and
   * lets the save itself answer, as in the Sprint Capacity Planner.
   */
  store.canWrite = function () {
    return fetch(store.contextPath() + '/rest/api/content/' + encodeURIComponent(store.pageId()) + '?expand=operations', {
      credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' }
    }).then(function (res) {
      if (!res.ok) { return null; }
      return res.json().then(function (body) {
        var ops = body && body.operations;
        if (!Array.isArray(ops) || !ops.length) { return null; }
        return ops.some(function (o) {
          var name = String((o && o.operation) || '').toLowerCase();
          var target = String((o && o.targetType) || '').toLowerCase();
          return (name === 'update' || name === 'create' || name === 'administer') &&
            (target === 'page' || target === 'attachment' || target === 'blogpost');
        });
      });
    }, function () { return null; });
  };
}(window.DMH = window.DMH || {}));
