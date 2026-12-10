"""
tests/ui_impact.py — browser tests of Epic F, impact analysis (US-17, US-18,
US-19 AC-1/2, US-20; FR-21 to FR-24). Uses the sample data of make_dummy.py.

Run: python3 tests/ui_impact.py   (add a word to run only tests whose name has it)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"


def start(app, *names, change=None, new_type=None):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:impact")
    for n in names:
        app.page.fill("[data-test=pick]", n)
        app.page.click("[data-test=add]")
        app.settle()
    if change:
        app.page.select_option("[data-test=change]", change)
        app.settle()
    if new_type:
        app.page.fill("[data-test=new-type]", new_type)
        app.page.press("[data-test=new-type]", "Tab")
        app.settle()


def rows(app):
    return [r.get_attribute("data-map") for r in app.page.query_selector_all("[data-test=impact-row]")]


def view(app, v):
    app.page.click("[data-test=view-%s]" % v)
    app.settle()


@test("US-17 AC-1 From a DWH column: Downstream, with the mapping, extraction columns and portal screens")
def _(app):
    start(app, "DWH.COMMITMENT.UNFUNDED_AMT")
    check(app.text("[data-test=direction]").lower() == "downstream", app.text("[data-test=direction]"))
    check(rows(app) == ["MAP-009"], rows(app))
    check("Extraction → Portal screens" in app.text("[data-map=MAP-009] [data-test=layers]"), app.text("[data-test=ba-view]"))
    view(app, "dev")
    retest = app.text("[data-test=retest]")
    check("EXT.COMMITMENT_FACT.UNFUNDED_AMT" in retest and "EXT.INVESTOR_SNAP.UNFUNDED" in retest, retest)
    view(app, "ops")
    screens = [s.get_attribute("data-screen") for s in app.page.query_selector_all("[data-test=portal-screen]")]
    check(screens == ["DWA-COM-01", "DWA-INV-02"], screens)


@test("US-17 AC-2 A column used only as a join key finds the mapping, marked via join key")
def _(app):
    start(app, "CAPITAL_CALL.COMMITMENT_ID")
    check(rows(app) == ["MAP-009"], rows(app))
    check("via join key" in app.text("[data-map=MAP-009]").lower(), app.text("[data-map=MAP-009]"))


@test("US-17 AC-3 BA view lists domain and the domain owners to inform")
def _(app):
    start(app, "APP_A.CAPITAL_CALL.CALLED_AMT")
    check(rows(app) == ["MAP-011", "MAP-009"], rows(app))
    check("Investor" in app.text("[data-map=MAP-009]"), "domain")
    check("A. Rossi" in app.text("[data-test=owners]"), app.text("[data-test=owners]"))


@test("US-17 AC-4 Rename finds the same mappings with other wording")
def _(app):
    start(app, "APP_A.CAPITAL_CALL.CALLED_AMT")
    before = (rows(app), app.text("[data-test=headline]"))
    app.page.select_option("[data-test=change]", "rename")
    app.settle()
    check(rows(app) == before[0], rows(app))
    check("renaming" in app.text("[data-test=headline]") and app.text("[data-test=headline]") != before[1], app.text("[data-test=headline]"))


@test("US-17 AC-5 A column no mapping uses: nothing recorded depends on it, only recorded mappings checked")
def _(app):
    start(app, "APP_A.COMMITMENT.CURRENCY")
    t = app.text("[data-test=nothing]")
    check("Nothing recorded depends on" in t and "Only recorded mappings are checked" in t, t)


@test("US-18 AC-1 From a job with Incident / failure: portal screens it feeds with the number of affected values")
def _(app):
    start(app, "JOB_EXT_COMMIT", change="incident")
    check(sorted(rows(app)) == ["MAP-009", "MAP-011", "MAP-012"], rows(app))
    view(app, "ops")
    com = app.text("[data-screen=DWA-COM-01]")
    check("3 affected values" in com, com)
    check("wrong or out of date" in app.page.input_value("[data-test=message]"), "incident wording")


@test("US-18 AC-2 From a portal screen: Upstream, listing the sources")
def _(app):
    start(app, "DWA-COM-01")
    check(app.text("[data-test=direction]").lower() == "upstream", app.text("[data-test=direction]"))
    check(sorted(rows(app)) == ["MAP-009", "MAP-010", "MAP-011", "MAP-012"], rows(app))
    check("Application DB → DWH → Extraction" in app.text("[data-map=MAP-009] [data-test=layers]"), "sources")


@test("US-18 AC-3 A draft message to portal users is shown and can be copied")
def _(app):
    start(app, "DWH.COMMITMENT.UNFUNDED_AMT")
    view(app, "ops")
    msg = app.page.input_value("[data-test=message]")
    check("Commitment summary (DWA-COM-01): Unfunded amount" in msg and "JOB_EXT_COMMIT" in msg, msg)
    app.page.click("[data-test=copy-message]")
    app.settle()
    check(app.page.evaluate("() => DMH.state.copiedMessage") == msg, "copied")


@test("US-18 AC-4 No portal screen reached: portal users are not affected")
def _(app):
    start(app, "APP_A.INVESTOR.INVESTOR_TYPE")
    check(rows(app) == ["MAP-013"], rows(app))
    view(app, "ops")
    check("portal users are not affected" in app.text("[data-test=no-portal]"), app.text("[data-test=view]"))


@test("US-19 AC-1/2 Pasted lines are matched, unmatched ones listed, each mapping once with what reaches it")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:impact")
    app.page.click("[data-test=impact-form] summary")
    app.page.fill("[data-test=paste]", "CAPITAL_CALL.CALLED_AMT\nCAPITAL_CALL.STATUS\nDWH.COMMITMENT.UNFUNDED_AMT\nNOPE.COLUMN\n")
    app.page.click("[data-test=paste-add]")
    app.settle()
    check(len(app.page.query_selector_all("[data-test=start-chip]")) == 3, "3 matched")
    check("NOPE.COLUMN" in app.text("[data-test=unmatched]"), app.text("[data-test=unmatched]"))
    check(rows(app) == ["MAP-011", "MAP-009"], rows(app))
    reach = app.text("[data-map=MAP-009]")
    check("CALLED_AMT" in reach and "STATUS" in reach and "UNFUNDED_AMT" in reach, reach)


@test("US-20 AC-1/2 Developer view: type per layer, changing column marked, DECIMAL(18,2) to (15,2) flagged and counted")
def _(app):
    start(app, "DWH.COMMITMENT.UNFUNDED_AMT")
    view(app, "dev")
    check(app.text("[data-test=mismatch-count]").startswith("1 data type mismatch"), app.text("[data-test=mismatch-count]"))
    bad = app.page.query_selector("[data-map=MAP-009] [data-mismatch]")
    check("EXT.INVESTOR_SNAP.UNFUNDED" in bad.inner_text() and "values can be cut off" in bad.inner_text(), bad.inner_text())
    changing = app.page.query_selector("[data-map=MAP-009] [data-changing]")
    check("DWH.COMMITMENT.UNFUNDED_AMT" in changing.inner_text(), changing.inner_text())


@test("US-20 A new data type is checked along the path: DECIMAL(20,4) into DECIMAL(18,2) is flagged")
def _(app):
    start(app, "APP_A.CAPITAL_CALL.CALLED_AMT", new_type="DECIMAL(20,4)")
    view(app, "dev")
    row = app.page.query_selector("[data-map=MAP-011] [data-changing]")
    check(row.get_attribute("data-mismatch") is not None and "DECIMAL(20,4)" in row.inner_text(), row.inner_text())
    check(app.text("[data-test=mismatch-count]").startswith("2 data type mismatches"), app.text("[data-test=mismatch-count]"))


@test("US-20 AC-3 Export as test checklist downloads the jobs and objects to retest")
def _(app):
    start(app, "DWH.COMMITMENT.UNFUNDED_AMT")
    view(app, "dev")
    with app.page.expect_download() as d:
        app.page.click("[data-test=export]")
    path = d.value.path()
    with open(path, encoding="utf-8") as f:
        csv = f.read()
    check(d.value.suggested_filename == "impact-checklist.csv", d.value.suggested_filename)
    check("Job to re-run,JOB_EXT_COMMIT" in csv and "Type mismatch,EXT.INVESTOR_SNAP.UNFUNDED" in csv, csv)


@test("FR-11 See impact on a mapping page starts from that mapping's columns")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mapping/MAP-013")
    app.page.click("[data-test=see-impact]")
    app.settle(250)
    chips = app.text("[data-test=start]")
    check("APP_A.INVESTOR.INVESTOR_TYPE" in chips, chips)
    check(rows(app) == ["MAP-013"], rows(app))


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else None)
