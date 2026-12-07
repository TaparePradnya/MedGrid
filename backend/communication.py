import os
import re
from .store import balances, project, uid


def live_mail():
    return os.getenv("MEDGRID_DEMO") != "1" and bool(os.getenv("BREVO_API_KEY") and os.getenv("BREVO_SENDER"))


def compose(db, actor, facility, body):
    recipient, subject, message = [str(body.get(k) or "").strip() for k in ("recipient", "subject", "message")]
    if len(recipient) > 254 or not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", recipient):
        raise ValueError("Enter a valid recipient email address.")
    if not subject or len(subject) > 180 or "\n" in subject or "\r" in subject:
        raise ValueError("Enter a single-line subject up to 180 characters.")
    if not 1 <= len(message) <= 5000:
        raise ValueError("Enter a message between 1 and 5,000 characters.")
    ident = uid()
    status = "queued" if live_mail() else "simulated"
    db.execute("insert into emails(id,actor,facility_id,recipient,subject,message,status) values(?,?,?,?,?,?,?)",
               (ident, actor, facility, recipient, subject, message, status))
    return {"id": ident, "status": status}


def answer(db, scope, question):
    match = re.search(r"\bM\d{3}\b", question, re.I)
    medicine = match.group().upper() if match else None
    def allowed(row): return row["facility_id"] in scope and (not medicine or row["medicine_id"] == medicine)
    query = question.lower()
    if any(word in query for word in ("shortage", "forecast", "stockout", "expire", "expiry", "expiring", "demand")):
        series = [r for r in project(db) if allowed(r)]
        if not series: return "No matching forecast is available.", "Forecasts"
        if any(word in query for word in ("expire", "expiry", "expiring")):
            lots = sorted([(w["expiry_on"], r["facility_id"], r["medicine_id"], w["lot"], w["expected_expired_units"]) for r in series for w in r["waste"]])
            lines = [f"{f} · {m} · {lot}: {n:g} units projected to expire on {day}." for day,f,m,lot,n in lots[:5]]
            return "\n".join([f"{len(lots)} batches have projected waste in the 14-day forecast.", *lines]), "Expiry watch"
        risks = sorted((r for r in series if r["first_shortage_on"]), key=lambda r:r["first_shortage_on"])
        lines = [f'{r["facility_id"]} · {r["medicine_id"]}: first shortage {r["first_shortage_on"]}, {r["unmet_units"]:g} unmet units over 14 days.' for r in risks[:5]]
        return "\n".join([f'{len(risks)} of {len(series)} medicine series show a projected shortage. Snapshot: {series[0]["as_of_date"]}.', *lines]), "Forecasts"
    if any(word in query for word in ("stock", "inventory", "available", "units", "balance")):
        inventory = [r for r in balances(db) if allowed(r)]
        return f'{sum(r["available"] for r in inventory):,} available units across {len(inventory)} matching batch balances. Reserved and quarantined units are excluded.', "Inventory"
    if "transfer" in query:
        counts = {}
        for r in db.execute("select t.donor,t.receiver,t.state,b.medicine_id from transfers t join batches b on b.id=t.batch_id"):
            if scope.intersection((r["donor"], r["receiver"])) and (not medicine or medicine==r["medicine_id"]):
                counts[r["state"]] = counts.get(r["state"], 0) + 1
        return ("Transfer counts by state:\n"+"\n".join(f"{k}: {v}" for k,v in counts.items()) if counts else "No matching transfers."), "Transfers"
    return "I can look up available inventory, forecast shortages, expiring batches and transfer status. Include a medicine ID such as M001 to narrow the answer.", None
