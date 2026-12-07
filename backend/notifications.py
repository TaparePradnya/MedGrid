import json
import os
import time
import urllib.request
from contextlib import closing
from .store import connect

def reconcile(db,mid):
    events={r[0] for r in db.execute("select event from delivery_events where provider_id=?",(mid,))}
    state="delivered" if "delivered" in events else "failed" if events.intersection({"hard_bounce","blocked","invalid","error"}) else "accepted"
    db.execute("update emails set status=? where provider_id=?",(state,mid))
    db.execute("update alerts set delivery=? where id in (select id from outbox where provider_id=?)",(state,mid))

def deliver():
    if not os.getenv("BREVO_API_KEY"): return False
    with closing(connect()) as db, db:
        db.execute("begin immediate")
        row=db.execute("select a.*,o.attempts from outbox o join alerts a on a.id=o.id where a.delivery='queued' and o.next_attempt<=? order by a.id limit 1",(time.time(),)).fetchone()
        if not row:
            from .communication import live_mail
            if not live_mail(): return False
            mail=db.execute("select * from emails where status='queued' and next_attempt<=? order by created_at,id limit 1",(time.time(),)).fetchone()
            if not mail: return False
            body={"sender":{"email":os.environ["BREVO_SENDER"]},"to":[{"email":mail["recipient"]}],"subject":mail["subject"],"textContent":mail["message"]}
            try:
                mid=send(body)
                db.execute("update emails set provider_id=? where id=?",(mid,mail["id"]))
                reconcile(db,mid)
            except (OSError,ValueError,KeyError):
                attempts=mail["attempts"]+1
                db.execute("update emails set attempts=?,next_attempt=?,status=? where id=?",(attempts,time.time()+10*2**attempts,"failed" if attempts>=5 else "queued",mail["id"]))
            return True
        key=row["id"]
        try:
            body={"templateId":int(os.environ["BREVO_TEMPLATE_ID"]),"to":[{"email":os.environ["BREVO_RECIPIENT_"+row["facility_id"]]}],"params":{"facility":row["facility_id"],"medicine":row["medicine_id"],"message":row["message"]}}
            mid=send(body)
            db.execute("update outbox set provider_id=? where id=?",(mid,key))
            reconcile(db,mid)
        except (OSError,ValueError,KeyError):
            attempts=row["attempts"]+1
            db.execute("update outbox set attempts=?,next_attempt=? where id=?",(attempts,time.time()+2**attempts*10,key))
            if attempts>=5: db.execute("update alerts set delivery='failed' where id=?",(key,))
        return True

def send(body):
    request=urllib.request.Request("https://api.brevo.com/v3/smtp/email",data=json.dumps(body).encode(),headers={"api-key":os.environ["BREVO_API_KEY"],"Content-Type":"application/json"})
    with urllib.request.urlopen(request,timeout=8) as res: mid=json.load(res)["messageId"]
    return mid
