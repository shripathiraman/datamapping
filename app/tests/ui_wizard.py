"""
tests/ui_wizard.py — browser tests of Epic B, recording a mapping: the five-step
wizard (US-08 to US-12, FR-19, FR-20) and My work, where drafts are found again.

Run: python3 tests/ui_wizard.py   (add a word to run only tests whose name has it)
"""
import base64
import json
import sys

from fixtures import COMMITMENT, CAPITAL_CALL, EXT_FACT, MAP_009, SCREEN, FIELDS, att, config, doc, png
from uitest import check, run, test

MP = "dmh-mappings.json"
M = "dmh-master.json"

DWH_T = {"id": "T-DWH-DWH.COMMITMENT", "rev": 1, "layer": "DWH", "schema": "DWH", "name": "COMMITMENT", "retired": False,
         "columns": [{"id": "C-DUNF", "name": "UNFUNDED_AMT", "type": "DECIMAL(18,2)"}]}
EXT_SNAP = {"id": "T-EXT-EXT.INVESTOR_SNAP", "rev": 1, "layer": "EXTRACT", "schema": "EXT", "name": "INVESTOR_SNAP", "retired": False,
            "columns": [{"id": "C-SUNF", "name": "UNFUNDED", "type": "DECIMAL(15,2)"}]}
APP_SCREEN = {"id": "APPA-INV-03", "rev": 1, "app": "APP_A", "name": "Investor detail", "navPath": ["Investors", "Detail"], "url": ""}
APP_FIELD = {"id": "APPA-INV-03-F01", "rev": 1, "screen": "APPA-INV-03", "label": "Unfunded", "kind": "Read-only", "position": 1}
PORTAL_2 = {"id": "DWA-INV-02", "rev": 1, "app": "DWA_PORTAL", "name": "Investor snapshot", "navPath": ["Investors", "Snapshot"], "url": ""}
PORTAL_2_F = {"id": "DWA-INV-02-F01", "rev": 1, "screen": "DWA-INV-02", "label": "Unfunded", "kind": "Column", "position": 1}
JOBS = [{"id": "J-SNAP", "rev": 1, "name": "JOB_EXT_INV_SNAP", "schedule": {"type": "daily", "times": ["07:00"], "days": [1, 2, 3, 4, 5]},
         "reads": [], "loads": [EXT_SNAP["id"]]},
        {"id": "J-COMMIT", "rev": 1, "name": "JOB_EXT_COMMIT", "schedule": {"type": "daily", "times": ["06:00"], "days": [1, 2, 3, 4, 5]},
         "reads": [], "loads": [EXT_FACT["id"]]}]


def files(extra_maps=(), shot=False):
    """Hub data for the wizard: MAP-009 plus the tables, screens and jobs a mapping is picked from."""
    screen = dict(SCREEN)
    a = {}
    if shot:
        screen["screenshot"] = {"file": "dmh-scr-DWA-COM-01.png", "version": 1}
        a["dmh-scr-DWA-COM-01.png"] = {"id": "att-shot", "title": "dmh-scr-DWA-COM-01.png", "version": 1, "when": "2026-12-08T10:00:00.000Z",
                                       "by": "Shripathi Raman", "mediaType": "image/png", "dataUrl": True,
                                       "body": "data:image/png;base64," + base64.b64encode(png(400, 300)).decode()}
    cfg = config()
    cfg["collections"]["jobs"] = JOBS
    a.update(att("dmh-config.json", cfg))
    a.update(att(M, doc(tables=[COMMITMENT, CAPITAL_CALL, DWH_T, EXT_FACT, EXT_SNAP], screens=[screen, APP_SCREEN, PORTAL_2],
                        screenFields=FIELDS + [APP_FIELD, PORTAL_2_F])))
    approved = dict(MAP_009, workflow="approved", createdBy="A. Rossi", submittedBy="A. Rossi")
    a.update(att(MP, doc(mappings=[approved] + list(extra_maps))))
    return a


def sel(app, name, value):
    app.page.select_option("[data-test=wizard] [name='%s']" % name, value)
    app.settle(80)


def fill(app, name, value):
    app.page.fill("[data-test=wizard] [name='%s']" % name, value)


def click(app, test_id):
    app.page.click("[data-test=%s]" % test_id)
    app.settle(120)


