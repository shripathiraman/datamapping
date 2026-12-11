"""
tests/uitest.py — TEST ONLY. Tiny browser-test framework for the hub.

Starts a local web server on the app folder, opens tests/harness.html in
headless Chrome (Playwright) with the fake Confluence of mock-env.js,
and runs test functions registered with @test("US-xx AC-y ...").

Needs: pip install playwright openpyxl  (uses the installed Chrome, no download; openpyxl opens exported .xlsx files)
"""
import http.server
import json
import os
import re
import socketserver
import urllib.parse
import tempfile
import threading
import traceback

from playwright.sync_api import sync_playwright

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get("DMH_CHROME", "/usr/bin/google-chrome")
_TESTS = []


def test(name):
    """Register a browser test."""
    def wrap(fn):
        _TESTS.append((name, fn))
        return fn
    return wrap


class Quiet(http.server.SimpleHTTPRequestHandler):
    """Serves the app folder. /download/attachments/<page>/<name> plays Confluence serving
    the hub's files as page attachments; SERVE (set through /__serve/<mode>) can make it
    answer 404 for one file ("missing:<name>") or refuse code like a locked-down Confluence
    ("nosniff": .js as application/octet-stream with X-Content-Type-Options: nosniff)."""
    SERVE = {"mode": "ok"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=APP_DIR, **kw)

    def log_message(self, *a):
        pass

    def _attachment(self, with_body):
        m = re.match(r"^/download/attachments/\d+/([^?]+)", self.path)
        if not m:
            return False
        name = urllib.parse.unquote(m.group(1))
        root = os.path.realpath(APP_DIR)
        path = os.path.realpath(os.path.join(root, name))
        if not path.startswith(root + os.sep) or os.path.dirname(path) != root:
            # Only files directly in app/ are "attachments"; nothing outside it is served.
            self.send_response(404)
            self.end_headers()
            return True
        mode = Quiet.SERVE["mode"]
        if not os.path.isfile(path) or mode == "missing:" + name:
            self.send_response(404)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            return True
        with open(path, "rb") as f:
            body = f.read()
        ctype = "text/css" if name.endswith(".css") else "application/javascript"
        self.send_response(200)
        if mode == "nosniff" and name.endswith(".js"):
            ctype = "application/octet-stream"
            self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if with_body:
            self.wfile.write(body)
        return True

    def do_GET(self):
        if self.path.startswith("/__serve/"):
            Quiet.SERVE["mode"] = urllib.parse.unquote(self.path[len("/__serve/"):])
            self.send_response(204)
            self.end_headers()
            return
        if not self._attachment(True):
            super().do_GET()

    def do_HEAD(self):
        if not self._attachment(False):
            super().do_HEAD()


