"""
tests/ui_review.py — browser tests of Epic E, review and My work: the review
queue with Approve & publish and Return with comment (US-15), changes to an
approved mapping that wait beside the live version (decided 9 Dec 2026), and
My work (US-16). Uses the sample data of make_dummy.py:
MAP-010 approved, with a change by A. Rossi waiting for Shripathi Raman;
MAP-012 new, submitted by Shripathi Raman to A. Rossi.

Run: python3 tests/ui_review.py   (add a word to run only tests whose name has it)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

MP = "dmh-mappings.json"
ME = "Shripathi Raman"


def rec(app, mid):
    return [m for m in app.records(MP, "mappings") if m["id"] == mid][0]


def queue_ids(app):
    return [a.get_attribute("data-map") for a in app.page.query_selector_all("[data-test=queue-item]")]


def nav_count(app, nav):
    el = app.page.query_selector("[data-nav=%s] [data-test=nav-count]" % nav)
    return el.inner_text() if el else "0"


# ---------------- US-15 · review queue ----------------

@test("US-15 AC-1 Queue lists my domain's items oldest first; the top-bar count is what I can decide")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:review")
    check(queue_ids(app) == ["MAP-012", "MAP-010"], queue_ids(app))
    check(nav_count(app, "review") == "1", "only MAP-010 is mine to decide: " + nav_count(app, "review"))
    item = app.text("[data-map=MAP-010][data-test=queue-item]")
    check("A. Rossi" in item and "Change" in item, item)
    app.open(make_dummy.attachments(), user="J. Weber", hash="#dmh:review")
    check(queue_ids(app) == ["MAP-012", "MAP-010"], queue_ids(app))
    check(nav_count(app, "review") == "2", nav_count(app, "review"))
    app.open(make_dummy.attachments(), user="M. Lee", hash="#dmh:review")
    check(app.page.query_selector("[data-test=queue-empty]") is not None, "Fund reviewer sees nothing of Investor")


@test("US-15 AC-2 A change shows Current and Proposed per part, with the automatic checks")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:review/MAP-010")
    ext = app.page.query_selector("[data-test=diff] tr[data-row=Extraction]")
    check(ext.get_attribute("data-changed") is not None, "extraction marked changed")
    check("Not extracted yet" in ext.query_selector("[data-test=current]").inner_text(), ext.inner_text())
    check("INVESTOR_SNAP.INVESTOR_NAME" in ext.query_selector("[data-test=proposed]").inner_text(), ext.inner_text())
    name = app.page.query_selector("[data-test=diff] tr[data-row='Business field']")
    check(name.get_attribute("data-changed") is None, "name unchanged")
    check(app.page.query_selector("[data-test=checks] [data-check=types][data-level=warn]") is not None, "type warning shown")
    check("Live version 1, approved by J. Weber" in app.text("[data-test=sent]"), app.text("[data-test=sent]"))
    app.go("#dmh:review/MAP-012")
    check(app.page.query_selector("[data-test=diff] [data-test=current]") is None, "a new mapping has no Current column")


@test("US-15 AC-3 Approve & publish a change: it becomes the live version, one up, with me as approver")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:review/MAP-010")
    app.page.click("[data-test=approve]")
    app.wait_toast("approved and published")
    r = rec(app, "MAP-010")
    check("pending" not in r, "pending gone")
    check(r["workflow"] == "approved" and r["version"] == 2 and r["approvedBy"] == ME, r)
    check(r["notExtracted"] is False and r["ext"][0]["column"] == "C-SNAME", r["ext"])
    check(r["history"][-1]["version"] == 2, r.get("history"))
    check("MAP-010" not in queue_ids(app), queue_ids(app))
    app.go("#dmh:mapping/MAP-010")
    check(app.text("[data-test=status]") == "Complete", "Gap became Complete: " + app.text("[data-test=status]"))
    check(app.page.query_selector("[data-test=status-bar]") is None, "no pending bar")


@test("US-15 AC-3 Approving a new mapping makes it approved with the approver")
def _(app):
    app.open(make_dummy.attachments(), user="J. Weber", hash="#dmh:review/MAP-012")
    app.page.click("[data-test=approve]")
    app.wait_toast("approved and published")
    r = rec(app, "MAP-012")
    check(r["workflow"] == "approved" and r["approvedBy"] == "J. Weber" and r["version"] == 2, r)


@test("US-15 AC-4 Return needs a comment; then the item is in the submitter's Returned to me")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:review/MAP-010")
    app.page.click("[data-test=return]")
    app.settle()
    check("Write what has to change" in app.text("[data-err=comment]"), "blocked without a comment")
    check(rec(app, "MAP-010")["pending"]["workflow"] == "review", "unchanged")
    app.page.fill("[data-test=comment]", "Use J-COMMIT, the snapshot job is retired next release.")
    app.page.click("[data-test=return]")
    app.wait_toast("returned to A. Rossi")
    p = rec(app, "MAP-010")["pending"]
    check(p["workflow"] == "returned" and p["reviewComment"]["by"] == ME, p)
    check(rec(app, "MAP-010")["workflow"] == "approved", "live version untouched")
    rossi = app.second(user="A. Rossi", hash="#dmh:mywork/returned")
    check("Use J-COMMIT" in rossi.text("[data-test=mywork-list]"), rossi.text("[data-test=mywork-list]"))
    check(rossi.page.query_selector("[data-map=MAP-010] [data-test=change-tag]") is not None, "marked as a change")
    rossi.page.click("[data-map=MAP-010] [data-test=fix]")
    rossi.settle(250)
    check(rossi.page.query_selector("[data-test=review-comment]") is not None, "comment shown first in the wizard")
    check(rossi.page.query_selector("[data-test=change-note]") is not None, "wizard says it is a change")


@test("US-15 AC-5 Four eyes: I cannot approve what I submitted; Withdraw makes it a draft")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:review/MAP-012")
    check(app.page.query_selector("[data-test=approve]") is None, "no Approve")
    check("another reviewer has to approve it" in app.text("[data-test=four-eyes]"), app.text("[data-test=four-eyes]"))
    app.page.click("[data-test=withdraw]")
    app.wait_toast("withdrawn")
    check(rec(app, "MAP-012")["workflow"] == "draft", rec(app, "MAP-012")["workflow"])


@test("US-15 Read-only users see the queue but cannot decide")
def _(app):
    app.open(make_dummy.attachments(), user=ME, operations="view", hash="#dmh:review/MAP-010")
    check(app.page.is_disabled("[data-test=approve]") and app.page.is_disabled("[data-test=return]"), "disabled")


# ---------------- Changes to approved mappings ----------------

@test("Change: editing an approved mapping saves a pending copy; the live version stays shown")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mapping/MAP-009")
    check(app.text("[data-test=edit]") == "Change mapping", app.text("[data-test=edit]"))
    app.page.click("[data-test=edit]")
    app.settle(250)
    check(app.page.query_selector("[data-test=change-note]") is not None, "change note")
    app.page.fill("[data-test=wizard] [name=description]", "Committed amount not yet called, after cancellations.")
    app.page.click("[data-test=save-draft]")
    app.wait_toast("Draft saved")
    r = rec(app, "MAP-009")
    check(r["workflow"] == "approved" and r["description"] == "Committed amount not yet called from the investor.", "live kept")
    check(r["pending"]["description"].endswith("after cancellations.") and r["pending"]["workflow"] == "draft", r["pending"])
    app.go("#dmh:mapping/MAP-009")
    check(app.page.get_attribute("[data-test=status-bar]", "data-kind") == "change", "change bar")
    check("not yet called from the investor" in app.text("[data-test=mapping-head]"), "page shows the live version")
    app.go("#dmh:search")
    app.page.fill("[data-test=q]", "cancellations")
    app.settle(150)
    check(not app.page.query_selector_all("[data-test=result]"), "search finds the live version only")
    app.go("#dmh:mywork/drafts")
    check(app.page.query_selector("[data-map=MAP-009] [data-test=change-tag]") is not None, "in my Drafts as a change")


@test("Change: submit, the reviewer approves, the change goes live")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:edit/MAP-009")
    app.page.fill("[data-test=wizard] [name=description]", "Changed by the test.")
    app.page.click("[data-goto='5']")
    app.settle(200)
    app.page.click("[data-test=submit]")
    app.wait_toast("submitted for review")
    p = rec(app, "MAP-009")["pending"]
    check(p["workflow"] == "review" and p["submittedBy"] == ME and p["reviewers"] == ["A. Rossi"], p)
    app.go("#dmh:edit/MAP-009")
    check(app.page.query_selector("[data-test=read-only-mapping]") is not None, "cannot edit while in review")
    check("A change to this mapping is waiting for review" in app.text("[data-test=read-only-mapping]"), "says why")
    rossi = app.second(user="A. Rossi", hash="#dmh:review/MAP-009")
    check(rossi.page.query_selector("[data-test=diff] tr[data-row=Description][data-changed]") is not None, "description changed")
    rossi.page.click("[data-test=approve]")
    rossi.wait_toast("approved and published")
    r = rec(rossi, "MAP-009")
    check(r["description"] == "Changed by the test." and r["approvedBy"] == "A. Rossi" and "pending" not in r, r)


@test("Change: Discard change in My work removes the pending copy only")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:edit/MAP-009")
    app.page.fill("[data-test=wizard] [name=description]", "To be discarded.")
    app.page.click("[data-test=save-draft]")
    app.wait_toast("Draft saved")
    app.go("#dmh:mywork/drafts")
    app.page.click("[data-map=MAP-009] [data-act=discard]")
    check("stays as it is" in app.dialog(), "dialog explains")
    app.dialog_click("Discard change")
    app.wait_toast("discarded")
    r = rec(app, "MAP-009")
    check("pending" not in r and r["workflow"] == "approved" and r["version"] == 1, r)


# ---------------- US-16 · My work ----------------

@test("US-16 AC-1 Tabs show 2 drafts, 1 returned, 1 waiting and the badge shows 3")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mywork")
    counts = {t.get_attribute("data-tab"): t.query_selector(".dmh-count").inner_text()
              for t in app.page.query_selector_all("[data-test=mywork-tabs] [data-tab]")}
    check(counts["drafts"] == "2" and counts["returned"] == "1" and counts["waiting"] == "1", counts)
    check(nav_count(app, "mywork") == "3", nav_count(app, "mywork"))


@test("US-16 AC-3 Waiting shows who has it since when")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mywork/waiting")
    check("With A. Rossi since" in app.text("[data-map=MAP-012] [data-test=with]"), app.text("[data-test=mywork-list]"))


@test("US-16 AC-4 A draft's page has a bar with Submit for review (opens the last step) and Edit")
def _(app):
    app.open(make_dummy.attachments(), user=ME, hash="#dmh:mapping/MAP-013")
    check(app.page.query_selector("[data-test=bar-edit]") is not None, "Edit in the bar")
    app.page.click("[data-test=bar-submit]")
    app.settle(250)
    check(app.page.get_attribute("[data-test=wizard]", "data-step") == "5", "opens step 5")


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else None)