def step(app):
    return int(app.page.get_attribute("[data-test=wizard]", "data-step"))


def step1(app, name="Net unfunded"):
    fill(app, "field", name)
    sel(app, "domain", "D-INV")
    click(app, "next")


def step2_simple(app):
    sel(app, "app.0.table", COMMITMENT["id"])
    sel(app, "app.0.column", "C-AMOUNT")
    sel(app, "dwh.0.table", DWH_T["id"])
    sel(app, "dwh.0.column", "C-DUNF")
    click(app, "next")


def step3_simple(app):
    sel(app, "ext.0.table", EXT_FACT["id"])
    sel(app, "ext.0.column", "C-EUNF")
    sel(app, "ext.0.job", "J-COMMIT")
    click(app, "next")


def step4_simple(app):
    click(app, "add-screen")
    sel(app, "screens.0.app", "DWA_PORTAL")
    sel(app, "screens.0.screen", "DWA-COM-01")
    sel(app, "screens.0.field", "DWA-COM-01-F02")
    click(app, "next")


def mapping(app, mid):
    return [m for m in app.records(MP, "mappings") if m["id"] == mid][0]


# ---------------- US-08 · step 1 ----------------

@test("US-08 AC-1 Next with an empty name: 'Fix n fields before you continue' and the name is marked")
def _(app):
    app.open(files(), hash="#dmh:mywork")
    app.page.click("[data-test=new-mapping]")
    app.settle()
    check(step(app) == 1, "step 1")
    click(app, "next")
    check("Fix 2 fields before you continue." in app.text("[data-test=form-summary]"), app.text("[data-test=form-summary]"))
    check("dmh-invalid" in app.page.get_attribute("[data-test=wizard] [name=field]", "class"), "name marked")
    check(step(app) == 1, "still step 1")


@test("US-08 AC-2 Typing an existing name shows it already exists, with a link to MAP-009")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    app.page.type("[data-test=wizard] [name=field]", "unfunded commitment")
    check("A mapping called Unfunded commitment already exists" in app.text("[data-test=dup]"), app.text("[data-test=dup]"))
    check(app.page.get_attribute("[data-test=dup-link]", "href") == "#dmh:mapping/MAP-009", "link")
    sel(app, "domain", "D-INV")
    click(app, "next")
    check(step(app) == 1, "blocked")
    app.page.click("[data-test=dup-link]")
    app.dialog_click("Discard changes")
    check(app.page.query_selector("[data-test=mapping-head]") and "MAP-009" in app.text("[data-test=mapping-head]"), "opens MAP-009's page")
    check(app.text("[data-test=status]") == "Gap", "approved, no DWH layer: Gap (FR-34)")


@test("US-08 AC-3 Requested only: steps 2 and 3 optional, saved with status Requested")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    fill(app, "field", "Recallable distributions")
    sel(app, "domain", "D-INV")
    app.page.check("[data-test=wizard] [name=requestedOnly]")
    app.settle()
    check("(optional)" in app.text("[data-test=steps]"), "steps marked optional")
    click(app, "next")
    click(app, "next")
    click(app, "next")
    click(app, "next")
    check(step(app) == 5, "reached step 5 without sources")
    click(app, "save-request")
    app.wait_toast("MAP-010 saved as Requested")
    m = mapping(app, "MAP-010")
    check(m["workflow"] == "requested" and m["requestedOnly"] and m["app"] == [], m)
    check("#dmh:mywork" in app.page.url, app.page.url)
    check("Requested" in app.text("[data-map=MAP-010]"), app.text("[data-test=mywork-list]"))


@test("US-08 AC-4 CR and target release are saved on the mapping")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    fill(app, "field", "Net unfunded")
    sel(app, "domain", "D-INV")
    fill(app, "cr", "CR-2481")
    click(app, "next")
    check(step(app) == 1 and "target release" in app.text("[data-err=targetRelease]"), "release needed with a CR")
    fill(app, "targetRelease", "R25.2")
    click(app, "save-draft")
    app.wait_toast("Draft saved at")
    m = mapping(app, "MAP-010")
    check(m["cr"] == "CR-2481" and m["targetRelease"] == "R25.2", m)


# ---------------- US-09 · step 2 ----------------

