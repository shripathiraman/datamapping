"""
tests/ui_registers.py — browser tests of Epic A, master data: the table register
(US-01), the screen registry and field lists (US-02, US-03) and admin settings (US-04).

Run: python3 tests/ui_registers.py   (add a word to run only tests whose name has it)
"""
import sys

from fixtures import all_files, att, config, doc, image
from uitest import check, run, test

M = "dmh-master.json"
C = "dmh-config.json"


def table(app, tid):
    return [t for t in app.records(M, "tables") if t["id"] == tid][0]


# ---------------- US-01 · tables and columns ----------------

@test("US-01 AC-1 An admin adds a table and a column; it is listed under its layer")
def _(app):
    app.open(all_files(), hash="#dmh:tables")
    app.page.click("[data-layer=DWH]")
    app.page.click("[data-act=add-table]")
    app.dialog_fill({"layer": "DWH", "schema": "dwh", "name": "dwh_commitment"})
    app.dialog_click("Add table")
    app.wait_toast("Table DWH.DWH_COMMITMENT added")
    check("#dmh:tables/T-DWH-DWH.DWH_COMMITMENT" in app.page.url, app.page.url)
    app.page.click("[data-act=add-col]")
    app.dialog_fill({"name": "unfunded_amt", "type": "decimal(18,2)"})
    app.dialog_click("Add column")
    app.wait_toast("Column UNFUNDED_AMT added")
    t = table(app, "T-DWH-DWH.DWH_COMMITMENT")
    check(t["columns"][0]["name"] == "UNFUNDED_AMT" and t["columns"][0]["type"] == "DECIMAL(18,2)", t)
    check(t["columns"][0]["id"].startswith("C-"), "columns get an ID")
    check("DWH.DWH_COMMITMENT" in app.text("[data-test=table-list]"), "listed")
    check("UNFUNDED_AMT" in app.text("[data-test=columns]"), "column shown")


@test("US-01 AC-2 Adding the same table again in the same layer is blocked")
def _(app):
    app.open(all_files(), hash="#dmh:tables")
    app.page.click("[data-act=add-table]")
    app.dialog_fill({"layer": "APP_DB", "schema": "APP_A", "name": "commitment"})
    app.dialog_click("Add table")
    check("Already registered" in app.dialog(), app.dialog())
    check(len(app.records(M, "tables")) == 3, "nothing saved")


@test("US-01 AC-3 Renaming a column keeps its ID, so mappings follow without an edit")
def _(app):
    app.open(all_files(), hash="#dmh:tables/T-APP-APP_A.CAPITAL_CALL")
    app.page.click("[data-col=C-CALLED] [data-act=edit-col]")
    app.dialog_fill({"name": "CALLED_AMOUNT"})
    app.dialog_click("Save")
    app.wait_toast("Column saved")
    col = [c for c in table(app, "T-APP-APP_A.CAPITAL_CALL")["columns"] if c["id"] == "C-CALLED"][0]
    check(col["name"] == "CALLED_AMOUNT", col)
    check(app.records("dmh-mappings.json", "mappings")[0]["app"][1]["column"] == "C-CALLED", "mapping unchanged, still the same ID")
    check("1 mapping" in app.text("[data-col=C-CALLED]"), "still used by MAP-009")


@test("US-01 AC-4 A column used by a mapping (as a join key) cannot be deleted; Mark retired is offered")
def _(app):
    app.open(all_files(), hash="#dmh:tables/T-APP-APP_A.CAPITAL_CALL")
    app.page.click("[data-col=C-CALLCID] [data-act=delete-col]")
    text = app.dialog()
    check("Cannot delete" in text and "MAP-009" in text, text)
    app.dialog_click("Mark retired")
    text = app.dialog()
    check("1 mapping" in text and "Gap" in text, text)
    app.dialog_click("Mark retired")
    app.wait_toast("marked retired")
    col = [c for c in table(app, "T-APP-APP_A.CAPITAL_CALL")["columns"] if c["id"] == "C-CALLCID"][0]
    check(col["retired"] is True, col)
    check("Retired" in app.text("[data-col=C-CALLCID]"), "shown retired")


