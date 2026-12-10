"""
tests/ui_import.py — browser tests of Epic D, bulk import (US-13, US-14,
FR-28 to FR-31) and the review of an import batch (US-15 AC-6). Uses the sample
data of make_dummy.py and CSV files made here.

Run: python3 tests/ui_import.py   (add a word to run only tests whose name has it)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
MP = "dmh-mappings.json"
MS = "dmh-master.json"
HEAD = ("Business field,Domain,Description,Business owner,CR,Target release,Layer,Table or screen ID,"
        "Column or field label,Used as,Joins to,Condition,Transformation,Rule,Job")


def mapping_file(sep=","):
    """48 rows: 15 new mappings of 3 rows each (45 valid), 1 table in lower case (warning), 2 unknown tables (errors)."""
    lines = [HEAD]
    for i in range(1, 16):
        f = "Imported field %02d" % i
        lines.append("%s,Investor,Loaded from the old sheet,,CR-3000,R26.1,Application DB,APP_A.COMMITMENT,AMOUNT,Value shown,,,,," % f)
        lines.append("%s,Investor,,,,,DWH DB,DWH.COMMITMENT,COMMITMENT_AMT,,,,Renamed only,," % f)
        lines.append("%s,Investor,,,,,Screen,DWA-COM-01,Commitment,,,,,," % f)
    lines.append("Imported field 01,Investor,,,,,Application DB,app_a.investor,LEGAL_NAME,Filter,,<> '',,,")
    lines.append("Imported field 16,Investor,,,,,Application DB,APP_A.NAV_PS,NAV,Value shown,,,,,")
    lines.append("Imported field 17,Investor,,,,,Extraction,EXT.UNKNOWN,X,,,,,Direct copy,JOB_EXT_COMMIT")
    text = "\r\n".join(lines) + "\r\n"
    return text.replace(",", sep) if sep != "," else text


def upload(app, text, kind="mappings", name="mappings.csv", update=False):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:import")
    app.page.check("[data-test=kind-%s]" % kind)
    app.settle()
    app.page.click("[data-test=next]")
    app.settle()
    if update:
        app.page.check("[data-test=update]")
    app.page.set_input_files("[data-test=file]", files=[{"name": name, "mimeType": "text/csv", "buffer": text.encode("utf-8")}])
    app.page.wait_for_selector("[data-test=import-rows], [data-test=file-error]", timeout=5000)
    app.settle()


def count(app, level):
    return app.text("[data-count=%s]" % level)


def recs(app, file, coll):
    return app.records(file, coll)


@test("US-13 AC-1 The Mappings template downloads with the columns, the allowed values and an example row")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:import")
    with app.page.expect_download() as d:
        app.page.click("[data-test=download-template]")
    with open(d.value.path(), encoding="utf-8-sig") as f:
        text = f.read()
    check(d.value.suggested_filename == "dmh-template-mappings.csv", d.value.suggested_filename)
    check(text.startswith(HEAD), text[:200])
    check("Investor | Fund accounting" in text and "Value shown | Calc input | Join key | Filter" in text, "allowed values")
    check("Example field" in text, "example row")


@test("US-13 AC-2 A 48-row file: 45 valid, 1 warning with a fix, 2 errors with reasons, and filter tabs")
def _(app):
    upload(app, mapping_file())
    check((count(app, "all"), count(app, "valid"), count(app, "warn"), count(app, "error")) == ("48", "45", "1", "2"),
          app.text("[data-test=filters]"))
    warn = app.page.query_selector("[data-test=import-row][data-level=warn]")
    check("Use APP_A.INVESTOR" in warn.inner_text(), warn.inner_text())
    app.page.click("[data-test=filter-error]")
    app.settle()
    errs = app.text("[data-test=import-rows]")
    check(len(app.page.query_selector_all("[data-test=import-row]")) == 2, "only errors shown")
    check("APP_A.NAV_PS is not registered" in errs and "EXT.UNKNOWN is not registered" in errs, errs)


@test("US-13 AC-3 The one-click fix turns the row Valid")
def _(app):
    upload(app, mapping_file())
    app.page.click("[data-test=fix]")
    app.settle()
    check((count(app, "valid"), count(app, "warn")) == ("46", "0"), app.text("[data-test=filters]"))
    check(app.text("[data-test=submit-import]") == "Submit 46 rows for review", app.text("[data-test=submit-import]"))


@test("US-13 AC-4 Submit creates one batch in the review queue; nothing is live; the 2 errors are in the report")
def _(app):
    upload(app, mapping_file())
    app.page.click("[data-test=fix]")
    app.settle()
    with app.page.expect_download() as d:
        app.page.click("[data-test=error-report]")
    with open(d.value.path(), encoding="utf-8-sig") as f:
        report = f.read().strip().splitlines()
    check(len(report) == 3 and report[0].startswith("Line,Reason"), report)
    before = len(recs(app, MP, "mappings"))
    app.page.click("[data-test=submit-import]")
    app.wait_toast("IMP-001 submitted")
    b = recs(app, MP, "imports")[0]
    check(b["id"] == "IMP-001" and b["workflow"] == "review" and b["counts"]["importable"] == 46 and b["counts"]["leftOut"] == 2, b["counts"])
    check(b["counts"]["newItems"] == 15 and len(recs(app, MP, "mappings")) == before, "nothing live before approval")
    check(b["reviewers"] == ["A. Rossi", "J. Weber"], b["reviewers"])
    rossi = app.second(user="A. Rossi", hash="#dmh:review/IMP-001")
    check("IMP-001" in [a.get_attribute("data-map") for a in rossi.page.query_selector_all("[data-test=queue-item]")], "one item in the queue")
    check(rossi.text("[data-count=new]") == "15" and rossi.text("[data-count=left-out]") == "2", rossi.text("[data-test=batch-counts]"))


@test("US-13 AC-5 An existing business field is an Error unless Update existing is on; then before/after in review")
def _(app):
    text = HEAD + "\r\nUnfunded commitment,Investor,,,,,DWH DB,DWH.COMMITMENT,CALLED_TO_DATE,,,,Derived / calculated,SUM(X),\r\n"
    upload(app, text)
    check("already exists (MAP-009)" in app.text("[data-test=import-rows]"), app.text("[data-test=import-rows]"))
    app.page.click("[data-test=back]")
    app.settle()
    app.page.check("[data-test=update]")
    app.page.set_input_files("[data-test=file]", files=[{"name": "u.csv", "mimeType": "text/csv", "buffer": text.encode()}])
    app.page.wait_for_selector("[data-test=import-rows]")
    app.settle()
    check(count(app, "valid") == "1" and "Updates MAP-009" in app.text("[data-test=import-rows]"), app.text("[data-test=import-rows]"))
    app.page.click("[data-test=submit-import]")
    app.wait_toast("submitted")
    weber = app.second(user="J. Weber", hash="#dmh:review/IMP-001")
    diff = weber.text("[data-test=batch-diff]")
    check("DWH DB target" in diff and "CALLED_TO_DATE" in diff and "UNFUNDED_AMT" in diff, diff)
    weber.page.click("[data-test=approve]")
    weber.wait_toast("approved and published")
    m = [x for x in recs(weber, MP, "mappings") if x["id"] == "MAP-009"][0]
    check(m["version"] == 2 and m["dwh"][0]["column"] == "C-DCALLED" and len(m["app"]) == 4, "updated DWH, kept the 4 sources")


@test("US-13 AC-6 The same rows with semicolons give the same result")
def _(app):
    upload(app, mapping_file(sep=";"))
    check((count(app, "valid"), count(app, "warn"), count(app, "error")) == ("45", "1", "2"), app.text("[data-test=filters]"))


@test("US-13 AC-7 A file over 5,000 rows is rejected with the limit")
def _(app):
    rows = [HEAD] + ["F%d,Investor,,,,,DWH DB,DWH.COMMITMENT,COMMITMENT_AMT,,,,,," % i for i in range(5001)]
    upload(app, "\r\n".join(rows))
    check("the limit is 5000" in app.text("[data-test=file-error]"), app.text("[data-test=file-error]"))


@test("US-15 AC-6 A reviewer approves the batch as a whole: 15 approved mappings; return needs a comment")
def _(app):
    upload(app, mapping_file())
    app.page.click("[data-test=submit-import]")
    app.wait_toast("submitted")
    check("another reviewer has to approve it" in app.text("[data-test=four-eyes]"), "four eyes on a batch")
    rossi = app.second(user="A. Rossi", hash="#dmh:review/IMP-001")
    rossi.page.click("[data-test=approve]")
    rossi.wait_toast("approved and published")
    new = [m for m in recs(rossi, MP, "mappings") if m.get("importBatch") == "IMP-001"]
    check(len(new) == 15 and all(m["workflow"] == "approved" and m["approvedBy"] == "A. Rossi" for m in new), len(new))
    check(recs(rossi, MP, "imports")[0]["workflow"] == "approved", "batch approved")
    f1 = [m for m in new if m["field"] == "Imported field 01"][0]
    check(len(f1["app"]) == 2 and f1["app"][1]["usedAs"] == "Filter" and f1["portalFields"] == ["DWA-COM-01-F02"], f1)


@test("US-15 AC-6 Returning a batch puts it in the submitter's Returned to me with the comment")
def _(app):
    upload(app, mapping_file())
    app.page.click("[data-test=submit-import]")
    app.wait_toast("submitted")
    rossi = app.second(user="A. Rossi", hash="#dmh:review/IMP-001")
    rossi.page.fill("[data-test=comment]", "Split by domain please.")
    rossi.page.click("[data-test=return]")
    rossi.wait_toast("returned to")
    app.set_user(ME)
    app.go("#dmh:mywork/returned")
    app.page.reload()
    app.page.wait_for_selector("#dmh-root[data-test=ready]")
    app.settle()
    check("Split by domain please." in app.text("[data-map=IMP-001]"), app.text("[data-test=mywork-list]"))


@test("US-14 AC-1/4 Tables & columns: new tables and columns after approval; a bad data type is an Error naming it")
def _(app):
    rows = ["Layer,Schema,Table,Column,Data type,Key,Nullable"]
    for t in range(1, 4):
        for c in range(1, 14 if t < 3 else 15):
            rows.append('DWH DB,DWH,NEW_T%d,COL_%02d,"DECIMAL(18,2)",N,Y' % (t, c))
    rows.append('DWH DB,DWH,NEW_T1,BAD_COL,"DECIMEL(18,2)",N,Y')
    upload(app, "\r\n".join(rows), kind="tables", name="tables.csv")
    check((count(app, "valid"), count(app, "error")) == ("40", "1"), app.text("[data-test=filters]"))
    check("DECIMEL(18,2)" in app.text("[data-level=error]"), app.text("[data-level=error]"))
    app.page.click("[data-test=submit-import]")
    app.wait_toast("submitted")
    gov = app.second(user="Data Governance", hash="#dmh:review/IMP-001")
    gov.page.click("[data-test=approve]")
    gov.wait_toast("approved and published")
    tables = {t["name"]: t for t in recs(gov, MS, "tables")}
    check(all("NEW_T%d" % i in tables for i in (1, 2, 3)), list(tables))
    check(sum(len(tables["NEW_T%d" % i]["columns"]) for i in (1, 2, 3)) == 40, "40 columns")
    gov.go("#dmh:tables/T-DWH-DWH.NEW_T1")
    check("NEW_T1" in gov.text("[data-test=main]"), "in the register")


@test("US-14 AC-2/3 Screens & fields: fields added after approval; an unknown screen is an Error")
def _(app):
    rows = ["Screen ID,Field label,Kind,Position"] + ["DWA-INV-02,New field %d,Column,%d" % (i, i + 2) for i in range(1, 13)]
    rows.append("DWA-XXX,Ghost,Column,1")
    upload(app, "\r\n".join(rows), kind="fields", name="fields.csv")
    check((count(app, "valid"), count(app, "error")) == ("12", "1"), app.text("[data-test=filters]"))
    check("DWA-XXX is not registered" in app.text("[data-level=error]"), app.text("[data-level=error]"))
    app.page.click("[data-test=submit-import]")
    app.wait_toast("submitted")
    gov = app.second(user="Data Governance", hash="#dmh:review/IMP-001")
    gov.page.click("[data-test=approve]")
    gov.wait_toast("approved and published")
    fields = [f for f in recs(gov, MS, "screenFields") if f["screen"] == "DWA-INV-02"]
    check(len(fields) == 14, len(fields))


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else None)
