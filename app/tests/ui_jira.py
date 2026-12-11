"""
tests/ui_jira.py — browser tests of US-22 AC-5, the CR title lookup in Jira
(FR-36). The Jira link is faked in the browser: Confluence's list of linked
Jira servers (/rest/jiraanywhere/1.0/servers) and its link proxy
(/plugins/servlet/applinks/proxy), as the Sprint Capacity Planner uses them.

Run: python3 tests/ui_jira.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
CF = "dmh-config.json"
ISSUES = {"CR-2600": {"key": "CR-2600", "fields": {"summary": "Fund level totals on the portal", "status": {"name": "In Progress"}}}}


def fake_jira(app, linked=True, unauthorised=False, seen=None):
    def servers(route):
        body = [{"id": "abc-123", "name": "Jira", "url": "https://jira.example.com", "selected": True}] if linked else []
        route.fulfill(status=200, content_type="application/json", body=json.dumps(body))

    def proxy(route):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query)
        path = q.get("path", [""])[0]
        if seen is not None:
            seen.append((route.request.method, q.get("appId", [""])[0], path))
        if unauthorised:
            route.fulfill(status=401, content_type="application/json",
                          headers={"WWW-Authenticate": 'OAuth realm="x", oauth_authorization_uri="https://jira.example.com/allow"'}, body="{}")
            return
        key = path.split("/rest/api/2/issue/")[-1].split("?")[0]
        if key in ISSUES:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(ISSUES[key]))
        else:
            route.fulfill(status=404, content_type="application/json", body=json.dumps({"errorMessages": ["Issue does not exist"]}))

    app.page.route("**/rest/jiraanywhere/1.0/servers", servers)
    app.page.route("**/plugins/servlet/applinks/proxy?**", proxy)


def add_cr(app):
    app.page.click("[data-release='R25.3'] [data-test=add-cr]")
    app.dialog()


def note(app):
    app.page.wait_for_function("() => { const n = document.querySelector('dialog[open] [data-test=jira-note]'); return n && n.innerText && !/^Looking up/.test(n.innerText); }", timeout=5000)
    return app.text("dialog[open] [data-test=jira-note]")


@test("US-22 AC-5 Typing a CR key looks it up in Jira and fills its title and link; nothing is written to Jira")
def _(app):
    seen = []
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    fake_jira(app, seen=seen)
    add_cr(app)
    app.dialog_fill({"key": "cr-2600"})
    app.page.dispatch_event("dialog[open] [name=key]", "change")
    n = note(app)
    check(n == "Found in Jira: Fund level totals on the portal · In Progress", n)
    check(app.page.input_value("dialog[open] [name=title]") == "Fund level totals on the portal", "title filled")
    check(app.page.input_value("dialog[open] [name=link]") == "https://jira.example.com/browse/CR-2600", "link filled")
    app.dialog_click("Add CR")
    app.wait_toast("CR-2600 added")
    cr = [c for c in app.records(CF, "crs") if c["key"] == "CR-2600"][0]
    check(cr["title"] == "Fund level totals on the portal" and cr["jira"]["status"] == "found", cr)
    check(seen and all(m == "GET" and a == "abc-123" and p.startswith("/rest/api/2/issue/CR-2600") for m, a, p in seen), seen)


@test("US-22 AC-5 A title typed by hand is kept")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    fake_jira(app)
    add_cr(app)
    app.dialog_fill({"title": "My own title", "key": "CR-2600"})
    app.page.click("dialog[open] [data-test=jira-lookup]")
    note(app)
    check(app.page.input_value("dialog[open] [name=title]") == "My own title", "kept")


@test("US-22 AC-5 Changing to a key Jira does not know clears the title and link the last lookup filled")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    fake_jira(app)
    add_cr(app)
    app.dialog_fill({"key": "CR-2600"})
    app.page.click("dialog[open] [data-test=jira-lookup]")
    note(app)
    check(app.page.input_value("dialog[open] [name=title]") == "Fund level totals on the portal", "filled first")
    app.dialog_fill({"key": "CR-9999"})
    app.page.click("dialog[open] [data-test=jira-lookup]")
    check("CR-9999 was not found" in note(app), note(app))
    check(app.page.input_value("dialog[open] [name=title]") == "" and app.page.input_value("dialog[open] [name=link]") == "", "cleared")


@test("US-22 AC-5 Key not found: saved as typed, with a note on the CR page")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    fake_jira(app)
    add_cr(app)
    app.dialog_fill({"key": "CR-9999", "title": "Typed title"})
    app.page.click("dialog[open] [data-test=jira-lookup]")
    n = note(app)
    check(n == "CR-9999 was not found in Jira, or you cannot see it. It is saved as typed.", n)
    app.dialog_click("Add CR")
    app.wait_toast("CR-9999 added")
    cr = [c for c in app.records(CF, "crs") if c["key"] == "CR-9999"][0]
    check(cr["title"] == "Typed title" and cr["jira"]["status"] == "notFound", cr)
    app.go("#dmh:cr/CR-9999")
    check(app.page.query_selector("[data-test=jira-not-found]"), "note on the CR page")


@test("US-22 AC-5 No Jira link: saved as typed; not allowed yet: offers Allow access")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    fake_jira(app, linked=False)
    add_cr(app)
    app.dialog_fill({"key": "CR-2600"})
    app.page.click("dialog[open] [data-test=jira-lookup]")
    check("not linked to Jira" in note(app), note(app))
    app.dialog_click("Add CR")
    app.wait_toast("CR-2600 added")
    cr = [c for c in app.records(CF, "crs") if c["key"] == "CR-2600"][0]
    check(cr["jira"]["status"] == "unavailable" and cr["title"] == "", cr)

    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    fake_jira(app, unauthorised=True)
    add_cr(app)
    app.dialog_fill({"key": "CR-2600"})
    app.page.click("dialog[open] [data-test=jira-lookup]")
    check("allow Confluence to use your Jira account" in note(app), note(app))
    href = app.page.get_attribute("dialog[open] [data-test=jira-allow]", "href")
    check(href == "https://jira.example.com/allow", href)


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
