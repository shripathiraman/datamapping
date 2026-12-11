"""
tests/ui_releases.py — browser tests of US-22 (Releases & CRs, Go live) and
US-23 (re-check after a release), FR-15, FR-34, FR-35. Uses the sample data
of make_dummy.py: R25.3 is planned with CR-2530, CR-2544 and CR-2550; CR-2550
lists CAPITAL_CALL.CALLED_AMT, which the Complete mapping MAP-009 uses.

Run: python3 tests/ui_releases.py   (add a word to run only tests whose name has it)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
CF = "dmh-config.json"
MP = "dmh-mappings.json"


def go_live_r253(app):
    app.page.click("[data-release='R25.3'] [data-test=go-live]")
    body = app.dialog()
    app.dialog_click("Go live")
    app.wait_toast("R25.3 is live")
    return body


@test("US-22 AC-1 Register a release and a CR under it; the CR can be picked in the wizard")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    check(app.text("[data-test=current-release]") == "Current release: R25.2", app.text("[data-test=current-release]"))
    app.page.click("[data-test=add-release]")
    app.dialog_fill({"name": "R25.4", "goLive": "2027-03-01"})
    app.dialog_click("Add release")
    app.wait_toast("Release R25.4 added")
    app.page.click("[data-release='R25.4'] [data-test=add-cr]")
    app.dialog_fill({"key": "cr-2600", "title": "Fund level totals", "objects": "CAPITAL_CALL.STATUS\nNO_SUCH.COLUMN"})
    app.dialog_click("Add CR")
    check("NO_SUCH.COLUMN" in app.page.inner_text("dialog[open] [data-err=objects]"), "unmatched line shown")
    app.dialog_fill({"objects": "CAPITAL_CALL.STATUS"})
    app.dialog_click("Add CR")
    app.wait_toast("CR-2600 added")
    cr = [c for c in app.records(CF, "crs") if c["key"] == "CR-2600"][0]
    rel = [r for r in app.records(CF, "releases") if r["name"] == "R25.4"][0]
    check(cr["release"] == rel["id"] and cr["objects"] == ["column:T-APP-APP_A.CAPITAL_CALL|C-STATUS"], cr)
    check(rel["status"] == "Planned", rel)
    # the wizard offers it and fills its release
    app.go("#dmh:edit/new")
    opts = app.page.eval_on_selector_all("#dmh-cr-list option", "os => os.map(o => o.value)")
    check("CR-2600" in opts, opts)
    app.page.fill("[data-test=cr]", "CR-2600")
    app.settle()
    check(app.page.input_value("[data-test=target-release]") == "R25.4", app.page.input_value("[data-test=target-release]"))


@test("US-22 AC-1 A duplicate release name and a CR key that is taken are refused")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    app.page.click("[data-test=add-release]")
    app.dialog_fill({"name": "r25.3", "goLive": "2027-03-01"})
    app.dialog_click("Add release")
    check("already exists" in app.page.inner_text("dialog[open] [data-err=name]"), "duplicate release")
    app.dialog_click("Cancel")
    app.page.click("[data-release='R25.3'] [data-test=add-cr]")
    app.dialog_fill({"key": "CR-2550"})
    app.dialog_click("Add CR")
    check("already registered" in app.page.inner_text("dialog[open] [data-err=key]"), "duplicate CR")


@test("US-22 AC-2 CR page: its objects, its mappings with review status, saved analyses")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:cr/CR-2544")
    objs = app.text("[data-test=cr-objects-card]")
    check("from a mapping" in objs.lower() and "INVESTOR_NAME" in objs.upper(), objs)
    row = app.page.query_selector("[data-test=cr-mapping][data-map=MAP-010]")
    check(row and "Change in review" in row.inner_text(), row.inner_text() if row else "no MAP-010")
    check("None saved" in app.text("[data-test=cr-analyses]"), "analyses section")
    check("dmh-nav-on" in app.page.get_attribute("[data-nav=releases]", "class"), "Releases & CRs highlighted")
    app.go("#dmh:cr/CR-2550")
    check("listed on the cr" in app.text("[data-test=cr-objects-card]").lower(), app.text("[data-test=cr-objects-card]"))


@test("US-22 AC-3 Go live: the dialog gives the count; the release is Live and current; the mappings are flagged")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    body = go_live_r253(app)
    check("1 mapping will be flagged Needs re-check" in body and "MAP-009" in body, body)
    rel = [r for r in app.records(CF, "releases") if r["name"] == "R25.3"][0]
    check(rel["status"] == "Live" and rel["liveBy"] == ME and sorted(rel["crs"]) == ["CR-2530", "CR-2544", "CR-2550"], rel)
    s = app.records(CF, "settings")[0]
    check(s["currentRelease"] == "R25.3", s)
    check(app.text("[data-test=current-release]") == "Current release: R25.3", "shown")
    check(not app.page.query_selector("[data-release='R25.3'] [data-test=go-live]"), "no second go live")
    # nothing was written to the mappings file
    m9 = [m for m in app.records(MP, "mappings") if m["id"] == "MAP-009"][0]
    check(m9.get("version") == 4, m9.get("version"))
    app.go("#dmh:search")
    app.page.click("[data-status='Needs re-check']")
    app.settle()
    check("MAP-009" in app.text("[data-test=results]"), app.text("[data-test=results]"))


@test("US-22 AC-4 Go live of a release whose CRs change nothing warns that nothing will be flagged")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    app.page.click("[data-test=add-release]")
    app.dialog_fill({"name": "R25.9", "goLive": "2027-06-01"})
    app.dialog_click("Add release")
    app.wait_toast("added")
    app.page.click("[data-release='R25.9'] [data-test=go-live]")
    body = app.dialog()
    check("Nothing will be flagged" in body, body)
    app.dialog_click("Cancel")
    rel = [r for r in app.records(CF, "releases") if r["name"] == "R25.9"][0]
    check(rel["status"] == "Planned", "cancel keeps it planned")


@test("US-22 Only hub admins and change managers manage releases")
def _(app):
    app.open(make_dummy.attachments(), user="Viewer Person", hash="#dmh:releases")
    check(not app.page.query_selector("[data-test=add-release]") and not app.page.query_selector("[data-test=go-live]"), "no buttons")
    check("change managers" in app.text("[data-test=manage-note]"), "note")
    app.open(make_dummy.attachments(), user="M. Lee", hash="#dmh:releases")
    check(app.page.query_selector("[data-release='R25.3'] [data-test=go-live]"), "change manager may go live")


@test("US-23 AC-1/2 The banner names the release and object; Mark verified saves a new version and clears it")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    go_live_r253(app)
    app.go("#dmh:mapping/MAP-009")
    check(app.text("[data-test=status]") == "Needs re-check", app.text("[data-test=status]"))
    banner = app.text("[data-test=recheck-banner]")
    check("Last verified for R25.2" in banner and "R25.3" in banner and "CALLED_AMT" in banner, banner)
    check(app.text("[data-test=mark-verified]") == "Mark verified for R25.3", app.text("[data-test=mark-verified]"))
    app.page.click("[data-test=mark-verified]")
    app.wait_toast("Verified for R25.3 by you. Version 5 saved.")
    check(app.text("[data-test=status]") == "Complete", app.text("[data-test=status]"))
    check(not app.page.query_selector("[data-test=recheck-banner]"), "banner gone")
    check("R25.3" in app.text("[data-test=verified]"), app.text("[data-test=verified]"))
    m9 = [m for m in app.records(MP, "mappings") if m["id"] == "MAP-009"][0]
    check(m9["version"] == 5 and m9["verifiedRelease"] == "R25.3" and m9["verifiedBy"] == ME, m9)


@test("US-23 AC-3 Change instead: Edit from the banner opens the wizard for a change that goes to review")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    go_live_r253(app)
    app.go("#dmh:mapping/MAP-009")
    app.page.click("[data-test=recheck-edit]")
    app.page.wait_for_selector("[data-test=wizard]")
    check("#dmh:edit/MAP-009" in app.page.url, app.page.url)


@test("US-19 AC-3 Impact analysis from a CR loads its objects as the start list")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:cr/CR-2550")
    app.page.click("[data-test=cr-impact]")
    app.page.wait_for_selector("[data-test=impact-form]")
    chips = [c.inner_text() for c in app.page.query_selector_all("[data-test=start-chip]")]
    check(len(chips) == 1 and "CALLED_AMT" in chips[0], chips)
    check("CR-2550" in app.text("[data-test=cr-loaded]"), "loaded from")
    check("MAP-009" in app.text("[data-test=results]"), app.text("[data-test=results]"))
    app.page.select_option("[data-test=from-cr]", "CR-2544")
    app.settle()
    chips = [c.inner_text() for c in app.page.query_selector_all("[data-test=start-chip]")]
    check(len(chips) >= 3, chips)


@test("Browse shows Returned for a mapping sent back, and Needs re-check after go live")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    row = app.page.query_selector("[data-row=DWA-COM-01-F03]")
    check("Returned" in row.inner_text(), row.inner_text())
    app.go("#dmh:releases")
    go_live_r253(app)
    app.go("#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    row = app.page.query_selector("[data-row=DWA-COM-01-F04]")
    check("Needs re-check" in row.inner_text() and row.get_attribute("data-group") == "complete", row.inner_text())


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
