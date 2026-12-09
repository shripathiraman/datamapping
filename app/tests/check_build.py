"""
tests/check_build.py — TEST ONLY. The shipped dmh-hub.js must be exactly what
build.py makes from the source files, so a forgotten build (or a hand edit of the
shipped file) fails the test run instead of reaching Confluence.

Run: python3 tests/check_build.py
"""
import os
import subprocess  # nosec B404 - runs our own build.py only, see below
import sys

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Fixed arguments, no shell, our own script: nothing untrusted reaches the command.
r = subprocess.run([sys.executable, os.path.join(APP, "build.py"), "--check"], capture_output=True, text=True)  # nosec B603
print(("PASS  " if r.returncode == 0 else "FAIL  ") + "dmh-hub.js is the build of the source files: " + r.stdout.strip())
print("\n%d passed, %d failed" % ((1, 0) if r.returncode == 0 else (0, 1)))
sys.exit(r.returncode)
