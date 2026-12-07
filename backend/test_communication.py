from unittest.mock import patch
from .test_workflow import Workflow
from .notifications import deliver
from .store import connect
from contextlib import closing

class Communication(Workflow):
    def test_chat_and_email(self):
        body={"facility_id":"F001","recipient":"demo@example.org","subject":"Stock review","message":"Please review the synthetic forecast."}
        self.assertEqual(self.post("emails",body,"F002").status_code,404)
        self.assertEqual(self.post("emails",body|{"recipient":"invalid"},"F001").status_code,422)
        first=self.post("emails",body,"F001","once").json()
        self.assertEqual(first["status"],"simulated")
        self.assertEqual(self.post("emails",body,"F001","once").json(),first)
        self.assertEqual(len(self.get("emails","F001").json()["items"]),1)
        self.assertEqual(self.get("emails","F002").json()["items"],[])
        q={"facility_id":"F001","question":"How much stock is available for M001?"}
        reply=self.post("assistant/chat",q,"F001").json()
        self.assertEqual(reply["source"],"Inventory")
        self.assertIn("167 available units",reply["reply"])
        self.assertEqual(self.post("assistant/chat",q,"F002").status_code,404)
        with closing(connect()) as db,db:
            db.execute("update emails set status='queued' where id=?",(first["id"],))
        with patch.dict("os.environ",{"MEDGRID_DEMO":"0","BREVO_API_KEY":"fixture","BREVO_SENDER":"sender@example.org"}),patch("backend.notifications.send",return_value="fixture-id") as provider:
            self.assertTrue(deliver())
            self.assertFalse(deliver())
            provider.assert_called_once()
        self.assertEqual(self.get("emails","F001").json()["items"][0]["status"],"accepted")
