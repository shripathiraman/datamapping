"""
tests/ui_search.py — browser tests of Epic B, search and detail: search across
every layer (US-05) and the mapping page with its end-to-end lineage (US-07).
Uses the sample data of make_dummy.py (MAP-009 "Unfunded commitment" as on the
design canvas: 2 sources, 1 join key, 1 filter, 1 DWH column, 2 extraction
columns, 2 portal screens and 1 Application A screen).

Run: python3 tests/ui_search.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

MP = "dmh-mappings.json"


def sample(extra=()):
    a = make_dummy.attachments()
    if extra:
        doc = json.loads(a[MP]["body"])
        doc["collections"]["mappings"].extend(extra)
        a[MP]["body"] = json.dumps(doc)
    return a


FUND = {"id": "MAP-020", "rev": 1, "field": "Fund NAV", "domain": "D-FUND", "workflow": "draft", "createdBy": "Shripathi Raman",
        "app": [{"table": "T-APP-APP_A.COMMITMENT", "column": "C-AMOUNT", "usedAs": "Value shown"}],
        "dwh": [], "ext": [], "appFields": [], "portalFields": []}


def search(app, text):
    app.page.fill("[data-test=q]", text)
    app.settle(120)


def result_ids(app):
    return [r.get_attribute("data-map") for r in app.page.query_selector_all("[data-test=result]")]


# ---------------- US-05 · search ----------------

@test("US-05 AC-1 A column used only as a join key finds the mapping; search is the home screen")
def _(app):
    app.open(sample())
    check(app.page.query_selector("[data-test=q]") is not None, "search is the first screen")
    search(app, "commitment_id")
    check("MAP-009" in result_ids(app), result_ids(app))
    search(app, "cancelled")
    check(result_ids(app) == ["MAP-009"], "found by its filter condition: %s" % result_ids(app))
    search(app, "dwa-com-01 unfunded")
    check("MAP-009" in result_ids(app), "screen ID plus field label")
    app.page.select_option("[data-test=layer]", "ext")
    app.settle()
    search(app, "commitment_id")
    check("MAP-009" not in result_ids(app), "not in the extraction layer: %s" % result_ids(app))


@test("US-05 AC-2 Domain and status filters narrow the list and the chip counts follow")
def _(app):
    app.open(sample([FUND]), hash="#dmh:search")
    check(len(result_ids(app)) == 7, result_ids(app))
    check(app.text("[data-count=Draft]") == "3", "Draft counts the draft, the returned and the Fund draft: " + app.text("[data-count=Draft]"))
    app.page.select_option("[data-test=domain]", "D-INV")
    app.settle()
    check("MAP-020" not in result_ids(app), "Fund gone")
    check(app.text("[data-count=Draft]") == "2", app.text("[data-count=Draft]"))
    app.page.click("[data-status='Has gaps']")
    app.settle()
    check(result_ids(app) == ["MAP-010"], "only the Investor mapping with a gap: %s" % result_ids(app))
    check(app.text("[data-count='Needs re-check']") == "0", "the chip is there; releases come later")


@test("US-05 AC-3 A row shows field, status, domain, ID, verified release and lineage chips with +n")
def _(app):
    app.open(sample(), hash="#dmh:search")
    row = "[data-test=result][data-map=MAP-009]"
    t = app.text(row)
    for part in ["Unfunded commitment", "Complete", "Investor", "MAP-009", "R25.2"]:
        check(part in t, "%s in %s" % (part, t))
    layers = app.page.eval_on_selector_all(row + " [data-layer-chip]", "c => c.map(x => x.dataset.layerChip)")
    check(layers == ["sourceScreens", "app", "app", "dwh", "ext", "ext", "portalScreens", "portalScreens"], layers)
    check(app.text(row + " [data-test=more]") == "+2", "4 Application DB items: 2 shown, +2")
    check(app.text("[data-map=MAP-011] [data-test=returned-tag]") == "Returned", "returned shows as Draft with a tag")


@test("US-05 AC-4 Expanding a row shows its screens and rules and an 'Open full lineage' link")
def _(app):
    app.open(sample(), hash="#dmh:search")
    app.page.click("[data-map=MAP-009] [data-act=toggle]")
    app.settle()
    t = app.text("[data-map=MAP-009] [data-test=expanded]")
    for part in ["Commitment summary", "Unfunded amount", "Join APP_A.CAPITAL_CALL.COMMITMENT_ID = APP_A.COMMITMENT.COMMITMENT_ID",
                 "Filter APP_A.CAPITAL_CALL.STATUS <> 'CANCELLED'", "AMOUNT - SUM(CALLED_AMT)"]:
        check(part in t, "%s in %s" % (part, t))
    app.page.click("[data-map=MAP-009] [data-test=open-lineage]")
    app.settle()
    check(app.page.url.endswith("#dmh:mapping/MAP-009"), app.page.url)


@test("US-05 AC-5 Nothing found: says so, offers Add one mapping and Import from Excel")
def _(app):
    app.open(sample(), hash="#dmh:search")
    search(app, "xyz")
    check("No mapping matches xyz" in app.text("[data-test=no-results]"), app.text("[data-test=no-results]"))
    check(app.page.get_attribute("[data-test=add-one]", "href") == "#dmh:edit/new", "add one")
    check(app.page.query_selector("[data-test=import]") is not None, "import offered (comes later)")


@test("US-05 AC-6 With 2,000 mappings, results show within 1 second of typing")
def _(app):
    base = json.loads(make_dummy.attachments()[MP]["body"])["collections"]["mappings"][0]
    many = []
    for n in range(2000):
        # no version history: the mock keeps attachments in localStorage (about 5 MB), and search does not read it
        m = dict(base, id="MAP-%04d" % (5000 + n), field="Field number %d" % n, history=[])
        many.append(m)
    app.open(sample(many), hash="#dmh:search")
    check("Showing the first 100" in app.text("[data-test=more-results]"), "draws 100 rows at a time")
    check(len(result_ids(app)) == 100, len(result_ids(app)))
    app.page.click("[data-act=show-more]")
    app.settle()
    check(len(result_ids(app)) == 200, "show more")
    app.page.click("[data-test=q]")
    t0 = time.time()
    app.page.keyboard.type("number 1999")
    app.page.wait_for_function("() => { const c = document.querySelector('[data-test=result-count]'); return c && c.innerText === '1 mapping'; }", timeout=5000)
    took = time.time() - t0
    check(took < 1.0 + 0.3, "took %.2f s (includes typing 11 keys)" % took)


# ---------------- US-07 · mapping page ----------------

@test("US-07 AC-1 Five columns with 2 sources, 1 join key, 1 filter, 1 DWH, 2 extraction, 2 portal screens and the summary")
def _(app):
    app.open(sample(), hash="#dmh:mapping/MAP-009")
    def n(col):
        return len(app.page.query_selector_all("[data-col=%s] [data-item]" % col))
    check([n("sourceScreens"), n("app"), n("dwh"), n("ext"), n("portalScreens")] == [1, 4, 1, 2, 2], "column counts")
    tags = app.page.eval_on_selector_all("[data-col=app] [data-test=tag]", "t => t.map(x => x.innerText.toLowerCase())")
    check(tags == ["calculation input", "calculation input", "join key", "filter"], tags)
    check(app.text("[data-test=summary]") ==
          "1 source screen → 2 sources + 1 join key + 1 filter → 1 DWH column → 2 extraction columns → 2 portal screens", app.text("[data-test=summary]"))
    check(app.page.query_selector("[data-test=derived]") is not None, "Derived field tag (2 sources)")


@test("US-07 AC-2 Selecting an extraction column shows its data type, rule and job")
def _(app):
    app.open(sample(), hash="#dmh:mapping/MAP-009")
    app.page.click("[data-item][data-name='EXT.INVESTOR_SNAP.UNFUNDED']")
    app.settle()
    t = app.text("[data-test=item-detail]")
    for part in ["Extraction", "DECIMAL(15,2)", "ROUND(UNFUNDED_AMT, 2)", "JOB_EXT_INV_SNAP · 07:00 Mon-Fri"]:
        check(part in t, "%s in %s" % (part, t))
    check("Screenshots belong to screens" in app.text("[data-test=detail-panel]"), "database item: no screenshot")


@test("US-07 AC-3 Selecting a portal screen shows its screenshot with this field's marker")
def _(app):
    app.open(sample(), hash="#dmh:mapping/MAP-009")
    app.page.click("[data-col=portalScreens] [data-item='portalScreens:0']")
    app.settle()
    app.page.wait_for_function("() => { const i = document.querySelector('[data-test=detail-panel] img'); return i && i.naturalWidth > 0; }", timeout=5000)
    check(app.page.query_selector("[data-test=detail-panel] [data-test=pin]") is not None, "marker shown")
    check("Unfunded amount" in app.text("[data-test=detail-panel]"), app.text("[data-test=detail-panel]"))


@test("US-07 AC-4 Copy link copies an address that opens the mapping; See impact waits for its increment")
def _(app):
    app.ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    app.open(sample(), hash="#dmh:mapping/MAP-009")
    app.page.click("[data-test=copy-link]")
    app.wait_toast("Link copied")
    url = app.page.evaluate("() => navigator.clipboard.readText()")
    check(url.endswith("#dmh:mapping/MAP-009"), url)
    other = app.second(hash="#dmh:mapping/MAP-009")
    check("Unfunded commitment" in other.text("[data-test=mapping-head]"), "the link opens it directly")
    check(app.page.get_attribute("[data-test=see-impact]", "href") == "#dmh:impact/MAP-009", "See impact opens impact analysis for this mapping")
    check(app.text("[data-test=edit]") == "Change mapping", "approved: Edit starts a change that waits for review")


@test("US-07 AC-5 Ownership shows business owner, approver and last verified release")
def _(app):
    app.open(sample(), hash="#dmh:mapping/MAP-009")
    check(app.text("[data-test=owner]") == "A. Rossi (domain owner)", app.text("[data-test=owner]"))
    check(app.text("[data-test=approver]") == "J. Weber", app.text("[data-test=approver]"))
    check(app.text("[data-test=ownership] [data-test=verified]") == "R25.2", "last verified release of the sample data")


@test("FR-14 A draft's page offers to continue and submit; My work links to the mapping page")
def _(app):
    app.open(sample(), hash="#dmh:mapping/MAP-013")
    check("This is a draft" in app.text("[data-test=status-bar]"), app.text("[data-test=main]"))
    check(not app.page.is_disabled("[data-test=edit]"), "edit enabled for a draft")
    app.go("#dmh:mywork")
    app.page.click("[data-map=MAP-013] a.dmh-strong")
    app.settle()
    check(app.page.url.endswith("#dmh:mapping/MAP-013"), app.page.url)
    app.go("#dmh:mapping/MAP-999")
    check("Mapping MAP-999 not found" in app.text("[data-test=not-found]"), "unknown ID")


if __name__ == "__main__":
    sys.exit(1 if run(sys.argv[1] if len(sys.argv) > 1 else None) else 0)
