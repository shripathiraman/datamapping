"""
make_ship.py — Data Mapping Hub · prepares the files for a Confluence upload (never committed)

Builds the hub (build.py), runs the unit tests and the build check, then fills the
folder ship/ at the top of the repository with exactly what goes to Confluence:

    ship/dmh-hub.css       attach to the hub page
    ship/dmh-hub.js        attach to the hub page
    ship/dmh-macro.html    paste into the HTML macro on the hub page
    ship/HOW-TO-UPLOAD.txt the steps, with this build's commit and date

    python app/make_ship.py                  build and prepare ship/
    python app/make_ship.py --page 123456    also write the hub page id into the macro's
                                             settings block (needed only when the macro sits
                                             on another page than the attachments)
    python app/make_ship.py --skip-tests     prepare without running the unit tests

ship/ is in .gitignore. Only Python 3 is needed; Node is used for the unit tests when found.
"""
import datetime
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
OUT = os.path.join(REPO, "ship")
SHIPPED = ["dmh-hub.css", "dmh-hub.js", "dmh-macro.html"]


def run(args, what):
    r = subprocess.run(args, cwd=HERE)
    if r.returncode:
        sys.exit("STOPPED: %s failed. Nothing was written to ship/." % what)


def commit():
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%h %s"], cwd=REPO, capture_output=True, text=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain", "app"], cwd=REPO, capture_output=True, text=True).stdout.strip()
        return out + (" (plus uncommitted changes in app/)" if dirty else "")
    except OSError:
        return "(git not found)"


def set_page(macro, page):
    """Write the page id into the settings block, keeping everything else as it is."""
    m = re.search(r'(<script type="application/json" id="dmh-settings">)(.*?)(</script>)', macro, re.S)
    if not m:
        sys.exit("STOPPED: the settings block was not found in dmh-macro.html")
    cfg = json.loads(m.group(2))
    cfg["page"] = page
    body = "\n" + json.dumps(cfg, indent=2) + "\n"
    return macro[:m.start(2)] + body + macro[m.end(2):]


HOW_TO = """Data Mapping Hub - upload to Confluence
=======================================
Build: {commit}
Prepared: {when}
{page_note}
First time (one hub page)
-------------------------
1. Create the hub page in the space (for example "Data Mapping Hub").
2. Attach dmh-hub.css and dmh-hub.js to that page
   (... > Attachments > Browse / drag the two files in).
3. Edit the page, insert the "HTML" macro, open dmh-macro.html in a text
   editor, copy ALL of it and paste it into the macro body. Publish.
4. Open the page. The hub starts empty. Until admins are named, everyone who
   may edit the page sees Admin (top right): open it first and name the
   admins, the data governance team, the domains and the jobs.
   The data files dmh-config.json, dmh-master.json and dmh-mappings.json are
   created on the page by the hub on the first save. Do not upload them.

Updating to a new build
-----------------------
1. Attach the new dmh-hub.css and dmh-hub.js to the same page under the same
   names (Confluence keeps them as new versions of the attachments).
2. Only if dmh-macro.html changed in this build: edit the page and replace the
   macro body with the new file. The settings block at the top of it keeps
   your "page" value only if you copy it across.
3. Reload the page. The data files are not touched by an update.

If the page shows "Data Mapping Hub could not start", the message names the
file, the address and what Confluence answered. Check the files are attached
to the page named in the settings block.

Rolling back
------------
Attachments > dmh-hub.js (and .css) > Versions: restore the previous version.
"""


if __name__ == "__main__":
    page = None
    if "--page" in sys.argv:
        page = sys.argv[sys.argv.index("--page") + 1].strip()
    run([sys.executable, "build.py"], "build.py")
    run([sys.executable, os.path.join("tests", "check_build.py")], "the build check")
    if "--skip-tests" not in sys.argv:
        if shutil.which("node"):
            run(["node", os.path.join("tests", "test-model.js")], "the unit tests")
        else:
            print("note: Node not found, unit tests skipped (the browser tests run in the repository's test setup)")

    if os.path.isdir(OUT):
        for name in os.listdir(OUT):
            p = os.path.join(OUT, name)
            if os.path.isfile(p):
                os.remove(p)
    os.makedirs(OUT, exist_ok=True)
    for name in SHIPPED:
        src = os.path.join(HERE, name)
        with open(src, encoding="utf-8") as f:
            text = f.read()
        if name == "dmh-macro.html" and page:
            text = set_page(text, page)
        with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    note = ('The macro\'s settings block points at page "%s".\n' % page) if page else \
        'The macro\'s settings block has "page": "" (files attached to the same page as the macro).\n'
    with open(os.path.join(OUT, "HOW-TO-UPLOAD.txt"), "w", encoding="utf-8") as f:
        f.write(HOW_TO.format(commit=commit(), when=datetime.datetime.now().strftime("%d %b %Y %H:%M"), page_note=note))
    print("\nship/ is ready:")
    for name in SHIPPED + ["HOW-TO-UPLOAD.txt"]:
        print("  %-18s %7d bytes" % (name, os.path.getsize(os.path.join(OUT, name))))
