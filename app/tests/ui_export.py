"""
tests/ui_export.py — browser tests of US-06, export search and browse results
to Excel (FR-10, FR-32). The downloaded .xlsx is opened with openpyxl, as a
stand-in for Excel itself (AC-3: it must open without a repair and keep é, ü, €).

Run: python3 tests/ui_export.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys
import tempfile

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
MP = "dmh-mappings.json"


def sample(rename=None):
    a = make_dummy.attachments()
    if rename:
        doc = json.loads(a[MP]["body"])
        for m in doc["collections"]["mappings"]:
            if m["id"] in rename:
                m["field"] = rename[m["id"]]
        a[MP]["body"] = json.dumps(doc)
    return a


def download(app, sel):
    with app.page.expect_download() as d:
        app.page.click(sel)
    path = os.path.join(tempfile.mkdtemp(), d.value.suggested_filename)
    d.value.save_as(path)
    wb = openpyxl.load_workbook(path)   # the saved name ends in .xlsx, which openpyxl needs
    return d.value.suggested_filename, wb


def values(ws):
    return [[c if c is not None else "" for c in r] for r in ws.iter_rows(values_only=True)]


@test("US-06 AC-1 Search export: every filtered result, one row each, one column per layer")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:search")
    app.page.fill("[data-test=q]", "commitment")
    app.settle(400)
    shown = int(app.text("[data-test=result-count]").split()[0])
    name, wb = download(app, "[data-test=export]")
    check(name.startswith("dmh-search-") and name.endswith(".xlsx"), name)
    check(wb.sheetnames == ["Search results"], wb.sheetnames)
    rows = values(wb.active)
    check(rows[0][6:] == ["Source application screens", "Application DB", "DWH DB", "Extraction", "Portal screens"], rows[0])
    check(len(rows) - 1 == shown, "%d rows, %d results" % (len(rows) - 1, shown))
    m9 = [r for r in rows if r[0] == "MAP-009"][0]
    check("CAPITAL_CALL.CALLED_AMT" in m9[7] and "= APP_A.COMMITMENT.COMMITMENT_ID" in m9[7], m9[7])
    check(m9[2] == "Complete" and m9[4] == "R25.2", m9[:6])
    check("exported" in app.toast().lower(), "toast")


@test("US-06 AC-1 The status chip filters the export too")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:search")
    app.page.click("[data-status='In review']")
    app.settle()
    shown = int(app.text("[data-test=result-count]").split()[0])
    _, wb = download(app, "[data-test=export]")
    rows = values(wb.active)
    check(len(rows) - 1 == shown and all(r[2] == "In review" for r in rows[1:]), rows)


@test("US-06 AC-2 Browse export with the Not mapped chip has only those fields")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse/app:DWA_PORTAL|DWA-COM-01")
    app.page.click("[data-test=chip-notMapped]")
    app.settle()
    n = len(app.page.query_selector_all("[data-test=browse-row]"))
    name, wb = download(app, "[data-test=export]")
    check(name.startswith("dmh-browse-DWA-COM-01-"), name)
    rows = values(wb.active)
    check(rows[0] == ["#", "Field", "Kind", "Status", "Mappings"], rows[0])
    check(len(rows) - 1 == n and all(r[3] == "Not mapped" for r in rows[1:]), rows)
    check("Total unfunded" in [r[1] for r in rows], rows)


@test("US-06 AC-2 Browse export of a table lists its columns with Used as and mappings")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:browse/layer:APP_DB|" + make_dummy.T_CALL["id"])
    _, wb = download(app, "[data-test=export]")
    rows = values(wb.active)
    check(rows[0] == ["Column", "Data type", "Key", "Used as", "Status", "Mappings"], rows[0])
    called = [r for r in rows if r[0] == "CALLED_AMT"][0]
    check("MAP-009" in called[5] and "Calc input" in called[3], called)


@test("US-06 AC-3 The file opens and keeps é, ü and €")
def _(app):
    app.open(sample(rename={"MAP-009": "Montant appelé € (Grüße)"}), user=ME, hash="#dmh:search")
    _, wb = download(app, "[data-test=export]")
    names = [r[1] for r in values(wb.active)]
    check("Montant appelé € (Grüße)" in names, names)


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
