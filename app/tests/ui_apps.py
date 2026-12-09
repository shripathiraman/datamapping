"""
tests/ui_apps.py — browser tests of configurable applications: hub admins name
the applications whose screens are registered, each a source application or a
reporting portal; the Screen registry and the wizard follow.

Run: python3 tests/ui_apps.py   (add a word to run only tests whose name has it)
"""
import sys

from fixtures import all_files, att, config, doc, master, mappings
from uitest import check, run, test

C = "dmh-config.json"
M = "dmh-master.json"


def apps(app):
    return sorted((a["id"], a["name"], a["role"]) for a in app.records(C, "apps"))


def tabs(app):
    return [t.inner_text().rsplit(" ", 1)[0].strip() for t in app.page.query_selector_all(".dmh-tabs [data-app]")]


@test("Apps: an admin renames Application A and adds a portal; the Screen registry tabs follow")
def _(app):
    app.open(all_files(), hash="#dmh:screens")
    check(tabs(app) == ["Application A", "Data Web Analytics portal"], tabs(app))
    app.page.click("[data-test=configure-apps]")
    app.settle()
    check("#dmh:admin/apps" in app.page.url, app.page.url)
    app.page.click("[data-test=apps] tr[data-id=APP_A] [data-act=edit-app]")
    app.dialog_fill({"name": "Investor Hub"})
    app.dialog_click("Save")
    app.wait_toast("Application saved")
    check(apps(app) == [("APP_A", "Investor Hub", "source"), ("DWA_PORTAL", "Data Web Analytics portal", "portal")],
          "both defaults stored on the first change: %s" % apps(app))
    app.page.click("[data-act=add-app]")
    app.dialog_fill({"name": "Murex front office"})
    app.page.check("dialog[open] [name=role][value=portal]")
    app.dialog_click("Add application")
    app.wait_toast("Application Murex front office added")
    check(("MUREX_FRONT_OFFICE", "Murex front office", "portal") in apps(app), apps(app))
    app.go("#dmh:screens")
    check(tabs(app) == ["Investor Hub", "Data Web Analytics portal", "Murex front office"], tabs(app))
    # A screen registered under the new application.
    app.page.click("[data-app=MUREX_FRONT_OFFICE]")
    app.settle()
    app.go("#dmh:screens/new")
    check(app.page.input_value("[data-test=register-form] [name=app]") == "MUREX_FRONT_OFFICE", "the open tab is the default")
    app.page.fill("[data-test=register-form] [name=level]", "Trades")
    app.page.click("[data-act=add-level]")
    app.page.fill("[data-test=register-form] [name=name]", "Trade blotter")
    app.page.fill("[data-test=register-form] [name=id]", "MX-TRD-01")
    app.page.click("[data-act=save-register]")
    app.wait_toast("Screen MX-TRD-01 registered")
    s = [x for x in app.records(M, "screens") if x["id"] == "MX-TRD-01"][0]
    check(s["app"] == "MUREX_FRONT_OFFICE", s)
    check("murex front office" in app.text("[data-test=screen-detail] .dmh-eyebrow").lower(), "eyebrow shows the name")


@test("Apps: an application with screens cannot be deleted and keeps its role; an empty one can be deleted")
def _(app):
    app.open(all_files(), hash="#dmh:admin")
    app.page.click("[data-test=apps] tr[data-id=DWA_PORTAL] [data-act=delete-app]")
    check("It has 1 screen" in app.dialog(), app.dialog())
    app.dialog_click("OK")
    app.page.click("[data-test=apps] tr[data-id=DWA_PORTAL] [data-act=edit-app]")
    app.dialog()
    check(app.page.is_disabled("dialog[open] [name=role][value=source]"), "role locked")
    app.dialog_click("Cancel")
    app.page.click("[data-test=apps] tr[data-id=APP_A] [data-act=delete-app]")
    app.dialog_click("Delete")
    app.wait_toast("Application Application A deleted")
    check(apps(app) == [("DWA_PORTAL", "Data Web Analytics portal", "portal")], apps(app))
    app.page.click("[data-test=apps] tr[data-id=DWA_PORTAL] [data-act=delete-app]")
    check("It has 1 screen" in app.dialog(), "still refused")


@test("Apps: the wizard lists the configured applications and files fields by role")
def _(app):
    cfg = config()
    cfg["collections"]["apps"] = [{"id": "CRM", "rev": 1, "name": "CRM", "role": "source"},
                                  {"id": "DWA_PORTAL", "rev": 1, "name": "Data Web Analytics portal", "role": "portal"}]
    mst = master()
    mst["collections"]["screens"].append({"id": "CRM-01", "rev": 1, "app": "CRM", "name": "Client", "navPath": ["Clients"], "url": ""})
    mst["collections"]["screenFields"].append({"id": "CRM-01-F01", "rev": 1, "screen": "CRM-01", "label": "Unfunded", "kind": "Read-only", "position": 1})
    files = {}
    files.update(att(C, cfg))
    files.update(att(M, mst))
    files.update(att("dmh-mappings.json", mappings()))
    app.open(files, hash="#dmh:edit/new")
    app.page.fill("[data-test=wizard] [name=field]", "Client unfunded")
    app.page.select_option("[data-test=wizard] [name=domain]", "D-INV")
    app.page.check("[data-test=wizard] [name=requestedOnly]")
    app.settle()
    for _ in range(3):
        app.page.click("[data-test=next]")
        app.settle(120)
    app.page.click("[data-test=add-screen]")
    app.settle()
    opts = app.page.eval_on_selector_all("[name='screens.0.app'] option", "o => o.map(x => x.textContent)")
    check(opts == ["CRM", "Data Web Analytics portal"], opts)
    check(app.page.input_value("[name='screens.0.app']") == "DWA_PORTAL", "new rows start on a portal")
    app.page.select_option("[name='screens.0.app']", "CRM")
    app.settle(80)
    app.page.select_option("[name='screens.0.screen']", "CRM-01")
    app.settle(80)
    app.page.select_option("[name='screens.0.field']", "CRM-01-F01")
    app.settle(80)
    app.page.click("[data-test=save-draft]")
    app.wait_toast("Draft saved")
    m = [x for x in app.records("dmh-mappings.json", "mappings") if x["id"] == "MAP-010"][0]
    check(m["appFields"] == ["CRM-01-F01"] and m["portalFields"] == [], m)


@test("Apps: someone who is not an admin sees no Configure link")
def _(app):
    app.open(all_files(), user="Priya Nair", hash="#dmh:screens")
    check(app.page.query_selector("[data-test=configure-apps]") is None, "no link")


if __name__ == "__main__":
    sys.exit(1 if run(sys.argv[1] if len(sys.argv) > 1 else None) else 0)