@test("US-09 AC-1 The column list follows the chosen table and shows data types")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    check(step(app) == 2, "step 2")
    check(app.page.is_disabled("[name='app.0.column']"), "no table, no columns")
    sel(app, "app.0.table", CAPITAL_CALL["id"])
    opts = app.page.eval_on_selector_all("[name='app.0.column'] option", "o => o.map(x => x.textContent)")
    check(opts[1:] == ["CALLED_AMT · DECIMAL(18,2)", "COMMITMENT_ID · NUMBER(12)", "STATUS · VARCHAR(20)", "SPARE_TXT · VARCHAR(100)"], opts)
    tables = app.page.eval_on_selector_all("[name='app.0.table'] option", "o => o.map(x => x.textContent)")
    check("DWH.COMMITMENT" not in tables and "APP_A.COMMITMENT" in tables, "only Application DB tables: %s" % tables)


@test("US-09 AC-2/3 Three sources with Used as; Next blocked until the calculation is entered")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    click(app, "add-source")
    click(app, "add-source")
    check(len(app.page.query_selector_all("[data-test=source-row]")) == 3, "three rows")
    for i, (t, c, u) in enumerate([(COMMITMENT["id"], "C-AMOUNT", "Calc input"), (CAPITAL_CALL["id"], "C-CALLED", "Calc input"),
                                   (CAPITAL_CALL["id"], "C-SPARE", "Value shown")]):
        sel(app, "app.%d.table" % i, t)
        sel(app, "app.%d.column" % i, c)
        sel(app, "app.%d.usedAs" % i, u)
    sel(app, "dwh.0.table", DWH_T["id"])
    sel(app, "dwh.0.column", "C-DUNF")
    sel(app, "dwh.0.transform", "Derived / calculated")
    click(app, "next")
    check(step(app) == 2, "blocked")
    check("Calculation required when there is more than one source" in app.text("[data-err='dwh.0.rule']"), app.text("[data-test=wizard]"))
    fill(app, "dwh.0.rule", "AMOUNT - SUM(CALLED_AMT)")
    click(app, "next")
    check(step(app) == 3, "on to step 3")
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    m = mapping(app, "MAP-010")
    check([r["usedAs"] for r in m["app"]] == ["Calc input", "Calc input", "Value shown"], m["app"])
    check(m["dwh"][0]["rule"] == "AMOUNT - SUM(CALLED_AMT)" and m["dwh"][0]["transform"] == "Derived / calculated", m["dwh"])


@test("US-09 AC-4/5 Join key and filter are saved with their Used as")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    sel(app, "app.0.table", COMMITMENT["id"])
    sel(app, "app.0.column", "C-AMOUNT")
    click(app, "add-join")
    sel(app, "app.1.table", CAPITAL_CALL["id"])
    sel(app, "app.1.column", "C-CALLCID")
    sel(app, "app.1.joinsTo.table", COMMITMENT["id"])
    sel(app, "app.1.joinsTo.column", "C-COMMITID")
    click(app, "add-filter")
    sel(app, "app.2.table", CAPITAL_CALL["id"])
    sel(app, "app.2.column", "C-STATUS")
    click(app, "next")
    check("Enter the condition" in app.text("[data-err='app.2.condition']"), "condition needed")
    fill(app, "app.2.condition", "<> 'CANCELLED'")
    sel(app, "dwh.0.table", DWH_T["id"])
    sel(app, "dwh.0.column", "C-DUNF")
    click(app, "next")
    check(step(app) == 3, "step 3")
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    m = mapping(app, "MAP-010")
    check(m["app"][1] == {"table": CAPITAL_CALL["id"], "column": "C-CALLCID", "usedAs": "Join key",
                          "joinsTo": {"table": COMMITMENT["id"], "column": "C-COMMITID"}}, m["app"][1])
    check(m["app"][2]["usedAs"] == "Filter" and m["app"][2]["condition"] == "<> 'CANCELLED'", m["app"][2])
    # The Tables register now counts it on the join-to column (impact analysis uses the same lookup).
    app.go("#dmh:tables/" + COMMITMENT["id"])
    check("2 mappings" in app.text("[data-col=C-COMMITID]"), app.text("[data-col=C-COMMITID]"))


