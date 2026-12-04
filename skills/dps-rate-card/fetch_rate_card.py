#!/usr/bin/env python3
"""Fetch a customer's contracted DPS rate card from Salesforce and write it as JSON.

Source of truth: the "Product Rate Card" appendix of the fully executed DPS Order Form PDF that is attached
(Salesforce Files) to the customer's DPS Order. Per-unit rates are not readable from Order lines.

Needs: the Salesforce CLI (`sf`) logged in to the org (alias via --org or $SF_ORG, default "dynatrace-sf"),
`pdftotext` (poppler) and `curl`. The access token is read from `sf org display` and kept in memory only.

Usage:
  fetch_rate_card.py "<customer name>" [--account-id 001...] [--out PATH] [--org ALIAS]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
import urllib.parse
from datetime import date
from pathlib import Path

API = "v62.0"
DPS_CODE = "DPSSaaS-SN"


def die(msg: str, code: int = 1) -> None:
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(code)


def soql_str(v: str) -> str:
    """Escape a value for a single-quoted SOQL literal."""
    return v.replace("\\", "\\\\").replace("'", "\\'")


def soql_like(v: str) -> str:
    return soql_str(v).replace("%", "\\%").replace("_", "\\_")


class SF:
    def __init__(self, org: str):
        env = {**os.environ, "FORCE_COLOR": "0", "NO_COLOR": "1", "SF_DISABLE_COLORS": "true"}
        p = subprocess.run(["sf", "org", "display", "-o", org, "--json"], capture_output=True, text=True, env=env)
        try:
            r = json.loads(p.stdout, strict=False)["result"]
            self.token, self.inst = r["accessToken"], r["instanceUrl"].rstrip("/")
        except Exception:
            die(f"Salesforce org '{org}' is not logged in. Run: sf org login web -a {org}")

    def _curl(self, url: str, out: Path | None = None) -> bytes:
        # Token goes on stdin via a curl config, never on the command line (process list).
        cfg = f'header = "Authorization: Bearer {self.token}"\n'
        cmd = ["curl", "-sS", "-f", "-K", "-", url] + (["-o", str(out)] if out else [])
        p = subprocess.run(cmd, input=cfg.encode(), capture_output=True)
        if p.returncode != 0:
            die(f"Salesforce request failed ({p.returncode}): {p.stderr.decode(errors='replace').strip()}")
        return p.stdout

    def query(self, q: str) -> list[dict]:
        url = f"{self.inst}/services/data/{API}/query?q={urllib.parse.quote(q)}"
        recs: list[dict] = []
        while url:
            d = json.loads(self._curl(url))
            recs += d.get("records", [])
            url = f"{self.inst}{d['nextRecordsUrl']}" if not d.get("done", True) else None
        return recs

    def download(self, content_document_id: str, out: Path) -> None:
        v = self.query(f"SELECT Id FROM ContentVersion WHERE ContentDocumentId = '{soql_str(content_document_id)}' AND IsLatest = true")
        if not v:
            die(f"No file version for {content_document_id}")
        self._curl(f"{self.inst}/services/data/{API}/sobjects/ContentVersion/{v[0]['Id']}/VersionData", out)


# ---------- rate card parsing ----------

ROW = re.compile(r"^\s*(?P<name>\S.*?)\s{2,}Per\s+(?P<qty>[\d,]+)\s+(?P<unit>.+?)\s{2,}(?P<cur>[A-Z]{3})\s+(?P<price>[\d,]+(?:\.\d+)?)\s*$")
HEADER = re.compile(r"^\s*Capability\s{2,}Unit of Measure\s{2,}Unit Price\s*$")
NOISE = re.compile(r"(Order Form|Docusign|Page \d+ of \d+|Dynatrace Confidential|Appendix [A-Z]|Product Rate Card|^\s*Capabilities and units|Form\. Documentation|Unit prices below)")


def parse_rate_card(text: str) -> list[dict]:
    lines = text.splitlines()
    start = next((i for i, l in enumerate(lines) if "Product Rate Card" in l and "Appendix" in (lines[i - 1] if i else "")), None)
    if start is None:
        start = next((i for i, l in enumerate(lines) if "Product Rate Card" in l and i > 0 and not ROW.match(l)), None)
    if start is None:
        return []
    rows: list[dict] = []
    category, last_text = None, None
    for i in range(start + 1, len(lines)):
        l = lines[i]
        if not l.strip() or NOISE.search(l):
            continue
        if re.match(r"^\s*(Business Insights|Platform Usage Supplement)\b", l) or re.match(r"^\s*These supplemental terms", l):
            break
        if HEADER.match(l):
            category = last_text
            continue
        m = ROW.match(l)
        if m:
            rows.append({"category": category, "capability": m["name"].strip(), "unit_quantity": int(m["qty"].replace(",", "")),
                         "unit_of_measure": m["unit"].strip(), "currency": m["cur"], "price_per_block": float(m["price"].replace(",", ""))})
            continue
        # Wrapped capability name: continuation line directly after a row whose name was cut.
        if rows and not rows[-1]["capability"].endswith("SaaS") and l.strip() and "  " not in l.strip():
            rows[-1]["capability"] = f"{rows[-1]['capability']} {l.strip()}"
            continue
        last_text = l.strip()
    for r in rows:
        r["price_per_unit"] = round(r["price_per_block"] / r["unit_quantity"], 12)
    return rows


def parse_commit(text: str) -> float | None:
    m = re.search(r"Dynatrace Platform Subscription - SaaS\s+\w{3} \d{1,2}, \d{4}\s+\w{3} \d{1,2}, \d{4}\s+[A-Z]{3}\s+([\d,]+\.\d{2})", text)
    return float(m[1].replace(",", "")) if m else None


def dynaspend_key(capability: str) -> str:
    """Order Form name -> DynaSpend billing type name (ui/app/data/rates.ts)."""
    k = re.sub(r"\s*-\s*SaaS$", "", unicodedata.normalize("NFKC", capability).strip())
    k = k.replace("with Session Replay & Insights", "with Session Replay")
    k = re.sub(r"\s+with Insights$", "", k)
    k = re.sub(r"^Real User Monitoring Property with Insights$", "Real User Monitoring Property", k)
    return ALIASES.get(k, k)


# Salesforce product names that the rate card prices under another name.
ALIASES = {"Standard Function Calls": "AppEngine Functions - Small"}


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ---------- main ----------

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("customer", help="Account name or fragment (case-insensitive LIKE match)")
    ap.add_argument("--account-id", help="Salesforce Account Id, to skip name matching")
    ap.add_argument("--out", help="Output JSON path (default ~/Downloads/<account>-rate-card.json)")
    ap.add_argument("--org", default=os.environ.get("SF_ORG", "dynatrace-sf"), help="sf org alias")
    a = ap.parse_args()

    sf = SF(a.org)

    if a.account_id:
        if not re.fullmatch(r"[a-zA-Z0-9]{15,18}", a.account_id):
            die("--account-id is not a Salesforce Id")
        accts = sf.query(f"SELECT Id, Name, Type FROM Account WHERE Id = '{a.account_id}'")
    else:
        accts = sf.query(f"SELECT Id, Name, Type FROM Account WHERE Name LIKE '%{soql_like(a.customer)}%' ORDER BY Name LIMIT 25")
        cust = [x for x in accts if x.get("Type") == "Customer"]
        accts = cust or accts
    if not accts:
        die(f"No Salesforce account matches '{a.customer}'")
    if len(accts) > 1:
        print("AMBIGUOUS: several accounts match. Re-run with --account-id:", file=sys.stderr)
        for x in accts:
            print(f"  {x['Id']}  {x['Name']}  ({x.get('Type')})", file=sys.stderr)
        sys.exit(2)
    acct = accts[0]
    aid = acct["Id"]

    # The DPS base order: newest activated order carrying the DPS commit line.
    base = sf.query(
        "SELECT OrderId, Order.OrderNumber, Order.EffectiveDate, Order.EndDate, Quantity, UnitPrice FROM OrderItem "
        f"WHERE Order.AccountId = '{aid}' AND Product2.ProductCode = '{DPS_CODE}' AND Order.Status = 'Activated' "
        "AND Order.Type = 'New' ORDER BY Order.EffectiveDate DESC LIMIT 1")
    if not base:
        die(f"{acct['Name']}: no activated DPS order found (product {DPS_CODE}). The customer may not be on DPS.")
    b = base[0]
    term_start, term_end = b["Order"]["EffectiveDate"], b["Order"]["EndDate"]

    # Every activated order in the same term (base + amendments), oldest first: later rate cards override earlier ones.
    orders = sf.query(
        f"SELECT Id, OrderNumber, Type, EffectiveDate FROM Order WHERE AccountId = '{aid}' AND Status = 'Activated' "
        f"AND EndDate = {term_end} ORDER BY EffectiveDate ASC")
    order_ids = [o["Id"] for o in orders]
    by_order = {o["Id"]: o for o in orders}
    links = sf.query(
        "SELECT ContentDocumentId, LinkedEntityId, ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.CreatedDate "
        f"FROM ContentDocumentLink WHERE LinkedEntityId IN ({','.join(repr(i) for i in order_ids)})") if order_ids else []
    pdfs = [l for l in links if (l["ContentDocument"]["FileExtension"] or "").lower() == "pdf"]
    pdfs.sort(key=lambda l: (by_order[l["LinkedEntityId"]]["EffectiveDate"], l["ContentDocument"]["CreatedDate"]))
    if not pdfs:
        die(f"{acct['Name']}: no Order Form PDF attached to the DPS orders in the {term_start}..{term_end} term.")

    rates: dict[str, dict] = {}
    sources, commit = [], None
    with tempfile.TemporaryDirectory(prefix="dps-rate-card-") as tmp:
        for l in pdfs:
            doc = l["ContentDocument"]
            f = Path(tmp) / f"{l['ContentDocumentId']}.pdf"
            sf.download(l["ContentDocumentId"], f)
            p = subprocess.run(["pdftotext", "-layout", str(f), "-"], capture_output=True, text=True)
            if p.returncode != 0:
                print(f"WARN: could not read '{doc['Title']}': {p.stderr.strip()[:200]}", file=sys.stderr)
                continue
            text = unicodedata.normalize("NFKC", p.stdout)  # PDF ligatures (ﬂ, ﬁ) -> plain letters
            rows = parse_rate_card(text)
            commit = parse_commit(text) or commit
            o = by_order[l["LinkedEntityId"]]
            sources.append({"file": doc["Title"], "order": o["OrderNumber"], "order_type": o["Type"],
                            "order_effective": o["EffectiveDate"], "rate_rows": len(rows)})
            for r in rows:
                r["source_file"] = doc["Title"]
                rates[r["capability"]] = r  # later file wins

    if not rates:
        die(f"{acct['Name']}: found {len(pdfs)} PDF(s) but none had a Product Rate Card appendix: "
            + "; ".join(s["file"] for s in sources))

    # Capabilities on the subscription (Order lines) that no attached rate card prices.
    lines = sf.query(
        "SELECT Product2.Name FROM OrderItem WHERE Order.AccountId = "
        f"'{aid}' AND Order.Status = 'Activated' AND Order.EndDate = {term_end} AND Product2.ProductCode LIKE 'DPS-%'")
    priced = {dynaspend_key(c) for c in rates}
    unpriced = sorted({k for k in (dynaspend_key(x["Product2"]["Name"]) for x in lines)
                       if k not in priced and not k.startswith("Digital Experience Monitoring")})  # DEM line is a bundle, not a rate

    rate_list = list(rates.values())  # rate card order
    currency = rate_list[0]["currency"]
    out = {
        "customer": acct["Name"],
        "salesforce_account_id": aid,
        "generated": date.today().isoformat(),
        "currency": currency,
        "contract_term": {"start": term_start, "end": term_end},
        "minimum_annual_commitment": commit,
        "pricing_note": "Contracted unit prices from the Order Form 'Product Rate Card' appendix; they include all discounts. "
                        "On-demand usage is billed at the same rates.",
        "sources": sources,
        "rates": [{k: r[k] for k in ("category", "capability", "unit_quantity", "unit_of_measure", "price_per_block",
                                     "price_per_unit", "source_file")} for r in rate_list],
        "entitled_without_rate_in_order_form": unpriced,
        # Drop-in for DynaSpend settings (key dynaspend.settings.v1): parseSettings() ignores unknown rate keys.
        "dynaspend": {
            "commitAmount": commit, "currency": currency, "termStart": term_start, "termEnd": term_end,
            "rates": {dynaspend_key(r["capability"]): r["price_per_unit"] for r in rate_list},
            "example": False, "setupDone": True,
        },
    }
    path = Path(a.out).expanduser() if a.out else Path.home() / "Downloads" / f"{slug(acct['Name'])}-rate-card.json"
    path.write_text(json.dumps(out, indent=2) + "\n")
    print(json.dumps({"written": str(path), "customer": acct["Name"], "rates": len(rate_list), "unpriced": unpriced,
                      "sources": [s["file"] for s in sources], "commit": commit, "term": [term_start, term_end]}, indent=2))


if __name__ == "__main__":
    main()
