import hashlib
import json
import os
from contextlib import asynccontextmanager, closing
from functools import lru_cache
from typing import Literal

import jwt
from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from .store import balances, connect, init, project, uid

@asynccontextmanager
async def lifespan(app):
    init()
    yield

app=FastAPI(title="MedGrid simulation API",version="1.0",lifespan=lifespan)
app.add_middleware(CORSMiddleware,allow_origins=[os.getenv("FRONTEND_ORIGIN","http://localhost:3000")],allow_headers=["Authorization","Content-Type","Idempotency-Key"],allow_methods=["GET","POST"])

@app.middleware("http")
async def private(request,call_next):
    response=await call_next(request)
    response.headers["Cache-Control"]="private, no-store"
    return response

@app.exception_handler(HTTPException)
async def error(request,exc):
    return JSONResponse({"error":{"code":{401:"UNAUTHENTICATED",403:"FORBIDDEN",404:"NOT_FOUND",409:"CONFLICT",422:"INVALID"}.get(exc.status_code,"ERROR"),"message":exc.detail,"request_id":uid()}},status_code=exc.status_code)

def fail(code,message): raise HTTPException(code,message)

@lru_cache
def jwks(issuer): return jwt.PyJWKClient(issuer+"/.well-known/jwks.json")

def identity(authorization:str=Header("")):
    if not authorization.startswith("Bearer "): fail(401,"Sign in to continue.")
    token=authorization[7:]
    with closing(connect()) as db:
        facilities=[r[0] for r in db.execute("select id from facilities")]
        if os.getenv("MEDGRID_DEMO")=="1" and token.startswith("demo-"):
            persona=token[5:]
            if persona=="network": return token,{f:"network_admin" for f in facilities}
            if persona in facilities: return token,{persona:"facility_admin"}
            fail(401,"Unknown simulation persona.")
        issuer=os.getenv("SUPABASE_URL","").rstrip("/")+"/auth/v1"
        if not issuer.startswith("https://"): fail(401,"Authentication is not configured.")
        try:
            user=jwt.decode(token,jwks(issuer).get_signing_key_from_jwt(token).key,algorithms=["ES256","RS256"],issuer=issuer,audience="authenticated",options={"require":["sub","exp"]})["sub"]
        except jwt.PyJWTError: fail(401,"Invalid or expired session.")
        roles=dict(db.execute("select facility_id,role from membership where actor=?",(user,)))
        if not roles: fail(403,"No facility membership.")
        return user,roles

@app.get("/health")
def health(): return {"status":"ok"}

@app.get("/v1/me")
def me(user=Depends(identity)): return {"user_id":user[0],"memberships":user[1]}

def scoped(user,f):
    if f and f not in user[1]: fail(404,"Facility unavailable.")
    return {f} if f else set(user[1])

def require(user,f,*roles):
    scoped(user,f)
    if user[1].get(f) not in roles: fail(403,"This role cannot perform that action.")

def rows(db,table): return [dict(r) for r in db.execute("select * from "+table)]

def get_transfer(db,ident,user):
    row=db.execute("select t.*,b.medicine_id,b.lot,b.expiry_on from transfers t join batches b on b.id=t.batch_id where t.id=?",(ident,)).fetchone()
    if not row or not ({row["donor"],row["receiver"]}&set(user[1])): fail(404,"Proposal unavailable.")
    return dict(row)

@app.get("/v1/transfers/{ident}")
def transfer(ident:str,user=Depends(identity)):
    with closing(connect()) as db: return get_transfer(db,ident,user)

@app.get("/v1/jobs/{ident}")
@app.get("/v1/simulations/{ident}")
def job(ident:str,user=Depends(identity)):
    with closing(connect()) as db:
        r=db.execute("select * from jobs where id=? and actor=?",(ident,user[0])).fetchone()
        if not r or not set(json.loads(r["body"])["scope"]).issubset(user[1]): fail(404,"Job unavailable.")
        return {"job_id":ident,"status":r["status"],"result_id":ident if r["status"]=="completed" else None,"result":json.loads(r["result"] or "null")}

@app.get("/v1/risks/{kind}")
def risks(kind:Literal["stockout","expiry"],facility_id:str="",horizon:int=Query(14,ge=1,le=30),limit:int=Query(50,ge=1,le=100),cursor:int=Query(0,ge=0),medicine_id:str="",expiry_before:str="",user=Depends(identity)):
    scope=scoped(user,facility_id)
    if horizon not in (7,14,30): fail(422,"Invalid horizon.")
    with closing(connect()) as db:
        data=risk_rows(project(db,horizon),scope,kind)
    return page([r for r in data if (not medicine_id or r["medicine_id"]==medicine_id) and (not expiry_before or r.get("expiry_on","")<expiry_before)],cursor,limit)

