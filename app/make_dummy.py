"""
make_dummy.py — Data Mapping Hub · local preview with sample data (never shipped, never committed)

Builds the hub (build.py), then fills the folder dummy/ at the top of the repository
with everything needed to try the hub in a browser without Confluence:

    dummy/index.html      a stand-in for the Confluence hub page, with a small bar to
                          switch user, switch to read-only, and reset the sample data
    dummy/mock-env.js     the fake Confluence of the tests (attachments in the browser)
    dummy/sample-data.js  the sample hub data: tables, screens, jobs, domains, mappings
    dummy/dmh-macro.html, dmh-hub.css, dmh-hub.js   the files that ship, as built

Then it serves the folder on http://localhost:8765/ and opens the browser.
Everything you save stays in this browser (localStorage) until you press Reset.

    python app/make_dummy.py              build, write dummy/, serve and open the browser
    python app/make_dummy.py --no-serve   only build and write dummy/
    python app/make_dummy.py --port 9000  serve on another port

dummy/ is in .gitignore. Only Python 3 is needed; no install.
"""
import base64
import functools
import http.server
import json
import os
import shutil
import socketserver
import struct
import subprocess
import sys
import threading
import webbrowser
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
OUT = os.path.join(REPO, "dummy")
SHIPPED = ["dmh-macro.html", "dmh-hub.css", "dmh-hub.js"]


# --------------------------------------------------------------------------
# Sample data: made-up names, as on the design canvas (no client data)
# --------------------------------------------------------------------------

def col(cid, name, type_, key=False):
    c = {"id": cid, "name": name, "type": type_, "nullable": not key}
    if key:
        c["key"] = True
    return c


def table(layer, code, schema, name, cols):
    return {"id": "T-%s-%s.%s" % (code, schema, name), "rev": 1, "layer": layer, "schema": schema, "name": name,
            "retired": False, "columns": cols}


T_COMMIT = table("APP_DB", "APP", "APP_A", "COMMITMENT", [
    col("C-COMMITID", "COMMITMENT_ID", "NUMBER(12)", True), col("C-INVID", "INVESTOR_ID", "NUMBER(12)"),
    col("C-AMOUNT", "AMOUNT", "DECIMAL(18,2)"), col("C-CCY", "CURRENCY", "CHAR(3)"), col("C-SIGNED", "SIGNED_DATE", "DATE")])
T_CALL = table("APP_DB", "APP", "APP_A", "CAPITAL_CALL", [
    col("C-CALLID", "CALL_ID", "NUMBER(12)", True), col("C-CALLCID", "COMMITMENT_ID", "NUMBER(12)"),
    col("C-CALLED", "CALLED_AMT", "DECIMAL(18,2)"), col("C-STATUS", "STATUS", "VARCHAR(20)"), col("C-DUE", "DUE_DATE", "DATE")])
T_INV = table("APP_DB", "APP", "APP_A", "INVESTOR", [
    col("C-INVPK", "INVESTOR_ID", "NUMBER(12)", True), col("C-INVNAME", "LEGAL_NAME", "VARCHAR(200)"),
    col("C-INVTYPE", "INVESTOR_TYPE", "VARCHAR(30)")])
T_DWH_COMMIT = table("DWH", "DWH", "DWH", "COMMITMENT", [
    col("C-DCOMMITID", "COMMITMENT_ID", "NUMBER(12)", True), col("C-DAMOUNT", "COMMITMENT_AMT", "DECIMAL(18,2)"),
    col("C-DUNF", "UNFUNDED_AMT", "DECIMAL(18,2)"), col("C-DCALLED", "CALLED_TO_DATE", "DECIMAL(18,2)")])
T_DWH_INV = table("DWH", "DWH", "DWH", "INVESTOR", [
    col("C-DINVID", "INVESTOR_ID", "NUMBER(12)", True), col("C-DINVNAME", "INVESTOR_NAME", "VARCHAR(200)")])
T_EXT_FACT = table("EXTRACT", "EXT", "EXT", "COMMITMENT_FACT", [
    col("C-EUNF", "UNFUNDED_AMT", "DECIMAL(18,2)"), col("C-ECALLED", "CALLED_AMT", "DECIMAL(18,2)"),
    col("C-EAMT", "COMMITMENT_AMT", "DECIMAL(18,2)")])