def _serve():
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Quiet)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class App:
    """One browser page on the harness, with helpers."""

    def __init__(self, browser, base):
        self.browser = browser
        self.base = base
        self.ctx = browser.new_context(viewport={"width": 1440, "height": 1100})
        self.page = self._new_page()
        self.errors = []

    def _new_page(self):
        page = self.ctx.new_page()
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        # The hub asks in an in-page dialog; a browser pop-up (window.confirm) is a bug.
        page.on("dialog", lambda d: (self.errors.append("browser pop-up: " + d.message), d.dismiss()))
        return page

    def open(self, attachments=None, user=None, operations=None, xsrf=None, hash=""):
        """Fresh start: clear the fake Confluence, set it up, open the hub page."""
        self.page.goto(self.base + "/tests/blank.html")
        self.page.evaluate(
            """([att, user, ops, xsrf]) => {
                localStorage.clear();
                if (att) localStorage.setItem('dmh-mock-attachments', JSON.stringify(att));
                if (user) localStorage.setItem('dmh-mock-user', user);
                if (ops) localStorage.setItem('dmh-mock-operations', ops);
                if (xsrf) localStorage.setItem('dmh-mock-xsrf', xsrf);
            }""",
            [attachments, user, operations, xsrf],
        )
        self.reload(hash)
        return self

    def second(self, user=None, hash=""):
        """A second tab in the same browser (shares the fake Confluence): another person."""
        other = App.__new__(App)
        other.browser, other.base, other.ctx, other.errors = self.browser, self.base, self.ctx, self.errors
        other.page = self._new_page()
        other.page.goto(self.base + "/tests/blank.html")
        if user:
            other.page.evaluate("u => localStorage.setItem('dmh-mock-user', u)", user)
        other.reload(hash)
        if user:
            # Keep the first tab's user for the fake Confluence's "saved by".
            other.page.evaluate("u => localStorage.setItem('dmh-mock-user', u)", user)
        return other

    def set_user(self, name):
        self.page.evaluate("u => localStorage.setItem('dmh-mock-user', u)", name)

    def serve(self, mode):
        """How the test server answers /download/attachments/: 'ok', 'nosniff' or 'missing:<file>'."""
        self.page.request.get(self.base + "/__serve/" + urllib.parse.quote(mode))

    def reload(self, hash="", wait=True):
        self.page.goto(self.base + "/tests/harness.html" + (hash or ""))
        if wait:
            self.page.wait_for_selector("#dmh-root[data-test=ready]", timeout=8000)
            self.settle()

    def go(self, hash):
        self.page.evaluate("h => { location.hash = h; }", hash)
        self.settle()

    def settle(self, ms=150):
        self.page.wait_for_timeout(ms)

    def text(self, sel="body"):
        return self.page.inner_text(sel)

    def toast(self):
        self.page.wait_for_selector("[data-test=toast]:not([hidden])", timeout=5000)
        return self.page.inner_text("[data-test=toast]")

    def wait_toast(self, part):
        self.page.wait_for_function(
            "p => { const t = document.querySelector('[data-test=toast]'); return t && !t.hidden && t.innerText.includes(p); }",
            arg=part, timeout=6000)
        self.settle()

    def dialog(self):
        self.page.wait_for_selector("dialog[data-test=confirm][open]", timeout=5000)
        return self.page.inner_text("dialog[data-test=confirm][open]")

    def dialog_fill(self, values):
        for name, value in values.items():
            sel = "dialog[open] [name=%s]" % name
            tag = self.page.eval_on_selector(sel, "e => e.tagName + ':' + (e.type || '')")
            if tag.startswith("SELECT"):
                self.page.select_option(sel, value)
            elif tag.endswith("checkbox"):
                self.page.set_checked(sel, bool(value))
            else:
                self.page.fill(sel, value)

    def dialog_click(self, label):
        self.page.click("dialog[open] .dmh-dialog-actions button:text-is('%s')" % label)
        self.settle(250)

    def attachment(self, name):
        raw = self.page.evaluate("() => localStorage.getItem('dmh-mock-attachments')")
        att = json.loads(raw or "{}").get(name)
        return json.loads(att["body"]) if att and not att.get("dataUrl") else att

    def records(self, file, coll):
        d = self.attachment(file) or {}
        return d.get("collections", {}).get(coll, [])

    def close(self):
        self.ctx.close()


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def run(only=None):
    srv = _serve()
    base = "http://127.0.0.1:%d" % srv.server_address[1]
    passed = failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox", "--no-proxy-server"])
        for name, fn in _TESTS:
            if only and only not in name:
                continue
            app = App(browser, base)
            Quiet.SERVE["mode"] = "ok"
            try:
                fn(app)
                check(not app.errors, "page errors: %s" % app.errors)
                passed += 1
                print("PASS  " + name)
            except Exception as e:  # noqa: BLE001
                failed += 1
                print("FAIL  " + name + "\n      " + (str(e) or traceback.format_exc()).splitlines()[0][:400])
                try:
                    shot = os.path.join(tempfile.gettempdir(), "fail-" + "".join(c if c.isalnum() else "_" for c in name)[:60] + ".png")
                    app.page.screenshot(path=shot, full_page=True)
                    print("      screenshot: " + shot)
                except Exception as shot_error:  # noqa: BLE001
                    print("      (no screenshot: %s)" % shot_error)
            finally:
                app.close()
        browser.close()
    srv.shutdown()
    print("\n%d passed, %d failed" % (passed, failed))
    return failed