def risk_rows(curves,scope,kind):
    data=[]
    for r in curves:
        if r["facility_id"] not in scope: continue
        base={k:r[k] for k in ("facility_id","medicine_id")}
        if kind=="expiry": data.extend(base|w for w in r["waste"])
        elif r["first_shortage_on"]: data.append(base|{k:r[k] for k in ("first_shortage_on","unmet_units","current_stock")})
    return sorted(data,key=lambda r:r.get("first_shortage_on",r.get("expiry_on","")))

def page(data,start,limit): return {"items":data[start:start+limit],"next_cursor":start+limit if start+limit<len(data) else None}

@app.get("/v1/emails")
def emails(facility_id:str="",user=Depends(identity)):
    from .communication import live_mail
    scope=scoped(user,facility_id)
    with closing(connect()) as db:
        data=db.execute("select id,facility_id,recipient,subject,status,created_at from emails where actor=? and facility_id in ("+",".join("?" for _ in scope)+") order by created_at desc,id desc limit 50",[user[0],*scope])
        return {"items":list(map(dict,data)),"live":live_mail()}

@app.post("/v1/assistant/chat")
def chat(b:dict=Body(...),user=Depends(identity)):
    from .communication import answer
    scope=scoped(user,b.get("facility_id",""))
    question=b.get("question")
    if not isinstance(question,str) or not 1<=len(question.strip())<=1000: fail(422,"Enter a question up to 1,000 characters.")
    with closing(connect()) as db:
        reply,source=answer(db,scope,question)
        return {"reply":reply,"source":source}

@app.get("/v1/{resource}")
def read(resource:Literal["dashboard","facilities","medicines","inventory","forecasts","consumption","transfers","procurement","alerts","audit"],facility_id:str="",medicine_id:str="",horizon:int=14,limit:int=Query(50,ge=1,le=100),cursor:int=Query(0,ge=0),run_id:str="",q:str="",state:str="",status:str="",expiry_before:str="",from_date:str=Query("",alias="from"),to_date:str=Query("",alias="to"),user=Depends(identity)):
    scope=scoped(user,facility_id)
    if horizon not in (7,14,30): fail(422,"Choose 7, 14 or 30 days.")
    with closing(connect()) as db:
        if resource in ("dashboard","forecasts"):
            if run_id and resource=="forecasts":
                run=db.execute("select result from jobs where id=? and actor=? and kind='forecast-runs' and status='completed'",(run_id,user[0])).fetchone()
                if not run: fail(404,"Completed forecast run unavailable.")
                curves=[r for r in json.loads(run[0])["forecasts"] if r["facility_id"] in scope]
            else: curves=[r for r in project(db,horizon) if r["facility_id"] in scope]
            if resource=="forecasts":
                matches=[r for r in curves if not medicine_id or r["medicine_id"]==medicine_id]
                if not matches: fail(404,"No forecast for this selection.")
                return matches[0]
            risks=risk_rows(curves,scope,"stockout")
            return dict(facilities=len(scope),units=sum(r["current_stock"] for r in curves),at_risk=len(risks),expiring=len(risk_rows(curves,scope,"expiry")),items=risks[:10],as_of_date=curves[0]["as_of_date"] if curves else None)
        if resource=="consumption":
            ids=sorted(scope)
            sql="select * from history where facility_id in ("+",".join("?" for _ in ids)+")"
            params=list(ids)
            for value,clause in [(medicine_id,"medicine_id=?"),(from_date,"date>=?"),(to_date,"date<=?")]:
                if value: sql+=" and "+clause; params.append(value)
            rs=db.execute(sql+" order by date desc,facility_id,medicine_id limit ? offset ?",[*params,limit+1,cursor])
            data=list(map(dict,rs))
            return {"items":data[:limit],"next_cursor":cursor+limit if len(data)>limit else None}
        if resource=="inventory": data=balances(db)
        elif resource=="transfers":
            data=[dict(r) for r in db.execute("select t.*,b.medicine_id,b.lot from transfers t join batches b on b.id=t.batch_id")]
            data=[r for r in data if {r["donor"],r["receiver"]}&scope]
        elif resource=="audit":
            scope={f for f in scope if user[1][f] in ("auditor","network_admin","facility_admin")}
            if not scope: fail(403,"Audit access required.")
            data=list(reversed(rows(db,"audit")))
        else: data=rows(db,"purchases" if resource=="procurement" else resource)
        data=[r for r in data if ("facility_id" not in r or r["facility_id"] in scope) and (resource!="facilities" or r["id"] in scope) and (not medicine_id or r.get("medicine_id")==medicine_id) and (not q or q.lower() in str(r).lower()) and (not state or r.get("state")==state) and (not status or r.get("status")==status) and (not expiry_before or r.get("expiry_on","")<expiry_before)]
        return page(data,cursor,limit)