T_EXT_SNAP = table("EXTRACT", "EXT", "EXT", "INVESTOR_SNAP", [
    col("C-SUNF", "UNFUNDED", "DECIMAL(15,2)"), col("C-SNAME", "INVESTOR_NAME", "VARCHAR(100)")])

SCREENS = [
    {"id": "APPA-INV-03", "rev": 1, "app": "APP_A", "name": "Investor detail", "navPath": ["Investors", "Investor", "Detail"], "url": ""},
    {"id": "APPA-CALL-01", "rev": 1, "app": "APP_A", "name": "Capital calls", "navPath": ["Funds", "Capital calls"], "url": ""},
    # extTables: which extraction tables the portal screen reads (US-24, exact "When will it show?" per screen)
    {"id": "DWA-COM-01", "rev": 1, "app": "DWA_PORTAL", "name": "Commitment summary", "navPath": ["Investors", "Commitments", "Summary"], "url": "",
     "extTables": [T_EXT_FACT["id"]]},
    {"id": "DWA-INV-02", "rev": 1, "app": "DWA_PORTAL", "name": "Investor snapshot", "navPath": ["Investors", "Snapshot"], "url": "",
     "extTables": [T_EXT_SNAP["id"]]},
]


def field(screen, n, label, kind, pin=None):
    f = {"id": "%s-F%02d" % (screen, n), "rev": 1, "screen": screen, "label": label, "kind": kind, "position": n}
    if pin:
        f["pin"] = {"x": pin[0], "y": pin[1]}
    return f


FIELDS = [
    field("APPA-INV-03", 1, "Investor name", "Read-only", (0.22, 0.30)), field("APPA-INV-03", 2, "Investor type", "Read-only", (0.22, 0.42)),
    field("APPA-INV-03", 3, "Unfunded commitment", "Read-only", (0.62, 0.30)), field("APPA-INV-03", 4, "Record id", "Technical"),
    field("APPA-CALL-01", 1, "Call amount", "Input"), field("APPA-CALL-01", 2, "Due date", "Input"), field("APPA-CALL-01", 3, "Status", "Filter"),
    field("DWA-COM-01", 1, "Investor", "Column", (0.15, 0.40)), field("DWA-COM-01", 2, "Commitment", "Column", (0.40, 0.40)),
    field("DWA-COM-01", 3, "Called to date", "Column", (0.60, 0.40)), field("DWA-COM-01", 4, "Unfunded amount", "Column", (0.80, 0.40)),
    field("DWA-COM-01", 5, "Total unfunded", "Total", (0.80, 0.86)),
    field("DWA-INV-02", 1, "Investor", "Column"), field("DWA-INV-02", 2, "Unfunded", "Column"),
]

JOBS = [
    {"id": "J-COMMIT", "rev": 1, "name": "JOB_EXT_COMMIT", "schedule": {"type": "daily", "times": ["06:00"], "days": [1, 2, 3, 4, 5]},
     "reads": [T_DWH_COMMIT["id"]], "loads": [T_EXT_FACT["id"]]},
    {"id": "J-SNAP", "rev": 1, "name": "JOB_EXT_INV_SNAP", "schedule": {"type": "daily", "times": ["07:00"], "days": [1, 2, 3, 4, 5]},
     "reads": [T_DWH_INV["id"], T_DWH_COMMIT["id"]], "loads": [T_EXT_SNAP["id"]]},
]

ME = "Shripathi Raman"
WHEN = "2026-12-08T09:30:00.000Z"


def mapping(mid, name, workflow, **kw):
    m = {"id": mid, "rev": 1, "field": name, "domain": "D-INV", "description": "", "owner": "", "tags": [], "cr": "", "targetRelease": "",
         "requestedOnly": False, "app": [], "dwh": [], "ext": [], "notExtracted": False, "appFields": [], "portalFields": [],
         "workflow": workflow, "reviewers": [], "version": 1, "createdBy": ME, "createdAt": WHEN, "updatedBy": ME, "updatedAt": WHEN}
    m.update(kw)
    return m


