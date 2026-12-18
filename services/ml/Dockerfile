# docker build services/ml
FROM python:3.12-slim
WORKDIR /srv
COPY pyproject.toml ./
COPY razorflow_ml razorflow_ml
RUN pip install --no-cache-dir . && useradd --create-home ml && mkdir -p /artifacts && chown ml /artifacts
ENV HOST=0.0.0.0 PORT=8020 ML_ARTIFACTS=/artifacts PYTHONUNBUFFERED=1
USER ml
EXPOSE 8020
# Trains on first start (from the export the setup service wrote), then serves.
CMD ["sh", "-c", "[ -f /artifacts/risk.joblib ] || python -m razorflow_ml.train --data /data/training.csv --out /artifacts; exec python -m razorflow_ml"]
