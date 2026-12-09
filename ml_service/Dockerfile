FROM python:3.12-slim-bookworm

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*

COPY ml_service/requirements.txt /app/ml_service/requirements.txt
RUN pip install --no-cache-dir -r /app/ml_service/requirements.txt

COPY ml_service /app/ml_service
COPY consumption.csv /app/consumption.csv

RUN if [ ! -f /app/ml_service/demand_model.pkl ]; then python /app/ml_service/train_model.py; fi

EXPOSE 8001

CMD ["sh", "-c", "uvicorn ml_service.app:app --host 0.0.0.0 --port ${PORT:-8001}"]