@test("US-01 AC-5 An unused column can be deleted; a used table cannot")
def _(app):
    app.open(all_files(), hash="#dmh:tables/T-APP-APP_A.CAPITAL_CALL")
    app.page.click("[data-col=C-SPARE] [data-act=delete-col]")
    check("No mapping uses it" in app.dialog(), app.dialog())
    app.dialog_click("Delete")
    app.wait_toast("Column deleted")
    check(all(c["id"] != "C-SPARE" for c in table(app, "T-APP-APP_A.CAPITAL_CALL")["columns"]), "deleted")
    app.page.click("[data-act=delete-table]")
    check("Cannot delete" in app.dialog(), app.dialog())
    app.dialog_click("Cancel")


@test("US-01 Only hub admins change tables; others can read them")
def _(app):
    app.open(all_files(admins=("Someone Else",)), hash="#dmh:tables/T-APP-APP_A.COMMITMENT")
    check(app.page.query_selector("[data-act=add-table]") is None, "no add button")
    check(app.page.query_selector("[data-act=edit-col]") is None, "no edit")
    check("Only hub admins change tables" in app.text("[data-test=table-detail]"), "says why")
    check("AMOUNT" in app.text("[data-test=columns]"), "can read")


# ---------------- US-02 · screens ----------------

def fill_register(app, levels, name, sid, shot=None):
    app.go("#dmh:screens/new")
    app.page.select_option("[data-test=register-form] [name=app]", "APP_A")
    for lvl in levels:
        app.page.fill("[data-test=register-form] [name=level]", lvl)
        app.page.click("[data-act=add-level]")
    app.page.fill("[data-test=register-form] [name=name]", name)
    app.page.fill("[data-test=register-form] [name=id]", sid)
    if shot:
        app.page.set_input_files("[data-test=register-form] [name=file]", files=[shot])
        app.settle()


@test("US-02 AC-1 Register a screen with a 3-level path and a screenshot, then land on its field list")
def _(app):
    app.open(all_files())
    fill_register(app, ["Investors", "Investor profile", "Commitments"], "Commitments tab", "APPA-INV-03", image())
    check("shot.png" in app.text("[data-test=drop]"), "file chosen")
    app.page.click("[data-act=save-register]")
    app.wait_toast("Screen APPA-INV-03 registered")
    check("#dmh:screens/APPA-INV-03" in app.page.url, app.page.url)
    s = [x for x in app.records(M, "screens") if x["id"] == "APPA-INV-03"][0]
    check(s["navPath"] == ["Investors", "Investor profile", "Commitments"] and s["app"] == "APP_A", s)
    check(s["screenshot"]["file"] == "dmh-scr-APPA-INV-03.png" and s["screenshot"]["version"] == 1, s)
    check(app.attachment("dmh-scr-APPA-INV-03.png")["dataUrl"], "screenshot attached to the page")
    check("Investors›Investor profile›Commitments" in app.text("[data-test=crumbs]").replace("\n", "").replace(" › ", "›"), app.text("[data-test=crumbs]"))
    app.page.wait_for_function("() => { const i = document.querySelector('[data-test=shot] img'); return i && i.naturalWidth === 40; }", timeout=5000)
    check(app.page.query_selector("[data-test=add-field]") is not None, "field list ready")


@test("US-02 AC-2 Saving without application path, name or ID marks the empty fields")
def _(app):
    app.open(all_files())
    app.go("#dmh:screens/new")
    app.page.click("[data-act=save-register]")
    app.settle()
    form = app.text("[data-test=register-form]")
    check("Fix 3 fields" in form, form)
    for msg in ("Add each menu level", "Enter the screen name", "Enter the screen ID"):
        check(msg in form, msg)
    check(len(app.records(M, "screens")) == 1, "nothing saved")


@test("US-02 AC-3 A screen ID that exists is refused")
def _(app):
    app.open(all_files())
    fill_register(app, ["Investors"], "Copy", "dwa-com-01")
    app.page.click("[data-act=save-register]")
    app.settle()
    check("already registered" in app.text("[data-test=register-form]"), app.text("[data-test=register-form]"))


