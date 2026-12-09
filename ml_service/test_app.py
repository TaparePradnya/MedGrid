import unittest
from fastapi.testclient import TestClient

from ml_service.app import app


class TestMlService(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_health(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertIn("model_loaded", body)

    def test_predict_single_and_batch(self):
        history = [
            {"date": f"2026-12-{day:02d}", "requested_qty": 15.0 + (day % 3)}
            for day in range(1, 8)
        ]
        res = self.client.post(
            "/predict",
            json={
                "facility_id": "F001",
                "medicine_id": "M001",
                "horizon": 7,
                "current_stock": 100,
                "history": history,
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data["predictions"]), 7)
        self.assertIn("model_version", data)

        batch_res = self.client.post(
            "/predict-batch",
            json={
                "items": [
                    {
                        "facility_id": "F001",
                        "medicine_id": "M001",
                        "horizon": 7,
                        "current_stock": 100,
                        "history": history,
                    },
                    {
                        "facility_id": "F999",
                        "medicine_id": "M999",
                        "horizon": 7,
                        "current_stock": 10,
                        "history": history,
                    },
                ]
            },
        )
        self.assertEqual(batch_res.status_code, 200)
        batch_data = batch_res.json()
        self.assertEqual(batch_data["count"], 2)
        versions = {r["facility_id"]: r["model_version"] for r in batch_data["results"]}
        self.assertEqual(versions["F999"], "moving-avg-fallback")

    def test_empty_history_returns_400(self):
        res = self.client.post(
            "/predict",
            json={
                "facility_id": "F001",
                "medicine_id": "M001",
                "horizon": 7,
                "current_stock": 50,
                "history": [],
            },
        )
        self.assertEqual(res.status_code, 400)

    def test_optional_ml_secret(self):
        import os
        prev = os.environ.get("ML_SERVICE_SECRET")
        os.environ["ML_SERVICE_SECRET"] = "test-secret"
        try:
            denied = self.client.post("/predict-batch", json={"items": []})
            self.assertEqual(denied.status_code, 401)
            allowed = self.client.post("/predict-batch", headers={"x-ml-secret": "test-secret"}, json={"items": []})
            self.assertEqual(allowed.status_code, 200)
        finally:
            if prev is None:
                os.environ.pop("ML_SERVICE_SECRET", None)
            else:
                os.environ["ML_SERVICE_SECRET"] = prev


if __name__ == "__main__":
    unittest.main()
