from fastapi.testclient import TestClient

from src.app import app
from src.predictor import RiskPredictor
from src.generator import generate_construction_dataset
from src.train import train_and_evaluate


client = TestClient(app)


VALID_PAYLOAD = {
    "project_id": "project-test-1",
    "project_name": "Test Construction Project",
    "contract_amount": 2500000,
    "approved_budget": 2100000,
    "planned_progress_pct": 70,
    "actual_progress_pct": 55,
    "budget_consumed_pct": 82,
    "actual_expense_amount": 1722000,
    "total_milestones": 8,
    "completed_milestones": 4,
    "overdue_milestones": 1,
}


def test_predict_returns_structured_fallback_response():
    response = client.post("/predict", json=VALID_PAYLOAD)

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "MODEL_NOT_TRAINED"
    assert body["cost_risk"]["tier"] in {"LOW", "MEDIUM", "HIGH"}
    assert body["schedule_risk"]["tier"] in {"LOW", "MEDIUM", "HIGH"}
    assert isinstance(body["contributing_risk_factors"], list)
    assert isinstance(body["actionable_recommendations"], list)
    assert body["validation_metrics"] == {
        "test_samples": None,
        "cost_mae_percentage_points": None,
        "delay_mae_days": None,
    }


def test_predict_handles_missing_optional_expense_safely():
    payload = {key: value for key, value in VALID_PAYLOAD.items() if key != "actual_expense_amount"}
    response = client.post("/predict", json=payload)

    assert response.status_code == 200
    assert response.json()["status"] == "MODEL_NOT_TRAINED"


def test_predict_rejects_invalid_required_input():
    payload = {**VALID_PAYLOAD, "approved_budget": -1}
    response = client.post("/predict", json=payload)

    assert response.status_code == 422


def test_health_does_not_advertise_unverified_artifacts_as_a_production_model():
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["model_loaded"] is False


def test_missing_model_artifacts_use_explicit_fallback(tmp_path):
    predictor = RiskPredictor(models_dir=str(tmp_path))
    result = predictor.predict(VALID_PAYLOAD)

    assert predictor.is_loaded is False
    assert result["status"] == "MODEL_NOT_TRAINED"
    assert result["prediction_method"].startswith("Earned Value Analysis")
    assert result["confidence_score"] is None


def test_synthetic_model_artifacts_are_not_used_for_production_predictions(tmp_path, monkeypatch):
    for filename in ("scaler.joblib", "cost_overrun_model.joblib", "schedule_delay_model.joblib"):
        (tmp_path / filename).touch()
    (tmp_path / "metadata.json").write_text(
        '{"dataset_type":"synthetic_demonstration",'
        '"training_status":"TRAINED_ON_SYNTHETIC_DEMONSTRATION_DATA",'
        '"dataset_samples":5000}',
        encoding="utf-8",
    )
    monkeypatch.setattr("src.predictor.joblib.load", lambda _path: object())

    predictor = RiskPredictor(models_dir=str(tmp_path))
    result = predictor.predict(VALID_PAYLOAD)

    assert predictor.is_loaded is True
    assert predictor.production_ready is False
    assert result["status"] == "MODEL_NOT_TRAINED"
    assert result["training_data_type"] == "synthetic_demonstration"
    assert result["prediction_method"].startswith("Earned Value Analysis")
    assert result["confidence_score"] is None


def test_historical_training_requires_at_least_fifty_records(tmp_path):
    data_path = tmp_path / "history.csv"
    generate_construction_dataset(n_samples=49).to_csv(data_path, index=False)

    try:
        train_and_evaluate(
            data_path=str(data_path),
            models_dir=str(tmp_path / "models"),
            training_data_type="historical_project_records",
        )
    except ValueError as error:
        assert "At least 50 historical project records" in str(error)
    else:
        raise AssertionError("Expected insufficient history to block production model training.")
