"""
tests/ui_timing.py — browser tests of US-24, when a change shows on the portal
(FR-5, FR-16). Uses the sample data of make_dummy.py: MAP-009 is extracted by
JOB_EXT_COMMIT (06:00 Mon-Fri) into COMMITMENT_FACT, read by Commitment
summary, and by JOB_EXT_INV_SNAP (07:00 Mon-Fri) into the snapshot table,
read by Investor snapshot.

Run: python3 tests/ui_timing.py   (add a word to run only tests whose name has it)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import make_dummy  # noqa: E402  (sample data only; nothing is written)
from uitest import check, run, test  # noqa: E402

ME = "Shripathi Raman"
CF = "dmh-config.json"
MS = "dmh-master.json"


def sample(no_schedule=None, no_ext_tables=False):
    a = make_dummy.attachments()
    if no_schedule:
        doc = json.loads(a[CF]["body"])
        for j in doc["collections"]["jobs"]:
            if j["id"] == no_schedule:
                j["schedule"] = {"type": "none"}
        a[CF]["body"] = json.dumps(doc)
    if no_ext_tables:
        doc = json.loads(a[MS]["body"])
        for s in doc["collections"]["screens"]:
            s.pop("extTables", None)
        a[MS]["body"] = json.dumps(doc)
    return a


def pick(app, value):
    app.page.fill("[data-test=when-at]", value)
    app.page.dispatch_event("[data-test=when-at]", "change")
    app.settle()


def steps(app):
    return app.text("[data-test=when-steps]")


@test("US-24 AC-1 Mon 02:10: DWH by 02:15, extraction at 06:00, portal after the job, a one-line answer")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:mapping/MAP-009")
    pick(app, "2026-12-14T02:10")
    t = steps(app)
    check("Mon 14 Dec, 02:15" in app.text("[data-test=step-dwh]"), t)
    check("JOB_EXT_COMMIT runs Mon 14 Dec, 06:00" in t, t)
    com = app.text("[data-test=step-portal][data-screen=DWA-COM-01]")
    check("from Mon 14 Dec, 06:00" in com and "JOB_EXT_COMMIT" in com, com)
    ans = app.text("[data-test=when-answer]")
    check(ans.startswith("A change made Mon 14 Dec, 02:10 shows on Commitment summary from Mon 14 Dec, 06:00"), ans)


@test("US-24 AC-2 Mon 14:10: the next day's 06:00 run")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:mapping/MAP-009")
    pick(app, "2026-12-14T14:10")
    check("from Tue 15 Dec, 06:00" in app.text("[data-test=step-portal][data-screen=DWA-COM-01]"), steps(app))


@test("US-24 AC-3 Two extraction targets with different jobs: each portal screen gets its own time")
def _(app):
    app.open(sample(), user=ME, hash="#dmh:mapping/MAP-009")
    pick(app, "2026-12-14T02:10")
    check("from Mon 14 Dec, 06:00" in app.text("[data-test=step-portal][data-screen=DWA-COM-01]"), steps(app))
    check("from Mon 14 Dec, 07:00" in app.text("[data-test=step-portal][data-screen=DWA-INV-02]"), steps(app))
    check(not app.page.query_selector("[data-test=not-exact]"), "exact per screen")
    app.open(sample(no_ext_tables=True), user=ME, hash="#dmh:mapping/MAP-009")
    pick(app, "2026-12-14T02:10")
    check("from Mon 14 Dec, 07:00" in app.text("[data-test=step-portal][data-screen=DWA-COM-01]"), "waits for every job")
    check(app.page.query_selector("[data-test=not-exact]"), "says how to make it exact")


@test("US-24 AC-4 A job with no schedule is named and the time is not worked out")
def _(app):
    app.open(sample(no_schedule="J-SNAP"), user=ME, hash="#dmh:mapping/MAP-009")
    pick(app, "2026-12-14T02:10")
    check("JOB_EXT_INV_SNAP has no schedule" in steps(app), steps(app))
    check("cannot be worked out" in app.text("[data-test=step-portal][data-screen=DWA-INV-02]"), steps(app))
    ans = app.text("[data-test=when-answer]")
    check(ans == "The time cannot be worked out: JOB_EXT_INV_SNAP has no schedule in the jobs register.", ans)


@test("US-24 A portal screen's extraction tables are set in the Screen registry")
def _(app):
    app.open(sample(no_ext_tables=True), user=ME, hash="#dmh:screens/DWA-COM-01")
    app.page.click("[data-test=edit-screen]")
    app.dialog()
    boxes = app.page.query_selector_all("dialog[open] [name=extTables]")
    check(len(boxes) >= 2, len(boxes))
    app.page.check("dialog[open] [name=extTables][value='%s']" % make_dummy.T_EXT_FACT["id"])
    app.dialog_click("Save")
    app.wait_toast("Screen saved")
    scr = [s for s in app.records(MS, "screens") if s["id"] == "DWA-COM-01"][0]
    check(scr.get("extTables") == [make_dummy.T_EXT_FACT["id"]], scr)
    app.go("#dmh:screens/APPA-INV-03")
    app.page.click("[data-test=edit-screen]")
    app.dialog()
    check(not app.page.query_selector("dialog[open] [name=extTables]"), "not offered for a source application screen")


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