@test("US-09 AC-6 'Column missing from the list?' opens the Tables register in a new tab; entries are kept")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    sel(app, "app.0.table", CAPITAL_CALL["id"])
    link = app.page.query_selector("[data-test=missing-column]")
    check(link.get_attribute("target") == "_blank", "new tab")
    check(link.get_attribute("href").endswith("#dmh:tables/" + CAPITAL_CALL["id"].replace(".", ".")), link.get_attribute("href"))
    # Someone (an admin, in the other tab) adds the column.
    other = app.second(hash="#dmh:tables/" + CAPITAL_CALL["id"])
    other.page.click("[data-act=add-col]")
    other.dialog_fill({"name": "RECALLABLE_AMT", "type": "DECIMAL(18,2)"})
    other.dialog_click("Add column")
    other.wait_toast("Column RECALLABLE_AMT added")
    app.page.bring_to_front()
    click(app, "refresh-lists")
    app.wait_toast("Lists refreshed")
    check(step(app) == 2, "still on step 2")
    opts = app.page.eval_on_selector_all("[name='app.0.column'] option", "o => o.map(x => x.textContent)")
    check("RECALLABLE_AMT · DECIMAL(18,2)" in opts, opts)
    check(app.page.input_value("[name='app.0.table']") == CAPITAL_CALL["id"], "entries kept")
    click(app, "back")
    check(app.page.input_value("[data-test=wizard] [name=field]") == "Net unfunded", "step 1 kept")


# ---------------- US-10 · step 3 ----------------

@test("US-10 AC-1/2 Two extraction targets, each with rule and job; jobs that load the table come first")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    check(step(app) == 3, "step 3")
    sel(app, "ext.0.table", EXT_FACT["id"])
    groups = app.page.eval_on_selector_all("[name='ext.0.job'] optgroup", "g => g.map(x => x.label + ':' + x.querySelector('option').textContent)")
    check(groups[0].startswith("Loads this table:JOB_EXT_COMMIT"), groups)
    sel(app, "ext.0.column", "C-EUNF")
    sel(app, "ext.0.job", "J-COMMIT")
    click(app, "add-ext")
    sel(app, "ext.1.table", EXT_SNAP["id"])
    sel(app, "ext.1.column", "C-SUNF")
    fill(app, "ext.1.rule", "ROUND(UNFUNDED_AMT, 2)")
    sel(app, "ext.1.job", "J-SNAP")
    click(app, "next")
    check(step(app) == 4, "step 4")
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    m = mapping(app, "MAP-010")
    check([(e["table"], e["column"], e["rule"], e["job"]) for e in m["ext"]] ==
          [(EXT_FACT["id"], "C-EUNF", "Direct copy", "J-COMMIT"), (EXT_SNAP["id"], "C-SUNF", "ROUND(UNFUNDED_AMT, 2)", "J-SNAP")], m["ext"])


@test("US-10 AC-3 'Not extracted yet' lets me go on and is shown as a gap")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    click(app, "next")
    check(step(app) == 3, "blocked without a target")
    app.page.check("[data-test=wizard] [name=notExtracted]")
    app.settle()
    click(app, "next")
    check(step(app) == 4, "goes on")
    step4_simple(app)
    check("Not extracted yet: once approved it shows as Gap" in app.text("[data-test=checks]"), app.text("[data-test=checks]"))
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    m = mapping(app, "MAP-010")
    check(m["notExtracted"] is True and m["ext"] == [], m)


# ---------------- US-11 · step 4 ----------------

@test("US-11 AC-1/4 Two portal screens and one App A screen, each with its field")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    step3_simple(app)
    check(step(app) == 4, "step 4")
    for i, (a, s, f) in enumerate([("DWA_PORTAL", "DWA-COM-01", "DWA-COM-01-F02"), ("DWA_PORTAL", "DWA-INV-02", "DWA-INV-02-F01"),
                                   ("APP_A", "APPA-INV-03", "APPA-INV-03-F01")]):
        click(app, "add-screen")
        sel(app, "screens.%d.app" % i, a)
        sel(app, "screens.%d.screen" % i, s)
        if i == 0:
            opts = app.page.eval_on_selector_all("[name='screens.0.field'] option", "o => o.map(x => x.textContent)")
            check(opts[1:] == ["1 · Investor", "2 · Unfunded amount", "3 · Row id (technical)"], opts)
        sel(app, "screens.%d.field" % i, f)
    click(app, "next")
    check(step(app) == 5, "step 5")
    check("Screens (3)" in app.text("[data-test=summary]"), app.text("[data-test=summary]"))
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    m = mapping(app, "MAP-010")
    check(m["portalFields"] == ["DWA-COM-01-F02", "DWA-INV-02-F01"] and m["appFields"] == ["APPA-INV-03-F01"], m)


