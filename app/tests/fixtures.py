"""
tests/fixtures.py — TEST ONLY. Sample hub data for the browser tests, using the
made-up names of the design canvas (MAP-009 "Unfunded commitment", CAPITAL_CALL,
JOB_EXT_COMMIT), and helpers to put it on the fake Confluence page.
"""
import json
import struct
import zlib


def att(name, data, version=1, by="Shripathi Raman"):
    """One JSON attachment of the hub page, as mock-env.js keeps it."""
    return {name: {"id": "att-" + name, "title": name, "version": version, "when": "2026-12-08T10:00:00.000Z",
                   "by": by, "mediaType": "application/json", "body": json.dumps(data)}}


def doc(**collections):
    return {"schema": 1, "collections": collections}


COMMITMENT = {"id": "T-APP-APP_A.COMMITMENT", "rev": 1, "layer": "APP_DB", "schema": "APP_A", "name": "COMMITMENT", "retired": False,
              "columns": [{"id": "C-AMOUNT", "name": "AMOUNT", "type": "DECIMAL(18,2)", "nullable": False},
                          {"id": "C-COMMITID", "name": "COMMITMENT_ID", "type": "NUMBER(12)", "key": True, "nullable": False}]}
CAPITAL_CALL = {"id": "T-APP-APP_A.CAPITAL_CALL", "rev": 1, "layer": "APP_DB", "schema": "APP_A", "name": "CAPITAL_CALL", "retired": False,
                "columns": [{"id": "C-CALLED", "name": "CALLED_AMT", "type": "DECIMAL(18,2)"},
                            {"id": "C-CALLCID", "name": "COMMITMENT_ID", "type": "NUMBER(12)"},
                            {"id": "C-STATUS", "name": "STATUS", "type": "VARCHAR(20)"},
                            {"id": "C-SPARE", "name": "SPARE_TXT", "type": "VARCHAR(100)"}]}
EXT_FACT = {"id": "T-EXT-EXT.COMMITMENT_FACT", "rev": 1, "layer": "EXTRACT", "schema": "EXT", "name": "COMMITMENT_FACT", "retired": False,
            "columns": [{"id": "C-EUNF", "name": "UNFUNDED_AMT", "type": "DECIMAL(18,2)"}]}
SCREEN = {"id": "DWA-COM-01", "rev": 1, "app": "DWA_PORTAL", "name": "Commitment summary", "navPath": ["Investors", "Commitments", "Summary"], "url": ""}
FIELDS = [
    {"id": "DWA-COM-01-F01", "rev": 1, "screen": "DWA-COM-01", "label": "Investor", "kind": "Column", "position": 1},
    {"id": "DWA-COM-01-F02", "rev": 1, "screen": "DWA-COM-01", "label": "Unfunded amount", "kind": "Column", "position": 2},
    {"id": "DWA-COM-01-F03", "rev": 1, "screen": "DWA-COM-01", "label": "Row id", "kind": "Technical", "position": 3},
]
MAP_009 = {"id": "MAP-009", "rev": 4, "field": "Unfunded commitment", "domain": "D-INV",
           "app": [{"table": COMMITMENT["id"], "column": "C-AMOUNT", "usedAs": "Calc input"},
                   {"table": CAPITAL_CALL["id"], "column": "C-CALLED", "usedAs": "Calc input"},
                   {"table": CAPITAL_CALL["id"], "column": "C-CALLCID", "usedAs": "Join key",
                    "joinsTo": {"table": COMMITMENT["id"], "column": "C-COMMITID"}},
                   {"table": CAPITAL_CALL["id"], "column": "C-STATUS", "usedAs": "Filter", "condition": "<> 'CANCELLED'"}],
           "dwh": [], "ext": [], "appFields": [], "portalFields": ["DWA-COM-01-F02"]}


def master():
    return doc(tables=[COMMITMENT, CAPITAL_CALL, EXT_FACT], screens=[SCREEN], screenFields=FIELDS)


def mappings():
    return doc(mappings=[MAP_009])


def config(admins=("Shripathi Raman",)):
    return doc(settings=[{"id": "main", "rev": 1, "admins": list(admins), "governance": ["Data Governance"], "syncMinutes": 5, "currentRelease": "R25.1"}],
               domains=[{"id": "D-INV", "rev": 1, "name": "Investor", "owner": "A. Rossi", "reviewers": ["A. Rossi", "J. Weber"]}],
               jobs=[])


def all_files(admins=("Shripathi Raman",)):
    a = {}
    a.update(att("dmh-config.json", config(admins)))
    a.update(att("dmh-master.json", master()))
    a.update(att("dmh-mappings.json", mappings()))
    return a


def png(width=40, height=30, size_pad=0):
    """A small valid PNG; size_pad adds a text chunk to make the file bigger (size limit tests)."""
    raw = b"".join(b"\x00" + b"\xcc\xdd\xee" * width for _ in range(height))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    body = chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw))
    if size_pad:
        body += chunk(b"tEXt", b"pad\x00" + b"x" * size_pad)
    return b"\x89PNG\r\n\x1a\n" + body + chunk(b"IEND", b"")


def image(name="shot.png", pad=0, mime="image/png"):
    return {"name": name, "mimeType": mime, "buffer": png(size_pad=pad)}