@test("US-02 AC-4 A 3 MB screenshot or a PDF is rejected with the limit")
def _(app):
    app.open(all_files())
    fill_register(app, ["Investors"], "Big", "BIG-01", image(pad=3 * 1024 * 1024))
    check("PNG or JPG up to 2 MB" in app.text("[data-test=register-form]"), "big file")
    app.page.click("[data-act=save-register]")
    app.settle()
    check(not [s for s in app.records(M, "screens") if s["id"] == "BIG-01"], "not saved")
    app.page.set_input_files("[data-test=register-form] [name=file]", files=[{"name": "a.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4"}])
    app.settle()
    check("PNG or JPG up to 2 MB" in app.text("[data-test=register-form]"), "pdf")


@test("US-02 AC-5 Renaming a menu level is done once on the screen")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    app.page.click("[data-act=edit-screen]")
    app.dialog_fill({"navPath": "Investors > Commitment overview > Summary"})
    app.dialog_click("Save")
    app.wait_toast("Screen saved")
    s = [x for x in app.records(M, "screens") if x["id"] == "DWA-COM-01"][0]
    check(s["navPath"] == ["Investors", "Commitment overview", "Summary"], s)
    check("Commitment overview" in app.text("[data-test=screen-list]"), "list shows the new path")


# ---------------- US-03 · fields ----------------

@test("US-03 AC-1 Adding a field numbers it and shows it as Not mapped")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    app.page.fill("[data-test=add-field] [name=label]", "Called amount")
    app.page.select_option("[data-test=add-field] [name=kind]", "Column")
    app.page.click("[data-test=add-field] button")
    app.wait_toast("Field 4 added")
    row = app.text("[data-field=DWA-COM-01-F04]")
    check("Called amount" in row and "Not mapped" in row, row)
    check("3 fields · 2 not mapped" in app.text("[data-test=counts]"), app.text("[data-test=counts]"))
    app.page.fill("[data-test=add-field] [name=label]", "investor")
    app.page.click("[data-test=add-field] button")
    app.settle()
    check("already has a field called investor" in app.text("[data-test=add-field]"), "duplicate label")


@test("US-03 AC-2 Mark a field on the screenshot; the marker stays after reload")
def _(app):
    files = all_files()
    files.update({"dmh-scr-DWA-COM-01.png": None})
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    app.page.set_input_files("[data-act-file=replace-shot]", files=[image()])
    app.wait_toast("Screenshot saved")
    app.page.wait_for_function("() => { const i = document.querySelector('[data-test=shot] img'); return i && i.naturalWidth > 0; }", timeout=5000)
    app.page.click("[data-field=DWA-COM-01-F02] [data-act=mark]")
    check("Click the screenshot where field 2" in app.text("[data-test=mark-hint]"), app.text("[data-test=mark-hint]"))
    box = app.page.query_selector("[data-test=shot] img").bounding_box()
    app.page.mouse.click(box["x"] + box["width"] * 0.75, box["y"] + box["height"] * 0.25)
    app.wait_toast("Marker placed for field 2")
    f = [x for x in app.records(M, "screenFields") if x["id"] == "DWA-COM-01-F02"][0]
    check(abs(f["pin"]["x"] - 0.75) < 0.05 and abs(f["pin"]["y"] - 0.25) < 0.05, f["pin"])
    app.reload("#dmh:screens/DWA-COM-01")
    check(app.page.query_selector("[data-pin=DWA-COM-01-F02]") is not None, "marker shown after reload")


@test("US-03 AC-3 A Technical field is listed but not counted")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    check("Technical · not traced" in app.text("[data-field=DWA-COM-01-F03]"), "badge")
    check("2 fields · 1 not mapped" in app.text("[data-test=counts]"), app.text("[data-test=counts]"))
    check("1 mapping" in app.text("[data-field=DWA-COM-01-F02]"), "mapped field")


@test("US-03 AC-4 A field used by a mapping cannot be deleted, and the mapping is named")
def _(app):
    app.open(all_files(), hash="#dmh:screens/DWA-COM-01")
    app.page.click("[data-field=DWA-COM-01-F02] [data-act=delete-field]")
    text = app.dialog()
    check("MAP-009" in text and "Unfunded commitment" in text, text)
    app.dialog_click("OK")
    app.page.click("[data-field=DWA-COM-01-F01] [data-act=delete-field]")
    app.dialog_click("Delete")
    app.wait_toast("Field deleted")
    check(len(app.records(M, "screenFields")) == 2, "unused field deleted")


# ---------------- US-04 · admin settings ----------------

