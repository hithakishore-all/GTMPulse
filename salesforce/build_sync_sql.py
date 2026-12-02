#!/usr/bin/env python3
"""Build postgres/06_sync_salesforce.sql from your org's export so Postgres records carry real Salesforce IDs.

1) Export (after running seed.apex):
   sf data query --query "SELECT Id, Description FROM Account WHERE Description LIKE 'GTM Pulse demo%'" \
     --target-org <alias> --json > salesforce/export/accounts.json
2) python3 salesforce/build_sync_sql.py
3) Run postgres/06_sync_salesforce.sql against your database (owner connection).
The generated file is git-ignored because it holds your org's record IDs.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
src = ROOT / "salesforce" / "export" / "accounts.json"
recs = json.loads(src.read_text())["result"]["records"]
lines = ["-- GENERATED from your Salesforce export by salesforce/build_sync_sql.py. Do not commit.", "BEGIN;", "SET search_path TO gtm_pulse;"]
n = 0
for r in recs:
    m = re.match(r"GTM Pulse demo (A\d{3})", r.get("Description") or "")
    if not m or not re.fullmatch(r"[A-Za-z0-9]{15,18}", r["Id"]):
        continue
    lines.append(f"UPDATE inputs SET doc = jsonb_set(doc, '{{salesforce_id}}', '\"{r['Id']}\"') WHERE kind = 'account' AND id = '{m.group(1)}';")
    n += 1
lines.append("COMMIT;")
(ROOT / "postgres" / "06_sync_salesforce.sql").write_text("\n".join(lines) + "\n")
print(f"postgres/06_sync_salesforce.sql written with {n} account IDs")
