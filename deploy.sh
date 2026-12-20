#!/usr/bin/env bash
set -euo pipefail

# Swiggy Campus Gate — Private Google Cloud Run + Cloud SQL Deployment Script
# Restricts access to authenticated team members (--no-allow-unauthenticated) and loads secrets from Secret Manager.

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID (e.g. export PROJECT_ID=my-gcp-project)}"
REGION="${REGION:-asia-south1}"
AR_REPO="${AR_REPO:-campusgate}"
SQL_INSTANCE="${SQL_INSTANCE:-campusgate-mysql}"
DB_NAME="${DB_NAME:-campusgate}"
DB_USER="${DB_USER:-campusgate}"
TEAM_MEMBER="${TEAM_MEMBER:?Set TEAM_MEMBER (e.g. user:you@domain.com or group:team@domain.com)}"

TAG="${TAG:-$(date +%Y%m%d%H%M%S)}"
SERVER_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/campusgate-server:${TAG}"
CLIENT_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/campusgate-client:${TAG}"

echo "==> Configuring project ${PROJECT_ID} (${REGION})"
gcloud config set project "${PROJECT_ID}" >/dev/null

echo "==> Enabling required Google Cloud APIs"
gcloud services enable \
  run.googleapis.com \
  sqladmin.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  cloudbuild.googleapis.com

echo "==> Ensuring Artifact Registry Docker repository (${AR_REPO})"
if ! gcloud artifacts repositories describe "${AR_REPO}" --location="${REGION}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${AR_REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="Campus Gate container images"
fi
gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet

echo "==> Ensuring Cloud SQL MySQL 8 instance (${SQL_INSTANCE}, smallest tier db-f1-micro)"
if ! gcloud sql instances describe "${SQL_INSTANCE}" >/dev/null 2>&1; then
  gcloud sql instances create "${SQL_INSTANCE}" \
    --database-version=MYSQL_8_0 \
    --tier=db-f1-micro \
    --region="${REGION}" \
    --storage-type=SSD \
    --storage-size=10GB \
    --no-deletion-protection
fi

if ! gcloud sql databases describe "${DB_NAME}" --instance="${SQL_INSTANCE}" >/dev/null 2>&1; then
  gcloud sql databases create "${DB_NAME}" --instance="${SQL_INSTANCE}" --charset=utf8mb4
fi

echo "==> Reading secrets from Secret Manager (create beforehand — see DEPLOY.md)"
for SECRET_NAME in campusgate-jwt-secret campusgate-db-password campusgate-mcp-token-key campusgate-llm-api-key; do
  if ! gcloud secrets describe "${SECRET_NAME}" >/dev/null 2>&1; then
    echo "ERROR: Secret '${SECRET_NAME}' not found in Secret Manager. Create it first (see DEPLOY.md)." >&2
    exit 1
  fi
done

DB_PASS="$(gcloud secrets versions access latest --secret=campusgate-db-password)"
if ! gcloud sql users list --instance="${SQL_INSTANCE}" --format="value(name)" | grep -qx "${DB_USER}"; then
  gcloud sql users create "${DB_USER}" --instance="${SQL_INSTANCE}" --password="${DB_PASS}"
else
  gcloud sql users set-password "${DB_USER}" --instance="${SQL_INSTANCE}" --password="${DB_PASS}"
fi

CONNECTION_NAME="$(gcloud sql instances describe "${SQL_INSTANCE}" --format='value(connectionName)')"
PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
RUN_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

for SECRET_NAME in campusgate-jwt-secret campusgate-db-password campusgate-mcp-token-key campusgate-llm-api-key; do
  gcloud secrets add-iam-policy-binding "${SECRET_NAME}" \
    --member="serviceAccount:${RUN_SA}" \
    --role="roles/secretmanager.secretAccessor" >/dev/null
done

echo "==> Building & pushing linux/amd64 production images"
docker buildx build --platform linux/amd64 --target prod -f server/Dockerfile -t "${SERVER_IMAGE}" --push .
docker buildx build --platform linux/amd64 --target prod -f client/Dockerfile --build-arg VITE_API_URL=/api -t "${CLIENT_IMAGE}" --push .

echo "==> Deploying campusgate-server to Cloud Run (min-instances=1, session-affinity, Cloud SQL unix socket, private auth)"
gcloud run deploy campusgate-server \
  --image="${SERVER_IMAGE}" \
  --region="${REGION}" \
  --platform=managed \
  --port=4000 \
  --min-instances=1 \
  --max-instances=3 \
  --session-affinity \
  --no-allow-unauthenticated \
  --add-cloudsql-instances="${CONNECTION_NAME}" \
  --set-env-vars="NODE_ENV=production,MYSQL_DATABASE=${DB_NAME},MYSQL_USER=${DB_USER},DB_SOCKET_PATH=/cloudsql/${CONNECTION_NAME},MOCK_MCP=true,LLM_PROVIDER=none,SWIGGY_MCP_URL=https://mcp.swiggy.com/food,DEMO_MODE=true,SEED_ON_EMPTY=true,COOKIE_SECURE=true" \
  --set-secrets="JWT_SECRET=campusgate-jwt-secret:latest,MYSQL_PASSWORD=campusgate-db-password:latest,MCP_TOKEN_KEY=campusgate-mcp-token-key:latest,LLM_API_KEY=campusgate-llm-api-key:latest"

SERVER_URL="$(gcloud run services describe campusgate-server --region="${REGION}" --format='value(status.url)')"

echo "==> Deploying campusgate-client (nginx proxy -> ${SERVER_URL}, private auth)"
gcloud run deploy campusgate-client \
  --image="${CLIENT_IMAGE}" \
  --region="${REGION}" \
  --platform=managed \
  --port=8080 \
  --min-instances=1 \
  --no-allow-unauthenticated \
  --set-env-vars="PORT=8080,API_UPSTREAM=${SERVER_URL}"

CLIENT_URL="$(gcloud run services describe campusgate-client --region="${REGION}" --format='value(status.url)')"

echo "==> Updating server CLIENT_ORIGIN & OAuth callback to ${CLIENT_URL}"
gcloud run services update campusgate-server \
  --region="${REGION}" \
  --update-env-vars="CLIENT_ORIGIN=${CLIENT_URL},SWIGGY_MCP_CALLBACK_URL=${CLIENT_URL}/api/mcp/callback"

echo "==> Restricting access strictly to ${TEAM_MEMBER}"
gcloud run services add-iam-policy-binding campusgate-client \
  --region="${REGION}" \
  --member="${TEAM_MEMBER}" \
  --role="roles/run.invoker" >/dev/null
gcloud run services add-iam-policy-binding campusgate-server \
  --region="${REGION}" \
  --member="${TEAM_MEMBER}" \
  --role="roles/run.invoker" >/dev/null

echo ""
echo "Deployment complete (team-restricted, not public):"
echo "  Client URL: ${CLIENT_URL}"
echo "  Server URL: ${SERVER_URL}"
echo "  Team browser access: run 'gcloud run services proxy campusgate-client --region=${REGION} --port=8080' or place behind HTTPS Load Balancer + IAP."