@test("US-04 AC-1 Add a domain with owner and two reviewers")
def _(app):
    app.open(all_files(), hash="#dmh:admin")
    app.page.click("[data-act=add-domain]")
    app.dialog_click("Add domain")
    check("Enter the domain name" in app.dialog(), "required")
    app.dialog_fill({"name": "Valuation", "owner": "M. Lee", "reviewers": "M. Lee\nK. Patel"})
    app.dialog_click("Add domain")
    app.wait_toast("Domain Valuation added")
    d = [x for x in app.records(C, "domains") if x["name"] == "Valuation"][0]
    check(d["reviewers"] == ["M. Lee", "K. Patel"] and d["owner"] == "M. Lee", d)
    check("K. Patel" in app.text("[data-test=domains]"), "listed")


@test("US-04 AC-3 Add a job at 06:00 on weekdays, reading the DWH and loading an extraction table")
def _(app):
    files = all_files()
    m = doc(tables=[
        {"id": "T-DWH-DWH.DWH_COMMITMENT", "rev": 1, "layer": "DWH", "schema": "DWH", "name": "DWH_COMMITMENT", "columns": []},
        {"id": "T-EXT-EXT.COMMITMENT_FACT", "rev": 1, "layer": "EXTRACT", "schema": "EXT", "name": "COMMITMENT_FACT", "columns": []}])
    files.update(att(M, m))
    app.open(files, hash="#dmh:admin")
    app.page.click("[data-act=add-job]")
    app.dialog_fill({"name": "JOB_EXT_COMMIT"})
    app.page.select_option("dialog[open] [name=reads]", ["T-DWH-DWH.DWH_COMMITMENT"])
    app.page.select_option("dialog[open] [name=loads]", ["T-EXT-EXT.COMMITMENT_FACT"])
    app.dialog_click("Add job")
    app.wait_toast("Job JOB_EXT_COMMIT added")
    j = app.records(C, "jobs")[0]
    check(j["schedule"] == {"type": "daily", "times": ["06:00"], "days": [1, 2, 3, 4, 5]}, j["schedule"])
    check(j["loads"] == ["T-EXT-EXT.COMMITMENT_FACT"] and j["reads"] == ["T-DWH-DWH.DWH_COMMITMENT"], j)
    check("06:00 Mon-Fri" in app.text("[data-test=jobs]"), app.text("[data-test=jobs]"))


@test("US-04 AC-4 Changing the sync interval to 10 minutes is saved")
def _(app):
    app.open(all_files(), hash="#dmh:admin")
    app.page.fill("[data-test=settings] [name=syncMinutes]", "0")
    app.page.click("[data-test=settings] button[type=submit]")
    app.settle()
    check("1 to 1440" in app.text("[data-test=settings]"), "checked")
    app.page.fill("[data-test=settings] [name=syncMinutes]", "10")
    app.page.click("[data-test=settings] button[type=submit]")
    app.wait_toast("Settings saved")
    s = app.records(C, "settings")[0]
    check(s["syncMinutes"] == 10 and s["admins"] == ["Shripathi Raman"] and s["currentRelease"] == "R25.1", s)


@test("US-04 AC-5 A user who is not a hub admin sees no gear and cannot open Admin settings")
def _(app):
    app.open(all_files(admins=("Someone Else",)), hash="#dmh:admin")
    check(app.page.query_selector("[data-test=gear]") is None, "no gear")
    check(app.page.query_selector("[data-test=settings]") is None, "admin screen not shown")
    check("Screen registry" in app.text("[data-test=main]"), "falls back to the screen registry")


@test("US-04 With no admin named, the first editor can set up the hub")
def _(app):
    app.open({}, hash="#dmh:admin")
    check("No hub admin is named yet" in app.text("[data-test=bootstrap]"), "note")
    app.page.fill("[data-test=settings] [name=admins]", "Shripathi Raman")
    app.page.click("[data-test=settings] button[type=submit]")
    app.wait_toast("Settings saved")
    check(app.page.query_selector("[data-test=bootstrap]") is None, "note gone")
    check(app.records(C, "settings")[0]["admins"] == ["Shripathi Raman"], "saved")


if __name__ == "__main__":
    sys.exit(run(sys.argv[1] if len(sys.argv) > 1 else None))
