"""
tests/ui_versions.py — browser tests of US-27, history and compare versions
(FR-17, FR-40). Uses the sample data of make_dummy.py: MAP-009 has versions
1 to 4 (v3 is "marked verified for R25.1"); v2 against v4 differs in
description, extraction (and its jobs) and portal screens.

Run: python3 tests/ui_versions.py   (add a word to run only tests whose name has it)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"


def choose(app, name, value):
    app.page.select_option("[data-test=%s]" % name, value)
    app.settle()


def rows(app):
    return [r.inner_text().split("\t")[0].split("\n")[0].strip() for r in app.page.query_selector_all("[data-test=compare-row] th")]


@test("US-27 AC-1 Compare v2 and v4: only the parts that differ, before and after")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mapping/MAP-009")
    check(app.page.query_selector("[data-test=compare-table]"), "the newest two are compared at first")
    choose(app, "cmpA", "2")
    choose(app, "cmpB", "4")
    check(rows(app) == ["Description", "Extraction", "Portal screens", "Extraction jobs"], rows(app))
    head = app.text("[data-test=compare-table] thead")
    check("Before (v2)" in head and "After (v4)" in head, head)
    first = app.text("[data-test=compare-row]")
    check("Committed amount not yet called." in first and "from the investor" in first, first)
    choose(app, "cmpA", "4")
    check(app.page.query_selector("[data-test=compare-same]"), "same version")
    choose(app, "cmpA", "3")
    choose(app, "cmpB", "2")
    check(app.page.query_selector("[data-test=compare-none]"), "verified: same content as v2")


@test("US-27 AC-2 History lists each version with date, author and a one-line summary")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mapping/MAP-009")
    vs = app.page.query_selector_all("[data-test=version-row]")
    check([v.get_attribute("data-version") for v in vs] == ["4", "3", "2", "1"], "newest first")
    v4 = vs[0].inner_text()
    check("Live" in v4 and "20 Nov 2026" in v4 and "A. Rossi" in v4 and "approved by J. Weber" in v4, v4)
    check("Changed Description, Extraction, Portal screens" in v4, v4)
    check("Marked verified for R25.1" in vs[1].inner_text(), vs[1].inner_text())
    check("First version" in vs[3].inner_text(), vs[3].inner_text())


@test("US-27 AC-2 Mark verified adds a version, stored as no change to the content")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:releases")
    app.page.click("[data-release='R25.3'] [data-test=go-live]")
    app.dialog()
    app.dialog_click("Go live")
    app.wait_toast("R25.3 is live")
    app.go("#dmh:mapping/MAP-009")
    app.page.click("[data-test=mark-verified]")
    app.wait_toast("Verified for R25.3")
    vs = app.page.query_selector_all("[data-test=version-row]")
    check(vs[0].get_attribute("data-version") == "5" and "Marked verified for R25.3" in vs[0].inner_text(), vs[0].inner_text())
    rec = [m for m in app.records("dmh-mappings.json", "mappings") if m["id"] == "MAP-009"][0]
    check(len(rec["history"]) == 5 and rec["history"][-1]["changes"] == {}, rec["history"][-1])


@test("US-27 AC-3 Kept: no version can be deleted, and an approved mapping has no Delete")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mapping/MAP-009")
    card = app.text("[data-test=history]").lower()
    check("delete" not in card, card)
    app.go("#dmh:mywork")
    check(not app.page.query_selector("[data-map=MAP-009] [data-act=delete]"), "no delete for an approved mapping")


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