def integer(b,key,min_value=1):
    n=b.get(key)
    if type(n)!=int or n<min_value: fail(422,"Invalid "+key)
    return n

def record(db,user,f,action,entity):
    db.execute("insert into audit(id,facility_id,actor,action,entity_id) values(?,?,?,?,?)",(uid(),f,user[0],action,entity))

def movement(db,user,f,batch,delta,reason):
    db.execute("update inventory set physical=physical+? where facility_id=? and batch_id=?",(delta,f,batch))
    db.execute("insert into ledger(id,facility_id,batch_id,delta,reason,actor) values(?,?,?,?,?,?)",(uid(),f,batch,delta,reason,user[0]))

def workflow(db,user,ident,action,b):
    t=get_transfer(db,ident,user)
    f=b.get("facility_id") or next(iter(user[1]))
    donor,receiver=t["donor"],t["receiver"]
    if f not in (donor,receiver): fail(403,"Choose a participating facility.")
    roles=("facility_admin","network_admin") if action in ("approve","reject","cancel") else ("facility_admin","logistics")
    require(user,f,*(("facility_admin",) if action=="approve" else roles))
    if t["revision"]!=integer(b,"expected_revision"): fail(409,"Proposal revision changed.")
    qty=t["quantity"]; batch=t["batch_id"]; state=t["state"]
    pending=state in ("PROPOSED","PENDING_APPROVAL")
    def validate_stock(reserved):
        projections=project(db)
        recipient=next(r for r in projections if r["facility_id"]==receiver and r["medicine_id"]==t["medicine_id"])
        import math
        if qty>math.ceil(recipient["unmet_units"]): fail(409,"Recipient demand has changed.")
        curve=next(r for r in projections if r["facility_id"]==donor and r["medicine_id"]==t["medicine_id"])
        if t["expiry_on"]<=curve["items"][-1]["forecast_date"] or curve["unmet_units"] or (not reserved and qty>int(curve["items"][-1]["projected_stock"]*.8)): fail(409,"Donor reserve or shelf-life constraint changed.")
    if action=="approve" and pending:
        side="donor_ok" if f==donor else "receiver_ok"
        if t[side]: fail(409,"Facility already approved.")
        db.execute(f"update transfers set {side}=1 where id=?",(ident,))
        state="PENDING_APPROVAL"
        if t["receiver_ok" if f==donor else "donor_ok"]:
            validate_stock(False)
            cur=db.execute("update inventory set reserved=reserved+? where facility_id=? and batch_id=? and physical-reserved-quarantined>=?",(qty,donor,batch,qty))
            if not cur.rowcount: fail(409,"Insufficient available stock.")
            state="APPROVED_AND_RESERVED"
    elif action in ("reject","cancel") and (pending or (action=="cancel" and state=="APPROVED_AND_RESERVED")):
        if not str(b.get("reason","")).strip(): fail(422,"Provide a reason.")
        if state=="APPROVED_AND_RESERVED": db.execute("update inventory set reserved=reserved-? where facility_id=? and batch_id=?",(qty,donor,batch))
        state="REJECTED" if action=="reject" else "CANCELLED"
    elif action=="dispatch" and state=="APPROVED_AND_RESERVED" and f==donor:
        validate_stock(True)
        db.execute("update inventory set reserved=reserved-? where facility_id=? and batch_id=?",(qty,f,batch))
        movement(db,user,f,batch,-qty,"Dispatch "+ident)
        state="DISPATCHED"
    elif action=="receive" and state=="DISPATCHED" and f==receiver:
        n=integer(b,"quantity")
        if n>qty-t["received"]: fail(422,"Receipt exceeds outstanding quantity.")
        db.execute("insert or ignore into inventory(facility_id,batch_id,physical) values(?,?,0)",(f,batch))
        movement(db,user,f,batch,n,"Receipt "+ident)
        db.execute("update transfers set received=received+? where id=?",(n,ident))
        state="RECEIVED" if n+t["received"]==qty else state
    elif action=="complete" and state=="RECEIVED" and f==receiver: state="COMPLETED"
    else: fail(409,"Action unavailable for this facility or proposal state.")
    db.execute("update transfers set state=?,revision=revision+1 where id=?",(state,ident))
    for site in (donor,receiver): record(db,user,site,action,ident)
    return get_transfer(db,ident,user)

@app.post("/v1/webhooks/brevo")
def webhook(b:dict=Body(...),authorization:str=Header("")):
    import secrets
    secret=os.getenv("BREVO_WEBHOOK_SECRET")
    if not secret or not secrets.compare_digest(authorization,"Bearer "+secret): fail(401,"Invalid webhook credentials.")
    from .notifications import reconcile
    mid=b.get("message-id"); event=b.get("event")
    if not isinstance(mid,str) or not isinstance(event,str): fail(422,"Missing delivery event fields.")
    with closing(connect()) as db, db:
        db.execute("begin immediate")
        db.execute("insert or ignore into delivery_events values(?,?,?)",(hashlib.sha256((mid+":"+event).encode()).hexdigest(),mid,event))
        reconcile(db,mid)
    return {"received":True}

