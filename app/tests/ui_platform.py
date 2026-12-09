"""
tests/ui_platform.py — browser tests of US-28 and the Confluence safeguards copied
from the Sprint Capacity Planner: saving with many editors (FR-38), read-only mode
(FR-39), load errors, XSRF header spelling, page styles, and text shown as text.

Run: python3 tests/ui_platform.py
"""
import os
import sys

from fixtures import all_files, att, config
from uitest import check, run, test

M = "dmh-master.json"


def add_field(app, label):
    app.page.fill("[data-test=add-field] [name=label]", label)
    app.page.click("[data-test=add-field] button")


@test("US-28 AC-1 Two people save different records at the same time: both changes are kept")
def _(app):
    app.open(all_files(admins=("Shripathi Raman", "Priya Nair")), hash="#dmh:screens/DWA-COM-01")
    other = app.second(user="Priya Nair", hash="#dmh:tables/T-APP-APP_A.CAPITAL_CALL")
    # Both have the page open. Ann adds a field, then Priya (who loaded before) renames a column.
    add_field(app, "Called amount")
    app.wait_toast("Field 4 added")
    other.page.click("[data-col=C-SPARE] [data-act=edit-col]")
    other.dialog_fill({"name": "SPARE_TEXT"})
    other.dialog_click("Save")
    other.wait_toast("Column saved")
    check(other.page.query_selector("dialog[data-test=confirm][open]") is None, "no conflict dialog")
    fields = [f["label"] for f in app.records(M, "screenFields")]
    cols = [c["name"] for t in app.records(M, "tables") for c in t["columns"]]
    check("Called amount" in fields, "first change kept")
    check("SPARE_TEXT" in cols, "second change kept")
    tbl = [t for t in app.records(M, "tables") if t["id"] == "T-APP-APP_A.CAPITAL_CALL"][0]
    check(tbl["updatedBy"] == "Priya Nair", tbl.get("updatedBy"))


@test("US-28 AC-2 Two people change the same record: the second sees both versions and chooses")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    other = app.second(user="Priya Nair", hash="#dmh:screens/DWA-COM-01")
    app.page.click("[data-act=edit-screen]")
    app.dialog_fill({"name": "Commitment summary (Ann)"})
    app.dialog_click("Save")
    app.wait_toast("Screen saved")
    other.page.click("[data-act=edit-screen]")
    other.dialog_fill({"name": "Commitment summary (Priya)"})
    other.dialog_click("Save")
    text = other.dialog()
    check("Someone else changed this" in text and "Commitment summary (Ann)" in text and "Commitment summary (Priya)" in text, text)
    check("Saved by Shripathi Raman" in text, text)
    # Keep theirs: nothing of Priya's is saved.
    other.page.check("dialog[open] input[value=theirs]")
    other.dialog_click("Save my choices")
    other.wait_toast("Kept the other version")
    s = [x for x in app.records(M, "screens") if x["id"] == "DWA-COM-01"][0]
    check(s["name"] == "Commitment summary (Ann)", s["name"])
    check("Commitment summary (Ann)" in other.text("[data-test=screen-detail]"), "Priya now sees Ann's version")


@test("US-28 AC-2 Keep mine overwrites only after the choice; Cancel saves nothing")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    other = app.second(user="Priya Nair", hash="#dmh:screens/DWA-COM-01")
    app.page.click("[data-act=edit-screen]")
    app.dialog_fill({"name": "By Ann"})
    app.dialog_click("Save")
    app.wait_toast("Screen saved")
    other.page.click("[data-act=edit-screen]")
    other.dialog_fill({"name": "By Priya"})
    other.dialog_click("Save")
    other.dialog()
    other.dialog_click("Cancel")
    other.wait_toast("Not saved")
    check([x for x in app.records(M, "screens")][0]["name"] == "By Ann", "cancel saved nothing")
    other.page.click("[data-act=edit-screen]")
    other.dialog_fill({"name": "By Priya"})
    other.dialog_click("Save")
    other.dialog()
    other.dialog_click("Save my choices")
    other.wait_toast("Screen saved")
    check([x for x in app.records(M, "screens")][0]["name"] == "By Priya", "keep mine")


@test("US-28 AC-3 Without Add Attachment permission: read-only note and every save button disabled")
def _(app):
    app.open(all_files(), operations="view", hash="#dmh:screens/DWA-COM-01")
    check("Read-only - you do not have Add Attachment permission on this page" in app.text("[data-test=readonly]"), "note")
    check(app.page.is_disabled("[data-test=add-field] button"), "add field disabled")
    check(app.page.is_disabled("[data-act=edit-screen]"), "edit disabled")
    check(app.page.query_selector("[data-test=gear]") is None, "no admin settings when read-only")
    app.go("#dmh:screens/new")
    check(app.page.is_disabled("[data-act=save-register]"), "register disabled")