MAPPINGS = [
    mapping("MAP-009", "Unfunded commitment", "approved", createdBy="A. Rossi", createdAt="2026-08-01T15:00:00.000Z", submittedBy="A. Rossi", updatedBy="J. Weber", updatedAt="2026-11-20T10:00:00.000Z",
            description="Committed amount not yet called from the investor.", cr="CR-2481", targetRelease="R25.1",
            app=[{"table": T_COMMIT["id"], "column": "C-AMOUNT", "usedAs": "Calc input"},
                 {"table": T_CALL["id"], "column": "C-CALLED", "usedAs": "Calc input"},
                 {"table": T_CALL["id"], "column": "C-CALLCID", "usedAs": "Join key", "joinsTo": {"table": T_COMMIT["id"], "column": "C-COMMITID"}},
                 {"table": T_CALL["id"], "column": "C-STATUS", "usedAs": "Filter", "condition": "<> 'CANCELLED'"}],
            dwh=[{"table": T_DWH_COMMIT["id"], "column": "C-DUNF", "transform": "Derived / calculated", "rule": "AMOUNT - SUM(CALLED_AMT)"}],
            ext=[{"table": T_EXT_FACT["id"], "column": "C-EUNF", "rule": "Direct copy", "job": "J-COMMIT"},
                 {"table": T_EXT_SNAP["id"], "column": "C-SUNF", "rule": "ROUND(UNFUNDED_AMT, 2)", "job": "J-SNAP"}],
            appFields=["APPA-INV-03-F03"], portalFields=["DWA-COM-01-F04", "DWA-INV-02-F02"], approvedBy="J. Weber",
            approvedAt="2026-11-20T10:00:00.000Z", verifiedRelease="R25.2", version=4,
            history=[]),
    mapping("MAP-010", "Investor name", "approved", createdBy="A. Rossi", submittedBy="A. Rossi", updatedBy="A. Rossi",
            app=[{"table": T_INV["id"], "column": "C-INVNAME", "usedAs": "Value shown"}],
            dwh=[{"table": T_DWH_INV["id"], "column": "C-DINVNAME", "transform": "Renamed only", "rule": ""}],
            notExtracted=True, portalFields=["DWA-COM-01-F01"], appFields=["APPA-INV-03-F01"], approvedBy="J. Weber",
            # A change to this approved mapping waits for review (decided 9 Dec 2026: pending copy on the record).
            pending={"field": "Investor name", "domain": "D-INV", "description": "Legal name of the investor as registered.",
                     "owner": "", "tags": [], "cr": "CR-2544", "targetRelease": "R25.3", "requestedOnly": False,
                     "app": [{"table": T_INV["id"], "column": "C-INVNAME", "usedAs": "Value shown"}],
                     "dwh": [{"table": T_DWH_INV["id"], "column": "C-DINVNAME", "transform": "Renamed only", "rule": ""}],
                     "ext": [{"table": T_EXT_SNAP["id"], "column": "C-SNAME", "rule": "Direct copy", "job": "J-SNAP"}],
                     "notExtracted": False, "appFields": ["APPA-INV-03-F01"], "portalFields": ["DWA-COM-01-F01"],
                     "workflow": "review", "reviewers": [ME], "submittedBy": "A. Rossi", "submittedAt": "2026-12-09T08:15:00.000Z",
                     "editedBy": "A. Rossi", "editedAt": "2026-12-09T08:15:00.000Z"}),
    mapping("MAP-011", "Called to date", "returned", submittedBy=ME, reviewers=["A. Rossi"], submittedAt=WHEN,
            reviewComment={"by": "A. Rossi", "at": "2026-12-08T14:10:00.000Z", "text": "Add the STATUS filter: cancelled calls must not count."},
            app=[{"table": T_CALL["id"], "column": "C-CALLED", "usedAs": "Value shown"}],
            dwh=[{"table": T_DWH_COMMIT["id"], "column": "C-DCALLED", "transform": "Derived / calculated", "rule": "SUM(CALLED_AMT)"}],
            ext=[{"table": T_EXT_FACT["id"], "column": "C-ECALLED", "rule": "Direct copy", "job": "J-COMMIT"}],
            portalFields=["DWA-COM-01-F03"]),
    mapping("MAP-012", "Commitment amount", "review", submittedBy=ME, reviewers=["A. Rossi"], submittedAt=WHEN,
            app=[{"table": T_COMMIT["id"], "column": "C-AMOUNT", "usedAs": "Value shown"}],
            dwh=[{"table": T_DWH_COMMIT["id"], "column": "C-DAMOUNT", "transform": "Renamed only", "rule": ""}],
            ext=[{"table": T_EXT_FACT["id"], "column": "C-EAMT", "rule": "Direct copy", "job": "J-COMMIT"}],
            portalFields=["DWA-COM-01-F02"]),
    mapping("MAP-013", "Investor type", "draft",
            app=[{"table": T_INV["id"], "column": "C-INVTYPE", "usedAs": "Value shown"}],
            appFields=["APPA-INV-03-F02"]),
    mapping("MAP-014", "Recallable distributions", "requested", requestedOnly=True,
            description="Needed on the portal for the 2027 investor report.", cr="CR-2530", targetRelease="R25.3"),
]


