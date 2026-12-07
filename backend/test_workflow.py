import os
import tempfile
import unittest
from contextlib import closing
from unittest.mock import patch
from uuid import uuid4
from fastapi.testclient import TestClient
from .api import app
from .store import connect
from .worker import once

class Workflow(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{"MEDGRID_DB":self.temp.name+"/test.db","DATABASE_URL":"","MEDGRID_DEMO":"1","BREVO_API_KEY":""})
        self.env.start()
        self.client=TestClient(app).__enter__()
    def tearDown(self):
        self.client.__exit__(None,None,None)
        self.env.stop()
        self.temp.cleanup()
    def post(self,path,b,actor="network",key=None):
        return self.client.post("/v1/"+path,json=b,headers={"Authorization":"Bearer demo-"+actor,"Idempotency-Key":key or str(uuid4())})
    def get(self,path,actor="network"):
        return self.client.get("/v1/"+path,headers={"Authorization":"Bearer demo-"+actor})
    def test_transfer(self):
        t=self.get("transfers").json()["items"][0]
        d,r=t["donor"],t["receiver"]
        prefix="transfers/"+t["id"]+"/"
        def total():
            with closing(connect()) as db: return db.execute("select sum(physical) from inventory").fetchone()[0]
        before=total()
        def act(action,f,rev,extra=None,key=None):
            return self.post(prefix+action,{"expected_revision":rev,"facility_id":f,**(extra or {})},f,key)
        first=act("approve",d,1,key="repeat")
        self.assertEqual(first.json()["state"],"PENDING_APPROVAL")
        self.assertEqual(act("approve",d,1,key="repeat").json(),first.json())
        self.assertEqual(act("approve",r,1).status_code,409)
        self.assertEqual(act("approve",r,2).json()["state"],"APPROVED_AND_RESERVED")
        self.assertEqual(act("dispatch",d,3).json()["state"],"DISPATCHED")
        self.assertEqual(total(),before-t["quantity"])
        self.assertEqual(act("receive",r,4,{"quantity":t["quantity"]}).json()["state"],"RECEIVED")
        self.assertEqual(act("complete",r,5).json()["state"],"COMPLETED")
        self.assertEqual(total(),before)
    def test_scope_jobs_and_import(self):
        self.assertEqual(self.client.get("/v1/dashboard").status_code,401)
        self.assertEqual(self.get("inventory?facility_id=F002","F001").status_code,404)
        self.assertEqual(self.post("optimization-runs",{},"F001").status_code,403)
        for n in (7,14,30):
            self.assertEqual(len(self.get(f"forecasts?horizon={n}&facility_id=F001&medicine_id=M001").json()["items"]),n)
        j=self.post("simulations",{"facility_id":"F001","demand_multiplier":2},"F001").json()["job_id"]
        once()
        result=self.get("jobs/"+j,"F001").json()["result"]
        self.assertGreaterEqual(result["alternative"]["unmet_units"],result["baseline"]["unmet_units"])
        self.assertEqual(self.get("jobs/"+j,"F002").status_code,404)
        row=self.get("inventory?facility_id=F001").json()["items"][0]
        def run_import(text):
            job=self.post("imports",{"facility_id":"F001","csv":"batch_id,quantity,reason\n"+text},"F001").json()["job_id"]
            once()
            return self.get("jobs/"+job,"F001").json()["status"]
        valid=row["batch_id"]+",2,receipt\n"
        self.assertEqual(run_import(valid+"bad,2,receipt"),"failed")
        self.assertEqual(self.get("inventory?facility_id=F001").json()["items"][0]["physical"],row["physical"])
        self.assertEqual(run_import(valid),"completed")
