import csv
import io
import json
import time
from contextlib import closing
from .store import connect, init, plan, project, uid

def once():
    with closing(connect()) as db, db:
        db.execute("begin immediate")
        job=db.execute("select * from jobs where status='queued' order by created_at,id limit 1").fetchone()
        if not job: return False
        b=json.loads(job["body"])
        db.execute("savepoint work")
        try:
            if job["kind"]=="imports":
                reader=csv.DictReader(io.StringIO(b["csv"]))
                if reader.fieldnames!=["batch_id","quantity","reason"]: raise ValueError("Expected batch_id,quantity,reason columns.")
                count=0
                for line,r in enumerate(reader,2):
                    n=int(r["quantity"])
                    if not 1<=n<=1000000 or not r["reason"].strip(): raise ValueError(f"Invalid quantity or reason at row {line}.")
                    cur=db.execute("update inventory set physical=physical+? where facility_id=? and batch_id=?",(n,b["facility_id"],r["batch_id"]))
                    if not cur.rowcount: raise ValueError(f"Unknown batch at row {line}.")
                    db.execute("insert into ledger(id,facility_id,batch_id,delta,reason,actor) values(?,?,?,?,?,?)",(uid(),b["facility_id"],r["batch_id"],n,r["reason"],job["actor"]))
                    count+=1
                if not count: raise ValueError("Empty import.")
                result={"imported_rows":count}
            elif job["kind"]=="optimization-runs":
                plan(db); result={"proposals":db.execute("select count(*) from transfers").fetchone()[0]}
            else:
                def curves(multiplier):
                    return [r for r in project(db,b.get("horizon",14),multiplier) if r["facility_id"] in b["scope"]]
                base=curves(1)
                if job["kind"]=="simulations":
                    def summary(rs): return {"unmet_units":round(sum(r["unmet_units"] for r in rs),2),"series_at_risk":sum(bool(r["first_shortage_on"]) for r in rs)}
                    result={"baseline":summary(base),"alternative":summary(curves(b.get("demand_multiplier",1))),"assumptions":"Same opening balances, deterministic demand scaling; no inbound receipts.","demand_multiplier":b.get("demand_multiplier",1)}
                else: result={"forecasts":base}
            status="completed"
            for facility in b["scope"]:
                db.execute("insert into audit(id,facility_id,actor,action,entity_id) values(?,?,?,?,?)",(uid(),facility,job["actor"],job["kind"],job["id"]))
        except Exception as exc:
            db.execute("rollback to work"); result={"error":str(exc) if isinstance(exc,ValueError) else "Job validation or processing failed."}; status="failed"
        db.execute("update jobs set status=?,result=? where id=?",(status,json.dumps(result),job["id"]))
        return True

if __name__=="__main__":
    init()
    while True:
        if not once():
            from .notifications import deliver
            if not deliver(): time.sleep(.5)