@test("US-11 AC-2 A field missing from the screen is added from the wizard and selected")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    step3_simple(app)
    click(app, "add-screen")
    sel(app, "screens.0.screen", "DWA-COM-01")
    app.page.fill("[data-test=new-field]", "Unfunded % of commitment")
    click(app, "add-field-btn")
    app.wait_toast('Field "Unfunded % of commitment" added to DWA-COM-01')
    f = [x for x in app.records(M, "screenFields") if x["label"] == "Unfunded % of commitment"][0]
    check(f["id"] == "DWA-COM-01-F04" and f["position"] == 4, f)
    check(app.page.input_value("[name='screens.0.field']") == "DWA-COM-01-F04", "selected")
    click(app, "back")
    check(app.page.input_value("[name='ext.0.table']") == EXT_FACT["id"], "wizard entries kept after the save")


@test("US-11 AC-3 Placing a marker saves it on the field and it shows on the screen's page")
def _(app):
    app.open(files(shot=True), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    step3_simple(app)
    click(app, "add-screen")
    sel(app, "screens.0.screen", "DWA-COM-01")
    sel(app, "screens.0.field", "DWA-COM-01-F02")
    click(app, "mark")
    app.page.wait_for_function("() => { const i = document.querySelector('[data-test=marker-panel] img'); return i && i.naturalWidth > 0; }", timeout=5000)
    box = app.page.query_selector("[data-test=marker-panel] img").bounding_box()
    app.page.mouse.click(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.6)
    app.wait_toast('Marker placed for "Unfunded amount"')
    f = [x for x in app.records(M, "screenFields") if x["id"] == "DWA-COM-01-F02"][0]
    check(abs(f["pin"]["x"] - 0.3) < 0.05 and abs(f["pin"]["y"] - 0.6) < 0.05, f.get("pin"))
    check(app.page.query_selector("[data-test=marker-panel] [data-pin=DWA-COM-01-F02]") is not None, "pin shown in the wizard")
    check(app.page.input_value("[name='screens.0.field']") == "DWA-COM-01-F02", "wizard kept the row")
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    app.go("#dmh:screens/DWA-COM-01")
    check(app.page.query_selector("[data-test=shot] [data-pin=DWA-COM-01-F02]") is not None, "marker on the screen page")


# ---------------- US-12 · step 5 ----------------

@test("US-12 AC-1 Summary per layer and the four checks")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    sel(app, "ext.0.table", EXT_SNAP["id"])
    sel(app, "ext.0.column", "C-SUNF")
    sel(app, "ext.0.job", "J-SNAP")
    click(app, "next")
    click(app, "next")
    check(step(app) == 5, "step 5")
    s = app.text("[data-test=summary]")
    for part in ["Net unfunded", "Application DB (1)", "APP_A.COMMITMENT.AMOUNT", "DWH DB (1)", "Extraction (1)", "EXT.INVESTOR_SNAP.UNFUNDED", "Screens (0)"]:
        check(part in s, "%s in %s" % (part, s))
    levels = dict(app.page.eval_on_selector_all("[data-check]", "l => l.map(x => [x.dataset.check, x.dataset.level])"))
    check(levels["duplicate"] == "ok" and levels["types"] == "warn" and levels["usedAs"] == "ok", levels)
    c = app.text("[data-test=checks]")
    check("DECIMAL(18,2) → DECIMAL(15,2)" in c and "Nothing recorded for: Screens" in c, c)


@test("US-12 AC-2 Submit with warnings: In review, with the chosen reviewer, listed as waiting")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    step3_simple(app)
    step4_simple(app)
    check(app.page.input_value("[data-test=reviewer]") == "A. Rossi", "domain owner by default")
    sel(app, "reviewer", "J. Weber")
    click(app, "submit")
    app.wait_toast("MAP-010 submitted for review to J. Weber")
    m = mapping(app, "MAP-010")
    check(m["workflow"] == "review" and m["reviewers"] == ["J. Weber"] and m["submittedBy"] == "Shripathi Raman", m)
    check("#dmh:mywork" in app.page.url, app.page.url)
    app.go("#dmh:mywork/waiting")
    check("With J. Weber since" in app.text("[data-map=MAP-010]"), app.text("[data-test=mywork-list]"))
    # Not editable while in review.
    app.go("#dmh:edit/MAP-010")
    check("waiting for review by J. Weber" in app.text("[data-test=read-only-mapping]"), app.text("[data-test=main]"))


@test("US-12 AC-2 The data governance team can be chosen as reviewer")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    step2_simple(app)
    step3_simple(app)
    step4_simple(app)
    sel(app, "reviewer", "__gov__")
    click(app, "submit")
    app.wait_toast("submitted for review to Data Governance")
    check(mapping(app, "MAP-010")["reviewers"] == ["Data Governance"], "governance")


@test("US-12 AC-3 Save draft at any step shows 'Draft saved at hh:mm'; the draft is in My work and opens again")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    step1(app)
    sel(app, "app.0.table", COMMITMENT["id"])
    click(app, "save-draft")
    app.wait_toast("Draft saved at")
    import re
    check(re.match(r"^Draft saved at \d\d:\d\d$", app.text("[data-test=saved-at]")), app.text("[data-test=saved-at]"))
    check(app.page.url.endswith("#dmh:edit/MAP-010"), app.page.url)
    check(mapping(app, "MAP-010")["workflow"] == "draft", "draft")
    check(app.text("[data-test=nav-count]") == "1", "top-bar count")
    app.reload("#dmh:mywork")
    check("Net unfunded" in app.text("[data-map=MAP-010]") and "Draft" in app.text("[data-map=MAP-010]"), app.text("[data-test=mywork-list]"))
    app.page.click("[data-map=MAP-010] [data-test=continue]")
    app.settle()
    check(app.page.input_value("[data-test=wizard] [name=field]") == "Net unfunded", "reopened")
    app.page.click("[data-goto='2']")
    app.settle()
    check(app.page.input_value("[name='app.0.table']") == COMMITMENT["id"], "step 2 kept")
    # A second save updates the same record.
    sel(app, "app.0.column", "C-AMOUNT")
    click(app, "save-draft")
    app.wait_toast("Draft saved")
    check(len(app.records(MP, "mappings")) == 2, "no second record")


@test("US-12 AC-4 Leaving with unsaved changes asks in the page: Keep editing, Save draft & leave, Discard")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    fill(app, "field", "Net unfunded")
    sel(app, "domain", "D-INV")
    app.page.click("[data-nav=screens]")
    check("Leave without saving?" in app.dialog(), app.dialog())
    check([b.inner_text() for b in app.page.query_selector_all("dialog[open] .dmh-dialog-actions button")] ==
          ["Save draft & leave", "Discard changes", "Keep editing"], "buttons")
    check("#dmh:edit/new" in app.page.url, "still on the wizard")
    app.dialog_click("Keep editing")
    check(app.page.input_value("[data-test=wizard] [name=field]") == "Net unfunded", "entries kept")
    click(app, "cancel")
    app.dialog()
    app.dialog_click("Save draft & leave")
    app.wait_toast("Draft saved")
    check("#dmh:mywork" in app.page.url, app.page.url)
    check(mapping(app, "MAP-010")["field"] == "Net unfunded", "saved")
    # Discard: nothing saved.
    app.go("#dmh:edit/new")
    fill(app, "field", "Thrown away")
    app.page.click("[data-nav=tables]")
    app.dialog()
    app.dialog_click("Discard changes")
    check("#dmh:tables" in app.page.url, app.page.url)
    check(len(app.records(MP, "mappings")) == 2, "nothing more saved")
    # No changes: no question.
    app.go("#dmh:edit/new")
    app.page.click("[data-nav=screens]")
    app.settle()
    check(app.page.query_selector("dialog[data-test=confirm][open]") is None and "#dmh:screens" in app.page.url, "left at once")


@test("US-12 AC-5 Resubmitting a returned mapping shows the reviewer's comment at step 5")
def _(app):
    ret = {"id": "MAP-011", "rev": 3, "field": "Called to date", "domain": "D-INV", "workflow": "returned",
           "createdBy": "Shripathi Raman", "submittedBy": "Shripathi Raman", "reviewers": ["A. Rossi"],
           "reviewComment": {"by": "A. Rossi", "at": "2026-12-08T09:00:00.000Z", "text": "Add the STATUS filter."},
           "app": [{"table": CAPITAL_CALL["id"], "column": "C-CALLED", "usedAs": "Value shown"}],
           "dwh": [{"table": DWH_T["id"], "column": "C-DUNF", "transform": "Direct copy", "rule": ""}],
           "ext": [{"table": EXT_FACT["id"], "column": "C-EUNF", "rule": "Direct copy", "job": "J-COMMIT"}],
           "appFields": [], "portalFields": ["DWA-COM-01-F02"]}
    app.open(files([ret]), hash="#dmh:mywork/returned")
    check("Add the STATUS filter." in app.text("[data-map=MAP-011]"), "comment in My work")
    app.page.click("[data-map=MAP-011] [data-test=fix]")
    app.settle()
    check(step(app) == 5, "opens at step 5")
    check("Returned by A. Rossi" in app.text("[data-test=review-comment]") and "Add the STATUS filter." in app.text("[data-test=review-comment]"), "comment")
    app.page.click("[data-goto='2']")
    app.settle()
    click(app, "add-filter")
    sel(app, "app.1.table", CAPITAL_CALL["id"])
    sel(app, "app.1.column", "C-STATUS")
    fill(app, "app.1.condition", "<> 'CANCELLED'")
    app.page.click("[data-goto='5']")
    app.settle()
    click(app, "submit")
    app.wait_toast("MAP-011 submitted for review to A. Rossi")
    m = mapping(app, "MAP-011")
    check(m["workflow"] == "review" and m["rev"] == 4 and m["app"][1]["usedAs"] == "Filter", m)


@test("FR-38 Two people creating a mapping at the same time get different numbers, no conflict dialog")
def _(app):
    app.open(files(), hash="#dmh:edit/new")
    other = app.second(user="Priya Nair", hash="#dmh:edit/new")
    fill(other, "field", "Other field")
    sel(other, "domain", "D-INV")
    click(other, "save-draft")
    other.wait_toast("MAP-010")
    app.page.bring_to_front()
    fill(app, "field", "Net unfunded")
    sel(app, "domain", "D-INV")
    click(app, "save-draft")
    app.wait_toast("MAP-011")
    check(app.page.query_selector("dialog[data-test=confirm][open]") is None, "no dialog")
    names = sorted((m["id"], m["field"]) for m in app.records(MP, "mappings"))
    check(names == [("MAP-009", "Unfunded commitment"), ("MAP-010", "Other field"), ("MAP-011", "Net unfunded")], names)


@test("FR-39 Read-only users cannot start or save a mapping")
def _(app):
    app.open(files(), operations="view", hash="#dmh:edit/new")
    check(app.page.is_disabled("[data-test=new-mapping]"), "New mapping disabled")
    check(app.page.is_disabled("[data-test=save-draft]"), "Save draft disabled")


@test("My work: Withdraw puts a waiting mapping back to Drafts; Delete removes my draft")
def _(app):
    wait = dict(MAP_009, id="MAP-012", field="Waiting one", workflow="review", submittedBy="Shripathi Raman", createdBy="Shripathi Raman",
                submittedAt="2026-12-08T09:00:00.000Z", reviewers=["A. Rossi"])
    draft = dict(MAP_009, id="MAP-013", field="My draft", workflow="draft", createdBy="Shripathi Raman")
    app.open(files([wait, draft]), hash="#dmh:mywork/waiting")
    app.page.click("[data-map=MAP-012] [data-act=withdraw]")
    app.wait_toast("MAP-012 withdrawn")
    check(mapping(app, "MAP-012")["workflow"] == "draft", "draft again")
    app.go("#dmh:mywork/drafts")
    check(len(app.page.query_selector_all("[data-test=work-item]")) == 2, app.text("[data-test=mywork-list]"))
    app.page.click("[data-map=MAP-013] [data-act=delete]")
    app.dialog_click("Delete")
    app.wait_toast("Draft MAP-013 deleted")
    check(not [m for m in app.records(MP, "mappings") if m["id"] == "MAP-013"], "deleted")


if __name__ == "__main__":
    sys.exit(1 if run(sys.argv[1] if len(sys.argv) > 1 else None) else 0)