@test("US-28 AC-3 When Confluence does not say, buttons stay enabled and the save answers")
def _(app):
    app.open(all_files(), operations="none", hash="#dmh:screens/DWA-COM-01")
    check(app.page.query_selector("[data-test=readonly]") is None, "no note")
    check(not app.page.is_disabled("[data-test=add-field] button"), "enabled")


@test("US-28 AC-4 A missing hub file is named with its address, status and what to do")
def _(app):
    app.open(all_files())
    app.serve("missing:dmh-hub.js")
    app.reload(wait=False)
    app.page.wait_for_selector("[data-test=load-error]", timeout=8000)
    t = app.text("[data-test=load-error]")
    check("Data Mapping Hub could not start" in t and "dmh-hub.js was NOT loaded" in t and "HTTP 404" in t and "attach it" in t, t)
    app.serve("nosniff")
    app.reload(wait=False)
    app.page.wait_for_selector("[data-test=load-error]", timeout=8000)
    t = app.text("[data-test=load-error]")
    check("X-Content-Type-Options: nosniff" in t and "Confluence admin" in t, t)
    app.errors[:] = [e for e in app.errors if "MIME type" not in e and "Refused" not in e]


@test("US-28 AC-4 A typo in the settings block stops the hub with a clear message")
def _(app):
    app.open(all_files())
    with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dmh-macro.html"), encoding="utf-8") as f:
        macro = f.read().replace('"jiraServer": ""', '"jiraServer": "",')
    app.page.route("**/dmh-macro.html", lambda route: route.fulfill(status=200, content_type="text/html", body=macro))
    app.reload(wait=False)
    app.page.wait_for_selector("[data-test=load-error]", timeout=8000)
    t = app.text("[data-test=load-error]")
    check("settings block (dmh-settings)" in t and "not valid JSON" in t, t)


@test("US-28 AC-5 A Confluence that wants 'nocheck' saves after one retry, and keeps that spelling")
def _(app):
    app.open(all_files(), xsrf="nocheck", hash="#dmh:screens/DWA-COM-01")
    add_field(app, "First")
    app.wait_toast("Field 4 added")
    add_field(app, "Second")
    app.wait_toast("Field 5 added")
    posts = app.page.evaluate("() => window.DMH_MOCK.requests.filter(r => r.method === 'POST').map(r => r.xsrf)")
    check(posts == ["no-check", "nocheck", "nocheck"], posts)


@test("US-28 AC-6 Page rules by element, class and ID, and !important fonts, do not change the hub")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    td = app.page.eval_on_selector("[data-test=fields] td", "e => { const s = getComputedStyle(e); return [s.fontSize, s.borderTopWidth, s.color]; }")
    check(td[0] == "14px" and td[1] != "3px" and td[2] != "rgb(255, 0, 0)", td)
    btn = app.page.eval_on_selector("[data-act=edit-screen]", "e => getComputedStyle(e).backgroundColor")
    check(btn != "rgb(255, 0, 0)", btn)
    inp = app.page.eval_on_selector("[data-test=add-field] input", "e => getComputedStyle(e).fontSize")
    check(inp == "14px", inp)
    h1 = app.page.eval_on_selector("#dmh-root h1", "e => getComputedStyle(e).fontFamily")
    check("Comic" not in h1, h1)


@test("SEC-1 Text from the data files and from Confluence is shown as text, never run as code")
def _(app):
    evil = '<img src=x onerror="window.__xss=(window.__xss||0)+1">"><svg onload="window.__xss=(window.__xss||0)+1">'
    files = all_files()
    from fixtures import master, doc, COMMITMENT, SCREEN, FIELDS
    m = master()
    m["collections"]["tables"][0]["name"] = "COMMITMENT" + evil
    m["collections"]["tables"][0]["columns"][0]["type"] = "DECIMAL" + evil
    m["collections"]["screens"][0]["name"] = "Summary" + evil
    m["collections"]["screens"][0]["navPath"] = ["Investors" + evil]
    m["collections"]["screenFields"][0]["label"] = "Investor" + evil
    files.update(att(M, m))
    c = config()
    c["collections"]["domains"][0]["name"] = "Investor" + evil
    c["collections"]["domains"][0]["reviewers"] = ["R" + evil]
    files.update(att("dmh-config.json", c))
    app.open(files, user="Tester" + evil, hash="#dmh:screens/DWA-COM-01")
    for h in ("#dmh:tables/T-APP-APP_A.COMMITMENT", "#dmh:admin", "#dmh:screens/DWA-COM-01"):
        app.go(h)
    app.page.click("[data-field=DWA-COM-01-F01] [data-act=delete-field]")
    app.dialog()
    app.dialog_click("Cancel")
    check(app.page.evaluate("() => window.__xss || 0") == 0, "code ran")
    check("Investor<img" in app.text("[data-test=fields]"), "shown as text")


if __name__ == "__main__":
    sys.exit(run(sys.argv[1] if len(sys.argv) > 1 else None))