def _map009_history():
    """Versions of MAP-009 (US-27), each with its content: v2 against v4 differs in description, extraction and portal screens."""
    m = MAPPINGS[0]
    keys = ["field", "domain", "description", "owner", "tags", "cr", "targetRelease", "requestedOnly",
            "app", "dwh", "ext", "notExtracted", "appFields", "portalFields"]
    v4 = {k: json.loads(json.dumps(m[k])) for k in keys}
    v2 = json.loads(json.dumps(v4))
    v2["description"] = "Committed amount not yet called."
    v2["ext"] = v2["ext"][:1]
    v2["portalFields"] = v2["portalFields"][:1]
    v1 = json.loads(json.dumps(v2))
    v1["app"] = [r for r in v1["app"] if r.get("usedAs") != "Filter"]
    v1["cr"] = ""
    v1["targetRelease"] = ""

    def changes(old, new):  # only what differs, as the hub stores it (FR-40)
        return {k: new.get(k) for k in keys if json.dumps(old.get(k)) != json.dumps(new.get(k))}

    m["history"] = [
        {"version": 1, "approvedBy": "J. Weber", "approvedAt": "2026-08-03T09:00:00.000Z", "submittedBy": "A. Rossi",
         "submittedAt": "2026-08-01T15:00:00.000Z", "content": v1},
        {"version": 2, "approvedBy": "J. Weber", "approvedAt": "2026-09-10T09:00:00.000Z", "submittedBy": "A. Rossi",
         "submittedAt": "2026-09-09T11:00:00.000Z", "changes": changes(v1, v2)},
        {"version": 3, "verifiedFor": "R25.1", "verifiedBy": "J. Weber", "verifiedAt": "2026-09-20T09:00:00.000Z", "changes": {}},
        {"version": 4, "approvedBy": "J. Weber", "approvedAt": "2026-11-20T10:00:00.000Z", "submittedBy": "A. Rossi",
         "submittedAt": "2026-11-19T16:00:00.000Z", "changes": changes(v2, v4)},
    ]


_map009_history()

CONFIG = {"schema": 1, "collections": {
    "settings": [{"id": "main", "rev": 1, "admins": [ME], "governance": ["Data Governance"], "changeManagers": ["M. Lee"],
                  "syncMinutes": 5, "currentRelease": "R25.2"}],
    "domains": [{"id": "D-INV", "rev": 1, "name": "Investor", "owner": "A. Rossi", "reviewers": ["A. Rossi", "J. Weber"]},
                {"id": "D-FUND", "rev": 1, "name": "Fund accounting", "owner": "M. Lee", "reviewers": ["M. Lee"]}],
    "jobs": JOBS,
    # Releases & CRs (US-22). R25.3 is planned: Go live flags MAP-009, which uses CAPITAL_CALL.CALLED_AMT (CR-2550).
    "releases": [
        {"id": "REL-R251", "rev": 1, "name": "R25.1", "goLive": "2026-09-15", "status": "Live", "liveAt": "2026-09-15T18:00:00.000Z",
         "liveBy": "M. Lee", "crs": ["CR-2481"], "objects": []},
        {"id": "REL-R252", "rev": 1, "name": "R25.2", "goLive": "2026-11-10", "status": "Live", "liveAt": "2026-11-10T18:00:00.000Z",
         "liveBy": "M. Lee", "crs": [], "objects": []},
        {"id": "REL-R253", "rev": 1, "name": "R25.3", "goLive": "2027-01-12", "status": "Planned"}],
    "crs": [
        {"id": "CR-2481", "rev": 1, "key": "CR-2481", "title": "Unfunded commitment on the portal", "release": "REL-R251", "link": "", "objects": []},
        {"id": "CR-2530", "rev": 1, "key": "CR-2530", "title": "Recallable distributions for the investor report", "release": "REL-R253", "link": "", "objects": []},
        {"id": "CR-2544", "rev": 1, "key": "CR-2544", "title": "Investor legal name on snapshots", "release": "REL-R253", "link": "", "objects": []},
        {"id": "CR-2550", "rev": 1, "key": "CR-2550", "title": "Called amount to 4 decimals", "release": "REL-R253", "link": "",
         "objects": ["column:" + T_CALL["id"] + "|C-CALLED"]}]}}
