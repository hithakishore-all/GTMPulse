#!/usr/bin/env python3
"""GTM Pulse synthetic data generator.

Creates every seed file from one deterministic source so data stays consistent:
  data/seed.json              - the canonical dataset (read by the Node engine offline)
  postgres/03_seed.sql        - the same data as Postgres inserts
  salesforce/seed.apex        - optional Salesforce seed (accounts + contacts)

All companies, people, emails and numbers are fictional. Domains use .example.
Re-running this script produces byte-identical files.

Usage:  python3 data/generate_data.py
"""
import json
import random
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RNG = random.Random(20261201)
DEMO_TODAY = date(2026, 12, 1)
START = date(2026, 10, 5)  # Monday; 8 weeks of history


def ts(d, hour=9, minute=0):
    return datetime(d.year, d.month, d.day, hour, minute, tzinfo=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def slug(s):
    return "".join(c.lower() if c.isalnum() else "-" for c in s).strip("-").replace("--", "-")


# ---------------------------------------------------------------- reference data
PRODUCTS = [
    {"id": "account_focus", "name": "Account Focus", "role": "Prioritization", "question": "Are we helping sellers focus on the right accounts?",
     "features": ["priority_list", "why_now"]},
    {"id": "bgi", "name": "Buying Group Intelligence", "role": "Coverage", "question": "Are we reaching the right people?",
     "features": ["contact_recommendation", "coverage_gap"]},
    {"id": "gtm_orbit", "name": "GTM Orbit", "role": "Execution", "question": "Are AI recommendations turning into real GTM activity?",
     "features": ["outreach_draft", "research_brief"]},
    {"id": "saleslore", "name": "SalesLore", "role": "Knowledge", "question": "Is institutional knowledge improving execution?",
     "features": ["play_recommendation", "objection_answer"]},
]

SELLERS = [
    ("S01", "Maya Chen", "AE", "Enterprise"),
    ("S02", "Diego Alvarez", "AE", "Mid-market"),
    ("S03", "Priya Natarajan", "SDR", "SMB"),
    ("S04", "Sam Okafor", "AE", "Enterprise"),
    ("S05", "Hana Kobayashi", "AE", "Mid-market"),
    ("S06", "Leo Martins", "SDR", "Mid-market"),
    ("S07", "Ruth Adeyemi", "AE", "Enterprise"),
    ("S08", "Owen Price", "SDR", "SMB"),
    ("S09", "Isla Novak", "AE", "SMB"),
    ("S10", "Felix Brandt", "AE", "Mid-market"),
    ("S11", "Zoe Laurent", "SDR", "Enterprise"),
    ("S12", "Arjun Mehta", "AE", "SMB"),
]

# 10 hero records, each proving one behavior (see PRD "Demo records")
HEROES = [
    dict(n=1, account="Northwind Logistics", seg="Enterprise", ind="Logistics", seller="S01",
         contact=("Elena Park", "Director of Supply Chain Systems"), channel="email", day=date(2026, 11, 30),
         text="Thanks for the note on route-level visibility. We are interested, but our budget opens next quarter. I'd also like our VP of Operations to join the next discussion.",
         label="high_intent", proves="Hero: two signals in one reply. Add the VP to the buying group, set timing, schedule."),
    dict(n=2, label="high_intent", account="Halcyon Health", seg="Enterprise", ind="Healthcare", seller="S04",
         contact=("Marcus Reid", "IT Director"), channel="email", day=date(2026, 11, 30),
         text="This lines up with what our audit found. Can you demo on Thursday? I'm looping in our CISO, Dana Whitfield.",
         proves="High intent plus stakeholder expansion."),
    dict(n=3, label="conditional", account="Brightline Foods", seg="Mid-market", ind="Food & beverage", seller="S02",
         contact=("Aisha Grant", "RevOps Manager"), channel="email", day=date(2026, 11, 29),
         text="We'd consider it only if it integrates with Salesforce. Can you confirm that before we go further?",
         proves="Conditional. The requirement is captured as a blocker."),
    dict(n=4, label="negative", account="Cobalt Freight", seg="Mid-market", ind="Logistics", seller="S02",
         contact=("Tom Becker", "VP Sales"), channel="email", day=date(2026, 11, 28),
         text="Appreciate the outreach. We don't have a need for this right now.",
         proves="Negative on timing. 90-day nurture, not a dead end."),
    dict(n=5, label="negative", account="Tessellate Insurance", seg="Enterprise", ind="Insurance", seller="S04",
         contact=("Grace Liu", "Head of Sales Operations"), channel="email", day=date(2026, 11, 27),
         text="Thanks, but we already use another tool for this and renewed it in October.",
         proves="Competitive objection. Routes to the competitive play."),
    dict(n=6, label="product_feedback", account="Quillon Retail", seg="Mid-market", ind="Retail", seller="S01",
         contact=("Ben Ortiz", "Director of Sales Enablement"), channel="meeting_note", day=date(2026, 11, 26),
         text="We don't need the forecasting piece. What we need is a Teams integration for our field reps.",
         proves="Product feedback routed to the toolkit PM."),
    dict(n=7, account="Arbor Labs", seg="SMB", ind="Biotech", seller="S03",
         contact=("Nina Shah", "Operations Lead"), channel="email", day=None, opens=4,
         text="", proves="Insufficient evidence. Four opens and no reply is not a negative signal."),
    dict(n=8, label="future_buying", account="Solano Energy", seg="Enterprise", ind="Energy", seller="S01",
         contact=("Victor Hale", "Director of Commercial Operations"), channel="email", day=date(2026, 11, 25),
         text="Interesting timing. Maybe later in the year, if budget frees up.",
         simulated_model_draft={"budget": "confirmed", "claimed_evidence": "budget is confirmed"},
         proves="Validator rejects an unsupported 'budget confirmed' claim and retries to Future buying."),
    dict(n=9, account="Kestrel Media", seg="Mid-market", ind="Media", seller="S02",
         contact=("Lena Fischer", "VP Marketing"), channel=None, day=None, stalled=True,
         text="", proves="Generated is not adopted. Approved but never sent after 7+ days."),
    dict(n=10, account="Pinewood Schools", seg="SMB", ind="Education", seller="S03",
         contact=("Oscar Lin", "Technology Coordinator"), channel="bounce", day=date(2026, 11, 24),
         text="Delivery failed: 550 5.1.1 recipient address rejected (user unknown).",
         proves="Stale data. BGI is asked for a replacement contact, and no signal is claimed."),
]

NAME_A = ["Aster", "Birch", "Cedar", "Delta", "Ember", "Fjord", "Granite", "Harbor", "Iris", "Juniper", "Keystone", "Lantern",
          "Maple", "Nimbus", "Onyx", "Prairie", "Quartz", "Redwood", "Summit", "Tidewater", "Umber", "Vale", "Willow", "Yarrow"]
NAME_B = ["Systems", "Health", "Foods", "Logistics", "Bank", "Labs", "Retail", "Energy", "Media", "Insurance", "Manufacturing", "Telecom"]
INDUSTRY = {"Systems": "Software", "Health": "Healthcare", "Foods": "Food & beverage", "Logistics": "Logistics", "Bank": "Financial services",
            "Labs": "Biotech", "Retail": "Retail", "Energy": "Energy", "Media": "Media", "Insurance": "Insurance",
            "Manufacturing": "Manufacturing", "Telecom": "Telecom"}
FIRST = ["Alex", "Jordan", "Casey", "Riley", "Morgan", "Taylor", "Jamie", "Avery", "Quinn", "Rowan", "Sasha", "Devon", "Kai", "Noor",
         "Mateo", "Ines", "Yusuf", "Mei", "Tariq", "Lucia", "Emeka", "Sofia", "Anders", "Priyanka"]
LAST = ["Rivera", "Kim", "Osei", "Haddad", "Sato", "Jensen", "Moreau", "Silva", "Nguyen", "Kowalski", "Abara", "Fontaine", "Patel",
        "Larsen", "Costa", "Weber", "Ito", "Byrne", "Okoro", "Varga"]
TITLES = ["VP Sales", "Director of RevOps", "Head of Sales Operations", "VP Operations", "CFO", "IT Director", "Director of Enablement",
          "CRO", "Head of Procurement", "VP Marketing"]

REPLY_TEMPLATES = {
    "high_intent": [
        "Good timing. Can we set up a call next week to walk through it?",
        "Let's meet. Can you send a few times for a 30-minute demo?",
        "Please send me the proposal and I'll review it with the team.",
        "Can you show us a demo? I'll bring in our {title2}.",
    ],
    "future_buying": [
        "Not this quarter, but our budget opens in Q1. Reach back out in January.",
        "We're evaluating vendors in March as part of our next planning cycle.",
        "This is on our list for next year once the new budget is approved.",
    ],
    "conditional": [
        "We need to understand pricing first before we take a call.",
        "Only if it supports our existing data warehouse. Does it?",
        "We'd look at it if it integrates with HubSpot.",
    ],
    "negative": [
        "Not a priority for us right now, thanks.",
        "We already have a solution for this.",
        "No need at the moment. Please take me off this sequence.",
    ],
    "product_feedback": [
        "We don't need the coaching module. We need an integration with Zendesk.",
        "Your product doesn't support our approval workflow, which is a blocker.",
    ],
    "insufficient": [
        "Interesting.",
        "Thanks, noted.",
    ],
}
OVERRIDE_REASONS = ["Already engaged via partner", "Contact left the company", "Wrong persona for this deal",
                    "Account in renewal freeze", "Prefer my own messaging"]

# Funnel probabilities per product (proposal: synthetic)
FUNNEL = {
    "account_focus": dict(select=0.72, generate=0.95, approve=0.88, send=0.86, reply=0.36),
    "bgi": dict(select=0.64, generate=0.92, approve=0.85, send=0.83, reply=0.33),
    "gtm_orbit": dict(select=0.80, generate=1.00, approve=0.78, send=0.80, reply=0.35),
    "saleslore": dict(select=0.55, generate=0.90, approve=0.82, send=0.78, reply=0.30),
}
CLASS_WEIGHTS_PULSE = [("high_intent", 0.27), ("future_buying", 0.20), ("conditional", 0.16), ("negative", 0.22),
                       ("product_feedback", 0.07), ("insufficient", 0.08)]
CLASS_WEIGHTS_HOLDOUT = [("high_intent", 0.17), ("future_buying", 0.16), ("conditional", 0.15), ("negative", 0.34),
                         ("product_feedback", 0.06), ("insufficient", 0.12)]


def pick_weighted(pairs):
    r = RNG.random()
    acc = 0.0
    for k, w in pairs:
        acc += w
        if r <= acc:
            return k
    return pairs[-1][0]


# ---------------------------------------------------------------- build dataset
def build():
    sellers = [{"id": sid, "name": n, "role": r, "segment": seg, "email": f"{slug(n).replace('-', '.')}@sellers.example",
                "eligible": True, "manager": "Jordan Blake"} for sid, n, r, seg in SELLERS]

    accounts, contacts = [], []
    # hero accounts first
    for h in HEROES:
        aid = f"A{h['n']:03d}"
        accounts.append({"id": aid, "name": h["account"], "segment": h["seg"], "industry": h["ind"], "owner_id": h["seller"],
                         "domain": f"{slug(h['account'])}.example", "hero": True})
        cname, ctitle = h["contact"]
        contacts.append({"id": f"C{h['n']:03d}", "account_id": aid, "name": cname, "title": ctitle,
                         "email": f"{slug(cname).replace('-', '.')}@{slug(h['account'])}.example",
                         "status": "bounced" if h["channel"] == "bounce" else "active"})
    # bulk accounts
    used = {a["name"] for a in accounts}
    n = 11
    while len(accounts) < 70:
        name = f"{RNG.choice(NAME_A)} {RNG.choice(NAME_B)}"
        if name in used:
            continue
        used.add(name)
        aid = f"A{n:03d}"
        seg = RNG.choice(["Enterprise", "Mid-market", "SMB"])
        owners = [s for s in sellers if s["segment"] == seg]
        accounts.append({"id": aid, "name": name, "segment": seg, "industry": INDUSTRY[name.split()[-1]],
                         "owner_id": RNG.choice(owners)["id"], "domain": f"{slug(name)}.example", "hero": False})
        for j in range(RNG.choice([2, 3, 3, 4])):
            cname = f"{RNG.choice(FIRST)} {RNG.choice(LAST)}"
            contacts.append({"id": f"C{n:03d}{j}", "account_id": aid, "name": cname, "title": RNG.choice(TITLES),
                             "email": f"{slug(cname).replace('-', '.')}@{slug(name)}.example", "status": "active"})
        n += 1

    contacts_by_acct = {}
    for c in contacts:
        contacts_by_acct.setdefault(c["account_id"], []).append(c)
    acct_by_id = {a["id"]: a for a in accounts}

    recs, events, replies, outcomes = [], [], [], []
    ev_n = [0]

    def ev(t, rec, etype, actor_id, actor_type="seller", source="product_ui", meta=None, evidence=None):
        ev_n[0] += 1
        eid = f"E{ev_n[0]:05d}"
        events.append({"id": eid, "ts": t, "product_id": rec["product_id"], "feature_id": rec["feature_id"],
                       "actor_id": actor_id, "actor_type": actor_type, "account_id": rec["account_id"],
                       "contact_id": rec.get("contact_id"), "recommendation_id": rec["id"], "workflow_id": rec["workflow_id"],
                       "event_type": etype, "source": source, "evidence_id": evidence or f"EV-EVT-{ev_n[0]:05d}",
                       "meta": meta or {}})

    # ---- bulk history: 8 weeks
    rec_n = 0
    bulk_accounts = [a for a in accounts if not a["hero"]]
    for week in range(8):
        wk_start = START + timedelta(days=7 * week)
        for s in sellers:
            # adoption ramps over time; some sellers are light users
            base = 3 + (1 if week >= 2 else 0) + (1 if week >= 4 else 0) + (1 if week >= 6 else 0)
            if s["id"] in ("S08", "S12") and week < 5:
                base = RNG.choice([0, 1, 2])
            if s["id"] == "S10":
                base = RNG.choice([0, 1, 1])
            for _ in range(base):
                rec_n += 1
                prod = pick_weighted([("account_focus", 0.24), ("bgi", 0.28), ("gtm_orbit", 0.32), ("saleslore", 0.16)])
                pmeta = next(p for p in PRODUCTS if p["id"] == prod)
                owned = [a for a in bulk_accounts if a["owner_id"] == s["id"]] or bulk_accounts
                acct = RNG.choice(owned)
                contact = RNG.choice(contacts_by_acct[acct["id"]])
                day = wk_start + timedelta(days=RNG.randint(0, 4))
                cohort = "holdout" if RNG.random() < 0.2 else "pulse"
                rec = {"id": f"R{rec_n:04d}", "product_id": prod, "feature_id": RNG.choice(pmeta["features"]),
                       "account_id": acct["id"], "contact_id": contact["id"], "seller_id": s["id"],
                       "workflow_id": f"W{rec_n:04d}", "created_at": ts(day, 8, 30), "cohort": cohort, "hero": False,
                       "summary": summary_for(prod, acct, contact)}
                recs.append(rec)
                f = FUNNEL[prod]
                if cohort == "holdout":
                    # shadow mode: recommendation computed but withheld; seller works the account their own way
                    ev(ts(day, 8, 31), rec, "withheld", "pulse", "system", "pulse_engine")
                    if RNG.random() < 0.55:
                        ev(ts(day, 15, 0), rec, "sent_self_sourced", s["id"], source="email")
                        if RNG.random() < 0.28:
                            add_reply(rec, day, contact, acct, CLASS_WEIGHTS_HOLDOUT, replies, outcomes, events, ev, s)
                    continue
                ev(ts(day, 9, 0), rec, "viewed", s["id"])
                if RNG.random() > f["select"]:
                    if RNG.random() < 0.6:
                        ev(ts(day, 9, 5), rec, "overridden", s["id"], meta={"reason": RNG.choice(OVERRIDE_REASONS)})
                    continue
                ev(ts(day, 9, 10), rec, "selected", s["id"])
                if RNG.random() > f["generate"]:
                    continue
                ev(ts(day, 9, 20), rec, "generated", "pulse", "system", "pulse_engine")
                retention = round(RNG.uniform(0.35, 0.98), 2)
                ev(ts(day, 9, 40), rec, "edited", s["id"], meta={"retention": retention})
                if RNG.random() > f["approve"]:
                    if RNG.random() < 0.5:
                        ev(ts(day, 9, 45), rec, "overridden", s["id"], meta={"reason": RNG.choice(OVERRIDE_REASONS)})
                    continue
                ev(ts(day, 10, 0), rec, "approved", s["id"])
                if RNG.random() > f["send"]:
                    continue  # approved but never sent: generated is not adopted
                ev(ts(day, 11, 0), rec, "sent", s["id"], source="email")
                if RNG.random() < f["reply"]:
                    add_reply(rec, day, contact, acct, CLASS_WEIGHTS_PULSE, replies, outcomes, events, ev, s)

    # ---- hero records: recent, mostly awaiting the seller's decision
    for h in HEROES:
        rec_n += 1
        aid = f"A{h['n']:03d}"
        acct = acct_by_id[aid]
        contact = contacts_by_acct[aid][0]
        prod = "gtm_orbit"
        rec = {"id": f"R{rec_n:04d}", "product_id": prod, "feature_id": "outreach_draft", "account_id": aid,
               "contact_id": contact["id"], "seller_id": h["seller"], "workflow_id": f"W{rec_n:04d}",
               "created_at": ts(date(2026, 11, 18), 8, 30), "cohort": "pulse", "hero": True, "hero_n": h["n"],
               "proves": h["proves"], "summary": summary_for(prod, acct, contact)}
        recs.append(rec)
        d0 = date(2026, 11, 18) if h["n"] != 9 else date(2026, 11, 20)
        # upstream products feed the hero outreach
        ev(ts(d0, 8, 40), rec, "viewed", h["seller"], meta={"upstream": ["account_focus", "bgi", "saleslore"]})
        ev(ts(d0, 8, 45), rec, "selected", h["seller"])
        ev(ts(d0, 9, 0), rec, "generated", "pulse", "system", "pulse_engine")
        ev(ts(d0, 9, 20), rec, "edited", h["seller"], meta={"retention": [0.82, 0.9, 0.74, 0.88, 0.69, 0.8, 0.93, 0.77, 0.85, 0.9][h["n"] - 1]})
        ev(ts(d0, 9, 30), rec, "approved", h["seller"])
        if h.get("stalled"):
            continue
        ev(ts(d0, 10, 0), rec, "sent", h["seller"], source="email")
        if h.get("opens"):
            for k in range(h["opens"]):
                ev(ts(d0 + timedelta(days=k + 1), 14, 0), rec, "opened", contact["id"], "buyer", "email")
            continue
        rid = f"RP{len(replies) + 1:04d}"
        reply = {"id": rid, "recommendation_id": rec["id"], "account_id": aid, "contact_id": contact["id"],
                 "channel": h["channel"], "received_at": ts(h["day"], 16, 5), "text": h["text"],
                 "evidence_id": f"EV-REPLY-{rid}", "hero": True, "label": h.get("label")}
        if h.get("simulated_model_draft"):
            reply["simulated_model_draft"] = h["simulated_model_draft"]
        replies.append(reply)
        etype = "bounced" if h["channel"] == "bounce" else "replied"
        ev(reply["received_at"], rec, etype, contact["id"], "buyer", h["channel"], evidence=reply["evidence_id"])

    events.sort(key=lambda e: (e["ts"], e["id"]))
    return {
        "meta": {"name": "GTM Pulse synthetic demo dataset", "generated_by": "data/generate_data.py",
                 "note": "All companies, people, emails and numbers are fictional."},
        "config": {"demo_today": DEMO_TODAY.isoformat(), "signal_window_days": 21, "review_threshold": 0.6,
                   "stall_days": 7, "nurture_days": 90,
                   "roi_assumptions": {"label": "Proposal: illustrative assumptions to confirm",
                                       "minutes_saved_per_workflow": {"account_focus": 12, "bgi": 18, "gtm_orbit": 25, "saleslore": 15},
                                       "loaded_hourly_cost_usd": 95,
                                       "monthly_costs_usd": {"model_inference": 420, "infrastructure": 150, "integration_amortized": 600, "human_review": 380},
                                       "months_in_window": 2}},
        "products": PRODUCTS, "sellers": sellers, "accounts": accounts, "contacts": contacts,
        "recommendations": recs, "events": events, "replies": replies, "outcomes": outcomes,
    }


def summary_for(prod, acct, contact):
    if prod == "account_focus":
        return f"Prioritize {acct['name']}: hiring surge in {acct['industry'].lower()} ops and contract renewal in 90 days"
    if prod == "bgi":
        return f"Add {contact['name']} ({contact['title']}) to the {acct['name']} buying group"
    if prod == "saleslore":
        return f"Use the top-seller play for {acct['industry'].lower()} with {contact['title']} personas"
    return f"Outreach to {contact['name']} ({contact['title']}) at {acct['name']}"


def add_reply(rec, day, contact, acct, weights, replies, outcomes, events, ev, s):
    cls = pick_weighted(weights)
    text = RNG.choice(REPLY_TEMPLATES[cls]).replace("{title2}", RNG.choice(["CFO", "VP Operations", "CISO", "Head of Procurement"]))
    rday = day + timedelta(days=RNG.randint(1, 6))
    if rday > DEMO_TODAY:
        rday = DEMO_TODAY
    rid = f"RP{len(replies) + 1:04d}"
    reply = {"id": rid, "recommendation_id": rec["id"], "account_id": acct["id"], "contact_id": contact["id"],
             "channel": RNG.choice(["email", "email", "email", "meeting_note"]), "received_at": ts(rday, 15, 20),
             "text": text, "evidence_id": f"EV-REPLY-{rid}", "hero": False, "label": cls}
    replies.append(reply)
    ev(reply["received_at"], rec, "replied", contact["id"], "buyer", reply["channel"], evidence=reply["evidence_id"])
    # seller follow-up and outcomes (CRM)
    if cls in ("high_intent", "future_buying", "conditional") and RNG.random() < 0.85:
        ev(ts(min(rday + timedelta(days=1), DEMO_TODAY), 10, 0), rec, "followed_up", s["id"])
    p_meet = {"high_intent": 0.78, "future_buying": 0.25, "conditional": 0.35}.get(cls, 0.0)
    if RNG.random() < p_meet:
        od = min(rday + timedelta(days=RNG.randint(2, 7)), DEMO_TODAY)
        oid = f"O{len(outcomes) + 1:04d}"
        outcomes.append({"id": oid, "recommendation_id": rec["id"], "account_id": acct["id"], "type": "meeting",
                         "ts": ts(od, 17, 0), "amount_usd": 0, "evidence_id": f"EV-CRM-{oid}"})
        if RNG.random() < (0.5 if cls == "high_intent" else 0.3):
            od2 = min(od + timedelta(days=RNG.randint(3, 10)), DEMO_TODAY)
            oid2 = f"O{len(outcomes) + 1:04d}"
            amt = RNG.choice([24000, 36000, 48000, 60000, 85000, 120000]) * (2 if acct["segment"] == "Enterprise" else 1)
            outcomes.append({"id": oid2, "recommendation_id": rec["id"], "account_id": acct["id"], "type": "opportunity",
                             "ts": ts(od2, 17, 30), "amount_usd": amt, "evidence_id": f"EV-CRM-{oid2}"})


# ---------------------------------------------------------------- writers
def sql_literal(s):
    return "$seed$" + s + "$seed$"


def write_sql(data):
    lines = ["-- GENERATED by data/generate_data.py. Do not edit by hand; re-run the generator.",
             "-- All companies, people and numbers are fictional.", "BEGIN;", "SET search_path TO gtm_pulse;",
             "DELETE FROM inputs;", "DELETE FROM config;"]
    for k, v in data["config"].items():
        lines.append(f"INSERT INTO config (key, value) VALUES ('{k}', {sql_literal(json.dumps(v, sort_keys=True))}::jsonb);")
    kinds = [("product", "products"), ("seller", "sellers"), ("account", "accounts"), ("contact", "contacts"),
             ("recommendation", "recommendations"), ("event", "events"), ("reply", "replies"), ("outcome", "outcomes")]
    for kind, key in kinds:
        rows = data[key]
        for i in range(0, len(rows), 200):
            chunk = rows[i:i + 200]
            vals = ",\n  ".join(
                f"('{kind}', {i + j}, '{r['id']}', {sql_literal(json.dumps(r, sort_keys=True, ensure_ascii=False))}::jsonb)"
                for j, r in enumerate(chunk))
            lines.append(f"INSERT INTO inputs (kind, ord, id, doc) VALUES\n  {vals};")
    lines.append("COMMIT;")
    (ROOT / "postgres" / "03_seed.sql").write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_apex(data):
    def esc(s):
        return s.replace("\\", "\\\\").replace("'", "\\'")
    out = ["// GENERATED by data/generate_data.py. Seeds fictional GTM Pulse demo accounts and contacts.",
           "// Run: sf apex run --file salesforce/seed.apex --target-org <alias>",
           "// Safe to re-run: deletes its own records first (Description starts with 'GTM Pulse demo').",
           "delete [SELECT Id FROM Contact WHERE Description LIKE 'GTM Pulse demo%'];",
           "delete [SELECT Id FROM Account WHERE Description LIKE 'GTM Pulse demo%'];",
           "Map<String, Account> accts = new Map<String, Account>();"]
    for a in data["accounts"]:
        out.append(f"accts.put('{a['id']}', new Account(Name='{esc(a['name'])}', Industry='{esc(a['industry'])}', "
                   f"Website='https://{a['domain']}', Description='GTM Pulse demo {a['id']} | segment {a['segment']}', "
                   f"BillingCountryCode='US', BillingStateCode='CA'));")
    out.append("insert accts.values();")
    out.append("List<Contact> cons = new List<Contact>();")
    for c in data["contacts"]:
        first, last = c["name"].split(" ", 1)
        out.append(f"cons.add(new Contact(FirstName='{esc(first)}', LastName='{esc(last)}', Title='{esc(c['title'])}', "
                   f"Email='{c['email']}', AccountId=accts.get('{c['account_id']}').Id, Description='GTM Pulse demo {c['id']}'));")
    out.append("insert cons;")
    out.append("System.debug('GTM Pulse demo: ' + accts.size() + ' accounts, ' + cons.size() + ' contacts');")
    (ROOT / "salesforce" / "seed.apex").write_text("\n".join(out) + "\n", encoding="utf-8")


def write_checks(data):
    counts = {"product": len(data["products"]), "seller": len(data["sellers"]), "account": len(data["accounts"]),
              "contact": len(data["contacts"]), "recommendation": len(data["recommendations"]), "event": len(data["events"]),
              "reply": len(data["replies"]), "outcome": len(data["outcomes"])}
    rows = ",\n  ".join(f"('{k}', {v})" for k, v in counts.items())
    sql = f"""-- GENERATED by data/generate_data.py. Expected numbers for the seeded demo; every row should say ok.
SET search_path TO gtm_pulse;
WITH expected(kind, n) AS (VALUES
  {rows})
SELECT e.kind, e.n AS expected, count(i.id) AS actual, CASE WHEN count(i.id) = e.n THEN 'ok' ELSE 'MISMATCH' END AS status
FROM expected e LEFT JOIN inputs i ON i.kind = e.kind GROUP BY e.kind, e.n ORDER BY e.kind;

SELECT 'demo_today' AS check, (SELECT demo_today::text FROM v_demo_today) AS actual, '{data["config"]["demo_today"]}' AS expected;
SELECT 'latest run signals' AS check, jsonb_array_length(output->'signals') AS actual FROM v_latest_run;
SELECT 'unsupported claims in governed view' AS check, count(*) AS actual, 0 AS expected
FROM v_governed_signals WHERE field <> 'none' AND (buyer_quote IS NULL OR buyer_quote = '');
"""
    (ROOT / "postgres" / "05_checks.sql").write_text(sql, encoding="utf-8")


def write_sync_sample(data):
    lines = ["-- GENERATED sample: stand-in Salesforce IDs so the sync step works without an org.",
             "-- The real file (06_sync_salesforce.sql) is built by salesforce/build_sync_sql.py from your org export.",
             "BEGIN;", "SET search_path TO gtm_pulse;"]
    for i, a in enumerate(data["accounts"]):
        sfid = f"001DEMO{i + 1:011d}"
        lines.append(f"UPDATE inputs SET doc = jsonb_set(doc, '{{salesforce_id}}', '\"{sfid}\"') WHERE kind = 'account' AND id = '{a['id']}';")
    lines.append("COMMIT;")
    (ROOT / "postgres" / "06_sync_salesforce.sample.sql").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    data = build()
    write_checks(data)
    write_sync_sample(data)
    (ROOT / "data" / "seed.json").write_text(json.dumps(data, indent=1, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")
    write_sql(data)
    write_apex(data)
    print(f"seed.json: {len(data['accounts'])} accounts, {len(data['contacts'])} contacts, "
          f"{len(data['recommendations'])} recommendations, {len(data['events'])} events, "
          f"{len(data['replies'])} replies, {len(data['outcomes'])} outcomes")


if __name__ == "__main__":
    main()
