#!/usr/bin/env python3
"""Seed Dynatrace cost allocation (dt.cost.costcenter / dt.cost.product) on ANY tenant via dtctl.

NOT part of the app runtime. Creates one Settings 2.0 object per rule in builtin:ingest.enrichment.config
(environment scope) — Dynatrace's "enrich on ingest" primary-Grail-field mapping — records created objectIds
and writes a rollback script.

  python3 seed.py --context <dtctl-context> --rules examples/template.json            # validate only (default)
  python3 seed.py --context <dtctl-context> --rules examples/template.json --apply    # create
  zsh records/<context>-<stamp>/rollback.sh                                           # undo

Afterwards add every value to the Cost center / Product allow lists (Account Management > Subscription >
Cost management > Cost allocation, or POST https://api.dynatrace.com/v1/accounts/{accountUuid}/settings/costcenters
and /products with an account OAuth client holding account-uac-write). Billing events show "not-allowlisted"
until then. Already-written billing events are not retagged, and Account Management cost reports do not recompute that history.
"""
import argparse, json, os, subprocess, sys, tempfile, time
SCHEMA = "builtin:ingest.enrichment.config"

def dt(ctx, *args):
    return subprocess.run(["dtctl", *args, "--context", ctx, "--no-agent"], capture_output=True, text=True)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--context", required=True); ap.add_argument("--rules", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    rules = json.load(open(a.rules))["rules"]
    for r in rules:
        if r.get("target") not in ("dt.cost.costcenter", "dt.cost.product"):
            sys.exit(f"refusing non-cost-allocation target: {r.get('target')}")
    stamp = time.strftime("%Y%m%d-%H%M%S")
    rec = os.path.join(os.path.dirname(__file__), "records", f"{a.context}-{stamp}")
    created = []
    for i, r in enumerate(rules, 1):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(r, f)
        args = ["create", "settings", "-f", f.name, "--schema", SCHEMA, "--scope", "environment"]
        if not a.apply: args.append("--validate-only")
        p = dt(a.context, *args); os.unlink(f.name)
        out = (p.stdout + p.stderr).strip()
        print(f"[{i}] {r['target']} = {r['valueSource']}  ->  {out.splitlines()[-1] if out else p.returncode}")
        if a.apply and p.returncode == 0 and '"' in out:
            created.append((out.split('"')[1], r))
    if a.apply and created:
        os.makedirs(rec, exist_ok=True)
        json.dump([{"objectId": o, **r} for o, r in created], open(os.path.join(rec, "created.json"), "w"), indent=1)
        with open(os.path.join(rec, "rollback.sh"), "w") as f:
            f.write("#!/bin/zsh\n# Deletes the cost-allocation rules created by seed.py\n")
            for o, r in created:
                f.write(f"dtctl delete settings {o} --context {a.context} -y   # {r['target']} = {r['valueSource']}\n")
        print(f"record + rollback: {rec}")

if __name__ == "__main__":
    main()