MASTER = {"schema": 1, "collections": {
    "tables": [T_COMMIT, T_CALL, T_INV, T_DWH_COMMIT, T_DWH_INV, T_EXT_FACT, T_EXT_SNAP],
    "screens": SCREENS, "screenFields": FIELDS}}
MAPS = {"schema": 1, "collections": {"mappings": MAPPINGS}}


# --------------------------------------------------------------------------
# Sample screenshots: plain drawn mock-ups (PNG made here, no image library)
# --------------------------------------------------------------------------

def png(width, height, boxes):
    """A PNG of a light page with filled rectangles: boxes = [(x0, y0, x1, y1, (r, g, b)), ...] in 0..1."""
    rows = []
    for y in range(height):
        line = bytearray(b"\x00")
        for x in range(width):
            c = (246, 247, 249)
            for (x0, y0, x1, y1, col_) in boxes:
                if x0 * width <= x < x1 * width and y0 * height <= y < y1 * height:
                    c = col_
            line += bytes(c)
        rows.append(bytes(line))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


def screenshot_portal():
    head, bar, cell, tot = (29, 78, 216), (228, 231, 236), (255, 255, 255), (219, 234, 254)
    boxes = [(0, 0, 1, 0.12, head), (0.04, 0.2, 0.96, 0.3, bar)]
    for i in range(4):
        y = 0.34 + i * 0.12
        boxes.append((0.04, y, 0.96, y + 0.1, cell))
    boxes.append((0.04, 0.82, 0.96, 0.9, tot))
    return png(640, 400, boxes)


def screenshot_app():
    head, side, box = (15, 118, 110), (228, 231, 236), (255, 255, 255)
    return png(640, 400, [(0, 0, 1, 0.12, head), (0, 0.12, 0.08, 1, side), (0.12, 0.22, 0.48, 0.36, box),
                          (0.12, 0.38, 0.48, 0.5, box), (0.52, 0.22, 0.9, 0.36, box), (0.52, 0.38, 0.9, 0.5, box)])


def attachments():
    """Hub page attachments as mock-env.js keeps them in localStorage."""
    a = {}

    def put(name, body, media="application/json", data_url=False):
        a[name] = {"id": "att-" + name, "title": name, "version": 1, "when": WHEN, "by": ME, "mediaType": media,
                   "body": body, "dataUrl": data_url}
    shots = {"DWA-COM-01": screenshot_portal(), "APPA-INV-03": screenshot_app()}
    for s in SCREENS:
        if s["id"] in shots:
            name = "dmh-scr-%s.png" % s["id"]
            s["screenshot"] = {"file": name, "version": 1}
            put(name, "data:image/png;base64," + base64.b64encode(shots[s["id"]]).decode(), "image/png", True)
    put("dmh-config.json", json.dumps(CONFIG, indent=2))
    put("dmh-master.json", json.dumps(MASTER, indent=2))
    put("dmh-mappings.json", json.dumps(MAPS, indent=2))
    return a


# --------------------------------------------------------------------------
# The stand-in page
# --------------------------------------------------------------------------