@app.post("/v1/{path:path}")
def command(path:str,b:dict=Body(...),key:str=Header("",alias="Idempotency-Key"),user=Depends(identity)):
    if not key or len(key)>200: fail(422,"Supply an Idempotency-Key.")
    digest=hashlib.sha256(json.dumps([path,b],sort_keys=True).encode()).hexdigest()
    with closing(connect()) as db, db:
        db.execute("begin immediate")
        replay=db.execute("select digest,result from commands where actor=? and key=?",(user[0],key)).fetchone()
        if replay:
            if replay[0]!=digest: fail(409,"Key already used with a different request.")
            code,data=json.loads(replay[1])
            return JSONResponse(data,status_code=code)
        p=path.split("/"); f=b.get("facility_id",""); code=200
        if len(p)==3 and p[0]=="transfers": data=workflow(db,user,p[1],p[2],b)
        elif path=="emails":
            from .communication import compose
            require(user,f,"facility_admin","network_admin","pharmacist","procurement","logistics")
            try: data=compose(db,user[0],f,b)
            except ValueError as exc: fail(422,str(exc))
            record(db,user,f,"email_"+data["status"],data["id"])
            code=201
        elif path=="inventory/movements":
            require(user,f,"pharmacist","network_admin","facility_admin")
            n=integer(b,"quantity"); batch=b.get("batch_id"); reason=b.get("reason")
            if b.get("type") not in ("issue","receipt") or not isinstance(reason,str) or not reason.strip(): fail(422,"Provide a movement type and reason.")
            row=db.execute("select physical-reserved-quarantined from inventory where facility_id=? and batch_id=?",(f,batch)).fetchone()
            if not row: fail(404,"Batch unavailable.")
            if b["type"]=="issue" and n>row[0]: fail(409,"Insufficient available stock.")
            movement(db,user,f,batch,n if b["type"]=="receipt" else -n,reason)
            record(db,user,f,"movement",batch)
            code,data=201,{"batch_id":batch,"quantity":n}
        elif len(p)==3 and (p[0],p[2]) in (("alerts","acknowledge"),("procurement","review")):
            table="alerts" if p[0]=="alerts" else "purchases"
            row=db.execute("select * from "+table+" where id=?",(p[1],)).fetchone()
            if not row: fail(404,"Record unavailable.")
            f=row["facility_id"]; scoped(user,f)
            if table=="purchases":
                require(user,f,"procurement","network_admin")
                if integer(b,"expected_revision")!=row["revision"] or row["status"]!="pending": fail(409,"Recommendation changed.")
                if b.get("decision") not in ("approve","reject") or not b.get("reason"): fail(422,"Decision and reason required.")
                status=b["decision"]
                db.execute("update purchases set status=?,revision=revision+1 where id=?",(status,p[1]))
            else:
                status="acknowledged"
                db.execute("update alerts set status=? where id=?",(status,p[1]))
            record(db,user,f,status,p[1]); data={"status":status}
        elif path in ("simulations","forecast-runs","optimization-runs","imports"):
            scope=scoped(user,f)
            for site in scope: require(user,site,*({"optimization-runs":["network_admin"],"imports":["facility_admin","pharmacist","network_admin"],"forecast-runs":["facility_admin","network_admin"],"simulations":["facility_admin","network_admin","auditor"]}[path]))
            if path=="optimization-runs" and scope!=set(r[0] for r in db.execute("select id from facilities")): fail(403,"Network-wide scope required.")
            if b.get("horizon",14) not in (7,14,30): fail(422,"Invalid horizon.")
            multiplier=b.get("demand_multiplier",1)
            if type(multiplier) not in (int,float) or not 0.25<=multiplier<=4: fail(422,"Demand multiplier must be between 0.25 and 4.")
            if path=="imports" and (not f or not isinstance(b.get("csv"),str) or len(b["csv"])>500000): fail(422,"Facility and CSV up to 500 KB required.")
            ident=uid(); payload=b|{"scope":sorted(scope)}
            db.execute("insert into jobs(id,actor,kind,body,status,result) values(?,?,?,?,'queued',null)",(ident,user[0],path,json.dumps(payload)))
            code,data=202,{"job_id":ident,"status":"queued"}
        else: fail(404,"Unknown command.")
        db.execute("insert into commands values(?,?,?,?)",(user[0],key,digest,json.dumps([code,data])))
        return JSONResponse(data,status_code=code)
