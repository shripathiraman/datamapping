"""
tests/ui_dashboard.py — browser tests of US-26, the coverage dashboard (FR-33).
Uses the sample data of make_dummy.py: 7 counted portal fields on Commitment
summary and Investor snapshot, 2 traced by MAP-009; MAP-010 (Investor) is a
gap because it is not extracted yet; R25.3 is planned and its Go live flags
MAP-009 for re-check.

Run: python3 tests/ui_dashboard.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
MS = "dmh-master.json"


def value(app, kpi):
    return app.text("[data-test=%s-value]" % kpi)


@test("US-26 AC-1 Figures: portal fields traced against the inventory, with not mapped, gaps, re-check, draft or review")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:dashboard")
    check(app.page.query_selector("[data-nav=dashboard].dmh-nav-on"), "top bar item is live and on")
    check(value(app, "kpi-traced") == "29%", value(app, "kpi-traced"))
    check(app.text("[data-test=kpi-traced-text]") == "2 of 7 fields in the inventory", app.text("[data-test=kpi-traced-text]"))
    check(value(app, "kpi-notmapped") == "2", value(app, "kpi-notmapped"))
    check(value(app, "kpi-gap") == "1", value(app, "kpi-gap"))
    check(value(app, "kpi-recheck") == "0", value(app, "kpi-recheck"))
    check(value(app, "kpi-mappings") == "6", value(app, "kpi-mappings"))
    check(app.text("[data-test=release]") == "R25.2", app.text("[data-test=release]"))
    rows = app.page.query_selector_all("[data-test=portal-screen]")
    check([r.inner_text().split("\n")[0] for r in rows] == ["Commitment summary", "Investor snapshot"], [r.inner_text() for r in rows])
    check(app.text("[data-test=portal-screen][data-screen=DWA-COM-01] [data-test=screen-traced]") == "1 of 5", "per screen")


@test("US-26 AC-1 After Go live the mapping it flags counts as Needs re-check")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    app.page.click("[data-release='R25.3'] [data-test=go-live]")
    app.dialog()
    app.dialog_click("Go live")
    app.wait_toast("R25.3 is live")
    app.go("#dmh:dashboard")
    check(value(app, "kpi-recheck") == "1", value(app, "kpi-recheck"))
    check(app.text("[data-test=release]") == "R25.3", app.text("[data-test=release]"))
    first = app.text("[data-test=activity-row]")
    check("took R25.3 live · 1 mapping still needs re-check" in first, first)


@test("US-26 AC-2 Choosing a domain lists its open gaps with what is missing")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:dashboard")
    inv = app.page.query_selector("[data-test=domain][data-domain=D-INV]")
    check(inv.get_attribute("aria-pressed") == "true", "the domain with gaps is chosen first")
    gap = app.text("[data-test=gap][data-map=MAP-010]")
    check("Investor name" in gap and "Missing: Extraction (not extracted yet)" in gap, gap)
    app.page.click("[data-test=domain][data-domain=D-FUND]")
    app.settle()
    check(app.page.url.endswith("#dmh:dashboard/D-FUND"), app.page.url)
    check(app.text("[data-test=gaps-head]") == "Open gaps in Fund accounting", app.text("[data-test=gaps-head]"))
    check(app.page.query_selector("[data-test=no-gaps]"), "no gaps in Fund accounting")
    app.page.click("[data-test=domain][data-domain=D-INV]")
    app.settle()
    app.page.click("[data-test=gap][data-map=MAP-010] a")
    app.settle()
    check(app.page.url.endswith("#dmh:mapping/MAP-010"), app.page.url)


@test("US-26 AC-3 Technical fields are not counted")
def _(app):
    a = make_dummy.attachments()
    doc = json.loads(a[MS]["body"])
    for f in doc["collections"]["screenFields"]:
        if f["screen"] == "DWA-COM-01" and f["kind"] != "Technical":
            f["kind"] = "Technical"
            break
    a[MS]["body"] = json.dumps(doc)
    app.open(a, user=ME, hash="#dmh:dashboard")
    t = app.text("[data-test=kpi-traced-text]")
    check(t.endswith("of 6 fields in the inventory"), t)


@test("US-26 AC-4 Recent activity lists the last changes with who and when; links lead on")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:dashboard")
    rows = app.page.query_selector_all("[data-test=activity-row]")
    check(0 < len(rows) <= 10, len(rows))
    first = rows[0].inner_text()
    check(first.startswith("A. Rossi sent Investor name for review MAP-010") and "09 Dec 2026" in first, first)
    app.page.click("[data-test=see-gaps]")
    app.settle()
    check(app.page.query_selector(".dmh-schip-on[data-status='Has gaps']"), "search opens on Has gaps")
    app.go("#dmh:dashboard")
    app.page.click("[data-test=browse-unmapped]")
    app.settle()
    check(app.page.url.endswith("#dmh:browse/" + "app%3ADWA_PORTAL%7CDWA-COM-01"), app.page.url)
    check(app.page.query_selector("[data-test=chip-notMapped].dmh-tab-on"), "browse opens on Not mapped")


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
