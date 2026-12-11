"""
tests/ui_browse.py — browser tests of US-25, browse every field and find what
is not mapped (FR-32). Uses the sample data of make_dummy.py: portal screen
DWA-COM-01 has 5 fields, 4 used by a mapping and "Total unfunded" by none.

Run: python3 tests/ui_browse.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
MS = "dmh-master.json"


def sample(technical_column=None):
    a = make_dummy.attachments()
    if technical_column:
        doc = json.loads(a[MS]["body"])
        for t in doc["collections"]["tables"]:
            for c in t["columns"]:
                if c["id"] == technical_column:
                    c["technical"] = True
        a[MS]["body"] = json.dumps(doc)
    return a


def groups(app):
    return [r.get_attribute("data-group") for r in app.page.query_selector_all("[data-test=browse-row]")]


@test("US-25 AC-1 Portal screens by default: the screens on the left with 'n fields · m not mapped'")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse")
    labels = [a.inner_text().strip() for a in app.page.query_selector_all("[data-test=browse-sources] a")]
    check(labels == ["Data Web Analytics portal screens", "Application A screens", "Application DB", "DWH DB", "Extraction"], labels)
    check("dmh-tab-on" in app.page.get_attribute("[data-source='app:DWA_PORTAL']", "class"), "portal screens chosen")
    item = app.page.query_selector("[data-item=DWA-COM-01] [data-test=item-counts]")
    check(item.inner_text() == "5 fields · 1 not mapped", item.inner_text())
    check("not mapped" in app.text("[data-test=browse-overview]"), app.text("[data-test=browse-overview]"))


@test("US-25 AC-2 A screen lists every field with kind, status and its mapping or Map it, and % traced end to end")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    rows = app.page.query_selector_all("[data-test=browse-row]")
    check(len(rows) == 5, len(rows))
    g = groups(app)
    pct = round(100 * g.count("complete") / 5)
    check(app.text("[data-test=traced-pct]") == "%d%%" % pct, app.text("[data-test=browse-summary]"))
    unf = app.page.query_selector("[data-row=DWA-COM-01-F04]")
    check("Unfunded commitment" in unf.inner_text() and "MAP-009" in unf.inner_text(), unf.inner_text())
    total = app.page.query_selector("[data-row=DWA-COM-01-F05]")
    check(total.get_attribute("data-group") == "notMapped" and total.query_selector("[data-test=map-it]"), total.inner_text())
    check("Total" in total.inner_text(), "kind shown")
    called = app.page.query_selector("[data-row=DWA-COM-01-F02]")
    check(called.get_attribute("data-group") == "progress" and "In review" in called.inner_text(), called.inner_text())


@test("US-25 AC-3 The Not mapped chip leaves only the unmapped fields")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    check(app.text("[data-count=notMapped]") == "1", app.text("[data-test=browse-chips]"))
    app.page.click("[data-test=chip-notMapped]")
    app.settle()
    check(groups(app) == ["notMapped"], groups(app))
    check("Total unfunded" in app.text("[data-test=browse-rows]"), app.text("[data-test=browse-rows]"))


@test("US-25 AC-4 Map it opens the wizard at step 4 with that screen and field filled in")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    app.page.click("[data-row=DWA-COM-01-F05] [data-test=map-it]")
    app.page.wait_for_selector("[data-test=wizard][data-step='4']")
    check(app.page.input_value("[name='screens.0.screen']") == "DWA-COM-01", app.page.input_value("[name='screens.0.screen']"))
    check(app.page.input_value("[name='screens.0.field']") == "DWA-COM-01-F05", app.page.input_value("[name='screens.0.field']"))


@test("US-25 AC-5 A DWH table lists every column as mapped, not mapped or Technical; Technical is not counted")
def _(app):
    app.open(sample(technical_column="C-DCOMMITID"), user=ME, hash="#dmh:browse/layer:DWH")
    app.page.click("[data-item='T-DWH-DWH.COMMITMENT']")
    app.page.wait_for_selector("[data-test=browse-rows]")
    g = dict((r.get_attribute("data-row"), r.get_attribute("data-group")) for r in app.page.query_selector_all("[data-test=browse-row]"))
    check(len(g) == 4 and g["C-DCOMMITID"] == "technical", g)
    check(all(v in ("complete", "gap", "progress", "notMapped", "technical") for v in g.values()), g)
    check(app.text("[data-count=technical]") == "1", app.text("[data-test=browse-chips]"))
    check("3 columns" in app.text("[data-test=browse-summary]") and "1 technical, not counted" in app.text("[data-test=browse-summary]"),
          app.text("[data-test=browse-summary]"))


@test("US-25 Map it on a column opens the wizard with the column filled in")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse/layer:DWH|T-DWH-DWH.INVESTOR")
    btn = app.page.query_selector("[data-row=C-DINVID] [data-test=map-it]")
    row = "C-DINVID"
    btn.click()
    app.page.wait_for_selector("[data-test=wizard][data-step='2']")
    check(app.page.input_value("[name='dwh.0.table']") == "T-DWH-DWH.INVESTOR", app.page.input_value("[name='dwh.0.table']"))
    check(app.page.input_value("[name='dwh.0.column']") == row, row)


@test("US-25 A view-only user sees the gaps but cannot use Map it")
def _(app):
    app.open(sample(), user=ME, operations="view", hash="#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    check(app.page.is_disabled("[data-test=map-it]"), "Map it disabled")


@test("US-25 Technical column flag is set in the table register")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:tables/T-DWH-DWH.COMMITMENT")
    app.page.click("[data-col=C-DCOMMITID] [data-act=edit-col]")
    app.page.check("[name=technical]")
    app.dialog_click("Save")
    app.wait_toast("")
    cols = [c for t in app.records(MS, "tables") if t["id"] == "T-DWH-DWH.COMMITMENT" for c in t["columns"]]
    check([c.get("technical") for c in cols if c["id"] == "C-DCOMMITID"] == [True], cols)


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else None)