INDEX = """<!DOCTYPE html>
<!-- dummy/index.html — LOCAL PREVIEW ONLY, made by app/make_dummy.py. Stands in for the Confluence hub page. -->
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Data Mapping Hub - local preview</title>
  <meta name="ajs-context-path" content="">
  <meta name="ajs-page-id" content="900100">
  <script src="sample-data.js"></script>
  <script>
    if (!localStorage.getItem('dmh-mock-attachments')) {
      localStorage.setItem('dmh-mock-attachments', JSON.stringify(window.DMH_SAMPLE));
    }
    document.write('<meta name="ajs-current-user-fullname" content="' +
      (localStorage.getItem('dmh-mock-user') || 'Shripathi Raman').replace(/[&"<>]/g, function (c) {
        return { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c];
      }) + '">');
    window.DMH_BASE_URL = './';
  </script>
  <script src="mock-env.js"></script>
  <style>
    body { margin: 0; font-family: Arial, sans-serif; background: #fff; }
    .preview-bar { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; padding: 8px 16px; background: #1f2937; color: #f9fafb; font-size: 13px; }
    .preview-bar b { color: #fbbf24; }
    .preview-bar select, .preview-bar button { font: inherit; padding: 3px 8px; }
    .page { padding: 16px; }
  </style>
</head>
<body>
  <div class="preview-bar">
    <span><b>Local preview</b> - sample data, saved only in this browser</span>
    <label>Signed in as
      <select id="who">
        <option>Shripathi Raman</option><option>Priya Nair</option><option>A. Rossi</option><option>J. Weber</option>
      </select></label>
    <label>Permission
      <select id="ops">
        <option value="edit">Can add attachments</option><option value="view">Read-only</option>
      </select></label>
    <button type="button" id="reset">Reset sample data</button>
  </div>
  <div class="page"><div id="main-content" class="wiki-content"><div id="macro"></div></div></div>
  <script>
    var who = document.getElementById('who'), ops = document.getElementById('ops');
    who.value = localStorage.getItem('dmh-mock-user') || 'Shripathi Raman';
    ops.value = localStorage.getItem('dmh-mock-operations') || 'edit';
    who.onchange = function () { localStorage.setItem('dmh-mock-user', who.value); location.reload(); };
    ops.onchange = function () { localStorage.setItem('dmh-mock-operations', ops.value); location.reload(); };
    document.getElementById('reset').onclick = function () {
      localStorage.removeItem('dmh-mock-attachments');
      location.hash = '';
      location.reload();
    };
    /* Insert the macro body and run its script, as Confluence's HTML macro does. */
    fetch('dmh-macro.html', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (html) {
      var host = document.getElementById('macro');
      host.innerHTML = html;
      host.querySelectorAll('script:not([type="application/json"])').forEach(function (old) {
        var s = document.createElement('script');
        s.textContent = old.textContent;
        old.replaceWith(s);
      });
    });
  </script>
</body>
</html>
"""


def write():
    r = subprocess.run([sys.executable, os.path.join(HERE, "build.py")], cwd=HERE)
    if r.returncode:
        sys.exit("build.py failed")
    os.makedirs(OUT, exist_ok=True)
    for name in SHIPPED:
        shutil.copyfile(os.path.join(HERE, name), os.path.join(OUT, name))
    shutil.copyfile(os.path.join(HERE, "tests", "mock-env.js"), os.path.join(OUT, "mock-env.js"))
    with open(os.path.join(OUT, "sample-data.js"), "w", encoding="utf-8") as f:
        f.write("/* dummy/sample-data.js — LOCAL PREVIEW ONLY. Made-up sample data, made by app/make_dummy.py. */\n")
        f.write("window.DMH_SAMPLE = " + json.dumps(attachments()) + ";\n")
    with open(os.path.join(OUT, "index.html"), "w", encoding="utf-8") as f:
        f.write(INDEX)
    print("wrote " + OUT)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def serve(port):
    handler = functools.partial(Quiet, directory=OUT)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", port), handler) as srv:
        url = "http://localhost:%d/" % port
        print("Preview at " + url + "  (Ctrl+C to stop)")
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            print("\nstopped")


if __name__ == "__main__":
    write()
    if "--no-serve" not in sys.argv:
        port = 8765
        if "--port" in sys.argv:
            port = int(sys.argv[sys.argv.index("--port") + 1])
        serve(port)
