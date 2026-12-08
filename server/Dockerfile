FROM node:22-bookworm-slim

WORKDIR /app

COPY server/package*.json /app/server/
RUN npm ci --prefix /app/server --omit=dev --no-audit --no-fund

COPY server /app/server
COPY ml_service/backtest.json /app/ml_service/backtest.json
COPY consumption.csv /app/consumption.csv
COPY predictions.csv /app/predictions.csv

EXPOSE 8000

CMD ["node", "/app/server/src/index.js"]
