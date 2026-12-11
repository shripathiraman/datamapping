/*
 * dmh-jira.js — Data Mapping Hub · CR lookup in Jira (FR-36; US-22 AC-5)
 *
 * Jira is read through Confluence's own link to Jira, the same route as the
 * Sprint Capacity Planner on this Confluence: Confluence lists its linked
 * Jira servers, and each call goes through the link proxy signed in as the
 * person using the page. No API token and no link ID are stored.
 *   GET <ctx>/rest/jiraanywhere/1.0/servers                  linked Jira servers
 *   GET <ctx>/plugins/servlet/applinks/proxy?appId=<id>&path=<Jira REST path>
 * Read-only: nothing in this file writes to Jira. When there is no link, or
 * the key is not found, the CR is saved as typed (FR-36).
 *
 * Optional setting in the macro body (dmh-macro.html):
 *   DMH.settings.jiraServer  "" = the Jira this Confluence links to by default,
 *                            or the name, address or link id of another linked Jira
 */
(function (DMH) {
  'use strict';

  /** "https://jira.x///" -> "https://jira.x". A loop, not a regex (ReDoS rule). */
  function trimSlashes(s) {
    var end = s.length;
    while (end > 0 && s.charAt(end - 1) === '/') { end -= 1; }
    return s.slice(0, end);
  }

  var jira = DMH.jira = {};

  function settings() { return DMH.settings || {}; }

  function contextPath() {
    var m = document.querySelector('meta[name="ajs-context-path"]');
    return m ? m.getAttribute('content') || '' : '';
  }

  /** The linked Jira server in use: { id, name, url, authUrl }, once resolved. */
  jira.server = null;

  /* The proxy accepts either a relative path or Jira's full URL, depending on
     the Confluence version; remember the form that worked. */
  var absolutePath = false;

  /** Only http(s) addresses are used as links. */
  function safeUrl(u) {
    return /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
  }

  /** Link to an issue in Jira. */
  jira.browseUrl = function (key) {
    var base = jira.server && safeUrl(jira.server.url);
    return base ? trimSlashes(base) + '/browse/' + encodeURIComponent(key) : '';
  };

  /**
   * Error raised by every call. kind is one of: notSignedIn, noLink,
   * proxyBlocked, notAuthorised (authUrl may be set), noPermission, notFound,
   * unreachable, http.
   */
  function JiraError(kind, message, extra) {
    this.name = 'JiraError';
    this.kind = kind;
    this.message = message;
    this.status = extra && extra.status;
    this.authUrl = extra && extra.authUrl;
  }
  JiraError.prototype = Object.create(Error.prototype);
  jira.JiraError = JiraError;

  /** One HTTP GET; the body is parsed when it is JSON. */
  function raw(url) {
    return fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' } }).then(function (res) {
      return res.text().then(function (text) {
        var body = text;
        var isJson = false;
        try { body = JSON.parse(text); isJson = true; } catch (e) { /* not JSON */ }
        return { res: res, body: body, isJson: isJson };
      });
    }, function (e) {
      throw new JiraError('unreachable', 'Confluence could not be reached (' + (e && e.message || e) + ')');
    });
  }

  /** settings.jiraServer if set, else the Jira this Confluence links to by default. */
  jira.resolveServer = function () {
    if (jira.server) { return Promise.resolve(jira.server); }
    return raw(contextPath() + '/rest/jiraanywhere/1.0/servers').then(function (r) {
      if (r.res.status === 401) { throw new JiraError('notSignedIn', 'You are not signed in to Confluence'); }
      if (!r.res.ok || !r.isJson) {
        throw new JiraError('noLink', 'Confluence did not list its Jira links (HTTP ' + r.res.status + ')', { status: r.res.status });
      }
      var list = Array.isArray(r.body) ? r.body : (r.body && r.body.servers) || [];
      if (!list.length) { throw new JiraError('noLink', 'This Confluence is not linked to any Jira'); }
      var want = trimSlashes(String(settings().jiraServer || '').trim().toLowerCase());
      var hit = null;
      if (want) {
        hit = list.filter(function (x) {
          return [x.id, x.name, x.url].some(function (v) { return trimSlashes(String(v || '').toLowerCase()) === want; });
        })[0];
        if (!hit) { throw new JiraError('noLink', 'No Jira link called "' + settings().jiraServer + '" (jiraServer in the macro)'); }
      } else {
        hit = list.filter(function (x) { return x.selected || x.primary; })[0] || list[0];
      }
      jira.server = { id: String(hit.id), name: hit.name || 'Jira', url: trimSlashes(String(hit.url || '')), authUrl: safeUrl(hit.authUrl) };
      return jira.server;
    });
  };

  function readAuthUrl(r) {
    var h = r.res.headers.get('WWW-Authenticate') || '';
    var m = /oauth_authori[sz]ation_uri="([^"]+)"/i.exec(h);
    var b = r.body && typeof r.body === 'object' ? r.body : {};
    return safeUrl(m ? m[1] : b.authorisationURI || b.authorizationUri || b.authUrl || (jira.server && jira.server.authUrl)) || null;
  }

  /** GET a Jira REST path (e.g. "/rest/api/2/myself") through Confluence's link proxy. */
  jira.get = function (path) {
    return jira.resolveServer().then(function (srv) {
      function viaProxy(p) {
        return contextPath() + '/plugins/servlet/applinks/proxy?appId=' + encodeURIComponent(srv.id) + '&path=' + encodeURIComponent(p);
      }
      return raw(viaProxy(absolutePath ? srv.url + path : path)).then(function (r) {
        if (!r.isJson && r.res.status !== 401 && srv.url) {
          return raw(viaProxy(absolutePath ? path : srv.url + path)).then(function (r2) {
            if (r2.isJson || r2.res.status === 401) { absolutePath = !absolutePath; return r2; }
            return r;
          });
        }
        return r;
      });
    }).then(function (r) {
      var st = r.res.status;
      if (st === 401) { throw new JiraError('notAuthorised', 'Jira needs you to allow Confluence to use your Jira account', { status: 401, authUrl: readAuthUrl(r) }); }
      if (st === 403 && !r.isJson) { throw new JiraError('proxyBlocked', 'Confluence refused to pass the call to Jira (HTTP 403)', { status: 403 }); }
      if (st >= 500 || (!r.isJson && st !== 404)) { throw new JiraError('unreachable', 'Jira did not answer through Confluence (HTTP ' + st + ')', { status: st }); }
      if (st === 403) { throw new JiraError('noPermission', 'Permission denied', { status: 403 }); }
      if (st === 404) { throw new JiraError('notFound', 'Not found', { status: 404 }); }
      if (!r.res.ok) {
        var b = r.body || {};
        throw new JiraError('http', (b.errorMessages && b.errorMessages.join(' ')) || 'Jira answered HTTP ' + st, { status: st });
      }
      return r.body;
    });
  };

  /**
   * Look up a CR key (FR-36). Always resolves, never rejects:
   *   { found: true, key, title, status, link }
   *   { found: false, kind, note, authUrl }   the CR is saved as typed
   */
  jira.lookupCr = function (key) {
    return jira.get('/rest/api/2/issue/' + encodeURIComponent(key) + '?fields=summary,status').then(function (issue) {
      var f = (issue && issue.fields) || {};
      return { found: true, key: issue.key || key, title: f.summary || '', status: f.status ? f.status.name : '', link: jira.browseUrl(issue.key || key) };
    }, function (e) {
      var kind = e && e.kind || 'unreachable';
      var note = kind === 'notFound' || kind === 'noPermission' ? key + ' was not found in Jira, or you cannot see it. It is saved as typed.'
        : kind === 'noLink' ? 'This Confluence is not linked to Jira, so the title cannot be looked up. The CR is saved as typed.'
        : kind === 'notAuthorised' ? 'Jira needs you to allow Confluence to use your Jira account. Until then the CR is saved as typed.'
        : 'Jira could not be reached (' + (e && e.message || 'no answer') + '). The CR is saved as typed.';
      return { found: false, kind: kind, note: note, authUrl: e && e.authUrl || null };
    });
  };
}(window.DMH = window.DMH || {}));
