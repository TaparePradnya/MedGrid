"""Private simulation store. Callers own the surrounding transaction."""
import csv
import os
import sqlite3
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
def uid(): return str(uuid4())

def connect():
    if os.getenv("DATABASE_URL"):
        from .postgres import Database
        return Database(os.environ["DATABASE_URL"])
    db = sqlite3.connect(os.getenv("MEDGRID_DB", str(ROOT / "medgrid.sqlite3")), timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("pragma foreign_keys=on")
    return db

SCHEMA = """
create table if not exists facilities(id text primary key,name text);
create table if not exists medicines(id text primary key,name text);
create table if not exists membership(actor text, facility_id text references facilities,role text,primary key(actor,facility_id));
create table if not exists history(facility_id text,medicine_id text,date text,requested_qty int,dispensed_qty int,closing_stock int,received_qty int,primary key(facility_id,medicine_id,date));
create table if not exists demand(facility_id text,medicine_id text,day int,qty real,primary key(facility_id,medicine_id,day));
create table if not exists batches(id text primary key,medicine_id text references medicines,expiry_on text,lot text);
create table if not exists inventory(facility_id text references facilities,batch_id text references batches,physical int check(physical>=0),reserved int default 0 check(reserved>=0),quarantined int default 0 check(quarantined>=0),primary key(facility_id,batch_id),check(physical>=reserved+quarantined));
create table if not exists transfers(id text primary key,donor text,receiver text,batch_id text,quantity int,state text,revision int,donor_ok int default 0,receiver_ok int default 0,received int default 0);
create table if not exists ledger(id text primary key,facility_id text,batch_id text,delta int,reason text,actor text,created_at text default current_timestamp);
create table if not exists audit(id text primary key,facility_id text,actor text,action text,entity_id text,created_at text default current_timestamp);
create table if not exists commands(actor text,key text,digest text,result text,primary key(actor,key));
create table if not exists jobs(id text primary key,actor text,kind text,body text,status text,result text,created_at text default current_timestamp);
create table if not exists alerts(id text primary key,facility_id text,medicine_id text,message text,status text,delivery text);
create table if not exists emails(id text primary key,actor text,facility_id text references facilities,recipient text,subject text,message text,status text,provider_id text unique,attempts int default 0,next_attempt real default 0,created_at text default current_timestamp);
create table if not exists outbox(id text primary key references alerts,attempts int default 0,next_attempt real default 0,provider_id text unique);
create table if not exists delivery_events(id text primary key,provider_id text,event text);
create table if not exists purchases(id text primary key,facility_id text,medicine_id text,quantity int,status text,revision int);
"""
def init():
    db = connect()
    try:
        db.executescript(SCHEMA)
        db.execute("begin immediate")
        if db.execute("select 1 from history limit 1").fetchone(): return
        with (ROOT/"consumption.csv").open() as f:
            records = list(csv.DictReader(f))
        with (ROOT/"predictions.csv").open() as f:
            predictions = list(csv.DictReader(f))
        latest = max(r["date"] for r in records)
        for i, ident in enumerate(sorted({r["facility_id"] for r in records})):
            db.execute("insert into facilities values(?,?)",(ident,["Central","North","East","South","West"][i]+" Medical Centre"))
        db.executemany("insert into medicines values(?,?)",[(m,"Medicine "+m[1:]) for m in sorted({r["medicine_id"] for r in records})])
        db.executemany("insert into history values(?,?,?,?,?,?,?)",[(r["facility_id"],r["medicine_id"],r["date"],r["requested_qty"],r["dispensed_qty"],r["closing_stock"],r["received_qty"]) for r in records])
        for i,r in enumerate(r for r in records if r["date"]==latest):
            batch=uid()
            expiry=date.fromisoformat(latest)+timedelta(days=4 if i%13==0 else 180)
            db.execute("insert into batches values(?,?,?,?)",(batch,r["medicine_id"],expiry.isoformat(),f"MG-{i+1001}"))
            db.execute("insert into inventory(facility_id,batch_id,physical) values(?,?,?)",(r["facility_id"],batch,r["closing_stock"]))
        for r in predictions:
            day=(date.fromisoformat(r["forecast_date"])-date.fromisoformat(latest)).days
            db.execute("insert into demand values(?,?,?,?)",(r["facility_id"],r["medicine_id"],day,r["predicted_demand"]))
        plan(db)
        db.commit()
    finally: db.close()

def balances(db):
    return [dict(r) for r in db.execute("select i.*,b.medicine_id,b.lot,b.expiry_on,physical-reserved-quarantined available from inventory i join batches b on b.id=i.batch_id order by expiry_on,lot")]

def project(db,horizon=14,multiplier=1):
    cutoff=date.fromisoformat(db.execute("select max(date) from history").fetchone()[0])
    stocks=defaultdict(list)
    for r in balances(db): stocks[r["facility_id"],r["medicine_id"]].append(r)
    demands=defaultdict(list)
    for f,m,day,q in db.execute("select * from demand order by day"): demands[f,m].append(q)
    result=[]
    for (f,m),curve in demands.items():
        lots=stocks[f,m]
        days=[]; waste=[]
        current=sum(r["available"] for r in lots if r["expiry_on"]>cutoff.isoformat())
        for i in range(horizon):
            when=(cutoff+timedelta(days=i+1)).isoformat()
            q=(curve[i] if i<len(curve) else sum(curve[-7:])/len(curve[-7:]))*multiplier
            remaining=q
            for r in lots:
                if r["expiry_on"]<=when and r["available"]>0:
                    waste.append(dict(batch_id=r["batch_id"],lot=r["lot"],expiry_on=r["expiry_on"],expected_expired_units=round(r["available"],2)))
                    r["available"]=0
                used=min(remaining,r["available"])
                r["available"]-=used
                remaining-=used
            days.append(dict(forecast_date=when,predicted_demand=round(q,2),projected_stock=round(sum(r["available"] for r in lots),2),projected_unmet_demand=round(remaining,2),stockout_predicted=remaining>0.00001))
        result.append(dict(facility_id=f,medicine_id=m,current_stock=current,first_shortage_on=next((d["forecast_date"] for d in days if d["stockout_predicted"]),None),unmet_units=round(sum(d["projected_unmet_demand"] for d in days),2),items=days,waste=waste,as_of_date=cutoff.isoformat(),stockout_probability=None,model_version="lightgbm-v1 + trailing-week extension",stale=date.today()>cutoff+timedelta(days=1),assumptions=["No confirmed inbound receipts","FEFO; expiry date excluded","Beyond supplied forecast, repeat final seven-day mean"]))
    return result

def plan(db):
    import math
    curves=project(db)
    available={(r["facility_id"],r["medicine_id"]):int(r["items"][-1]["projected_stock"]*0.8) for r in curves}
    lots=balances(db)
    for r in curves:
        need=math.ceil(r["unmet_units"])
        if not need: continue
        f,m=r["facility_id"],r["medicine_id"]
        risk_id=f+"-"+m
        db.execute("insert or ignore into alerts values(?,?,?,?,?,?)",(risk_id,f,m,"Projected shortage on "+r["first_shortage_on"],"open","local_only"))
        if os.getenv("BREVO_API_KEY") and os.getenv("BREVO_RECIPIENT_"+f):
            db.execute("insert or ignore into outbox(id) values(?)",(risk_id,))
            db.execute("update alerts set delivery='queued' where id=? and delivery='local_only'",(risk_id,))
        for lot in lots:
            key=lot["facility_id"],m
            if lot["medicine_id"]!=m or key[0]==f or lot["expiry_on"]<=r["items"][-1]["forecast_date"]: continue
            qty=min(available[key],lot["available"],need)
            if qty<=0: continue
            ident=risk_id+"-"+lot["batch_id"]
            existing=db.execute("select state,quantity from transfers where id=?",(ident,)).fetchone()
            if not existing:
                db.execute("insert into transfers(id,donor,receiver,batch_id,quantity,state,revision) values(?,?,?,?,?,'PROPOSED',1)",(ident,key[0],f,lot["batch_id"],qty))
            elif existing["state"] not in ("PROPOSED","PENDING_APPROVAL","APPROVED_AND_RESERVED","DISPATCHED"): continue
            else: qty=min(need,existing["quantity"])
            available[key]-=qty
            lot["available"]-=qty
            need-=qty
            if not need: break
        if need:
            db.execute("insert or ignore into purchases values(?,?,?,?,'pending',1)",(risk_id,f,m,math.ceil(need/10)*10))
