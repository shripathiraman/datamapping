"""
tests/ui_analyses.py — browser tests of US-21, save an impact analysis and
link it to a CR, release or incident (FR-25, FR-35). Uses the sample data of
make_dummy.py: CR-2550 (R25.3, planned) lists CAPITAL_CALL.CALLED_AMT, which
the Complete mapping MAP-009 uses.

Run: python3 tests/ui_analyses.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
CF = "dmh-config.json"
CALLED = "column:" + make_dummy.T_CALL["id"] + "|C-CALLED"


def sample(analyses=None, cr2550_objects=None):
    a = make_dummy.attachments()
    doc = json.loads(a[CF]["body"])
    if analyses is not None:
        doc["collections"]["analyses"] = analyses
    if cr2550_objects is not None:
        for c in doc["collections"]["crs"]:
            if c["key"] == "CR-2550":
                c["objects"] = cr2550_objects
    a[CF]["body"] = json.dumps(doc)
    return a


SAVED = {"id": "IA-OLD001", "rev": 1, "name": "Called amount to 4 decimals", "link": {"kind": "cr", "id": "CR-2550"},
         "objects": [CALLED], "change": "type", "newType": "DECIMAL(20,4)", "savedBy": "A. Rossi", "savedAt": "2026-12-01T09:00:00.000Z",
         "result": {"direction": "Downstream", "change": "type", "nothing": False, "mismatchCount": 0, "owners": [], "portal": [], "jobs": [], "retest": [],
                    "rows": [{"m": {"id": "MAP-009", "field": "Unfunded commitment (old name)"}, "status": "Complete", "domain": "Investor", "owner": "A. Rossi",
                              "via": [{"object": "APP_A.CAPITAL_CALL.CALLED_AMT", "how": "as calculation input", "layer": "APP_DB"}],
                              "layers": ["Application DB"], "dev": [], "mismatches": 0}]}}


@test("US-21 AC-1 Save an analysis linked to the CR it started from; it is listed on the screen and on the CR")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:cr/CR-2550")
    app.page.click("[data-test=cr-impact]")
    app.page.wait_for_selector("[data-test=save-analysis]")
    app.page.click("[data-test=save-analysis]")
    app.dialog()
    check(app.page.is_checked("dialog[open] [name=linkKind][value=cr]"), "CR link chosen")
    check(app.page.input_value("dialog[open] [name=linkCr]") == "CR-2550", app.page.input_value("dialog[open] [name=linkCr]"))
    app.dialog_fill({"name": "Called amount precision"})
    app.dialog_click("Save")
    app.wait_toast("Analysis saved · linked to CR-2550")
    rec = app.records(CF, "analyses")[0]
    check(rec["name"] == "Called amount precision" and rec["link"] == {"kind": "cr", "id": "CR-2550"} and rec["objects"] == [CALLED], rec)
    check(rec["savedBy"] == ME and [r["m"]["id"] for r in rec["result"]["rows"]] == ["MAP-011", "MAP-009"], rec["result"]["rows"])
    check("Called amount precision" in app.text("[data-test=saved-analyses]"), "listed on the impact screen")
    app.go("#dmh:cr/CR-2550")
    row = app.page.query_selector("[data-test=cr-analysis]")
    check(row and "Called amount precision" in row.inner_text() and "2 mappings affected" in row.inner_text(), row.inner_text() if row else "none")


@test("US-21 AC-1 Link to a release or an incident; an incident needs its reference")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:impact")
    app.page.fill("[data-test=pick]", "APP_A.CAPITAL_CALL.CALLED_AMT")
    app.page.click("[data-test=add]")
    app.settle()
    app.page.click("[data-test=save-analysis]")
    app.dialog()
    app.page.check("dialog[open] [name=linkKind][value=incident]")
    check(app.page.is_visible("dialog[open] [name=linkIncident]") and not app.page.is_visible("dialog[open] [name=linkCr]"), "incident field shown")
    app.dialog_click("Save")
    check("incident reference" in app.page.inner_text("dialog[open] [data-err=linkIncident]"), "reference required")
    app.dialog_fill({"linkIncident": "INC-20431"})
    app.dialog_click("Save")
    app.wait_toast("linked to Incident INC-20431")
    app.page.click("[data-test=save-analysis]")
    app.dialog()
    app.page.check("dialog[open] [name=linkKind][value=release]")
    app.dialog_fill({"linkRelease": "REL-R253", "name": "For the release"})
    app.dialog_click("Save")
    app.wait_toast("linked to Release R25.3")
    links = sorted(json.dumps(a.get("link")) for a in app.records(CF, "analyses"))
    check(links == sorted([json.dumps({"kind": "incident", "id": "INC-20431"}), json.dumps({"kind": "release", "id": "REL-R253"})]), links)


@test("US-21 AC-2 A saved analysis shows its result as saved; Re-run shows the current one")
def _(app):
    app.open(sample(analyses=[SAVED]), user=ME, hash="#dmh:analysis/IA-OLD001")
    check(app.text("[data-test=analysis-name]") == "Called amount to 4 decimals", app.text("[data-test=analysis-name]"))
    check("Unfunded commitment (old name)" in app.text("[data-test=results]"), "the saved result, not today's")
    check("as it was saved" in app.text("[data-test=frozen-note]"), "note")
    check(app.text("[data-test=direction]").lower() == "downstream", "direction shown (Codex on PR 20)")
    check(app.text("[data-test=analysis-link]") == "CR-2550", app.text("[data-test=analysis-link]"))
    check("dmh-nav-on" in app.page.get_attribute("[data-nav=impact]", "class"), "Impact analysis highlighted")
    app.page.click("[data-test=rerun]")
    app.page.wait_for_selector("[data-test=impact-form]")
    t = app.text("[data-test=results]")
    check("Unfunded commitment" in t and "(old name)" not in t, t)
    check(app.page.input_value("[data-test=new-type]") == "DECIMAL(20,4)", "type of change kept")


@test("US-21 / FR-35 Go live counts the objects of analyses saved for the release's CRs")
def _(app):
    app.open(sample(analyses=[SAVED], cr2550_objects=[]), user=ME, hash="#dmh:cr/CR-2550")
    check("from a saved analysis" in app.text("[data-test=cr-objects-card]").lower(), app.text("[data-test=cr-objects-card]"))
    app.go("#dmh:releases")
    app.page.click("[data-release='R25.3'] [data-test=go-live]")
    body = app.dialog()
    check("1 mapping will be flagged Needs re-check" in body, body)


@test("US-21 The person who saved it (or a hub admin) can delete a saved analysis")
def _(app):
    app.open(sample(analyses=[SAVED]), user="Viewer Person", hash="#dmh:analysis/IA-OLD001")
    check(not app.page.query_selector("[data-test=delete-analysis]"), "others cannot")
    app.open(sample(analyses=[SAVED]), user="A. Rossi", hash="#dmh:analysis/IA-OLD001")
    app.page.click("[data-test=delete-analysis]")
    app.dialog()
    app.dialog_click("Delete")
    app.wait_toast("Saved analysis deleted")
    check(app.records(CF, "analyses") == [], "removed")
    check("#dmh:impact" in app.page.url, app.page.url)


@test("US-22 A CR of a live release cannot be moved to another release")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:cr/CR-2481")
    app.page.click("[data-test=edit-cr]")
    app.dialog()
    check(app.page.is_disabled("dialog[open] [name=release]"), "release locked")
    check("is live" in app.page.inner_text("dialog[open] [data-row=release]"), "says why")
    app.dialog_fill({"title": "Unfunded commitment shown on the portal"})
    app.dialog_click("Save")
    app.wait_toast("CR-2481 saved")
    cr = [c for c in app.records(CF, "crs") if c["key"] == "CR-2481"][0]
    check(cr["release"] == "REL-R251" and cr["title"] == "Unfunded commitment shown on the portal", cr)


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
