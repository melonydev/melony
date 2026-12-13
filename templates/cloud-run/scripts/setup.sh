#!/usr/bin/env bash
# One-time setup of a Google Cloud (Firebase) project for the Melony server.
#
#   PROJECT_ID=my-project REGION=europe-west1 GITHUB_REPO=acme/assistant ./scripts/setup.sh
#
# Safe to re-run: each step skips what already exists. Needs gcloud, signed in
# as someone with Owner or Editor + Security Admin on the project.
#
# It creates, in your project only:
#   - the APIs it needs, a Firestore database (native mode) and a TTL policy
#   - secrets: the platform API key and the visitor-token secret
#   - melony-runtime: the identity the server runs as (Firestore + those two secrets, nothing else)
#   - melony-deployer: the identity GitHub Actions deploys as, through Workload
#     Identity Federation (no JSON keys), limited to your one repository
#   - an Artifact Registry repository for the server's images
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID (your Firebase / Google Cloud project ID)}"
: "${GITHUB_REPO:?Set GITHUB_REPO, e.g. acme/assistant}"
REGION="${REGION:-europe-west1}"
SERVICE="${SERVICE:-melony}"
PLATFORM="${MELONY_PLATFORM:-anthropic}"
REPOSITORY="${REPOSITORY:-melony}"

if [[ "$PLATFORM" == "anthropic" ]]; then
  KEY_SECRET="melony-anthropic-api-key"
elif [[ "$PLATFORM" == "openai" ]]; then
  KEY_SECRET="melony-openai-api-key"
else
  echo "MELONY_PLATFORM must be anthropic or openai." >&2
  exit 1
fi
TOKEN_SECRET="melony-visitor-token-secret"
RUNTIME_SA="melony-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOYER_SA="melony-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
POOL="github"
PROVIDER="github"

step() { printf '\n\033[1m%s\033[0m\n' "$*"; }
gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

step "1/7 Enabling APIs"
gc services enable \
  run.googleapis.com firestore.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com iam.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com

step "2/7 Firestore (native mode) in $REGION"
if gc firestore databases describe --database='(default)' >/dev/null 2>&1; then
  echo "Firestore already exists; keeping it."
else
  gc firestore databases create --location="$REGION" --type=firestore-native
fi
# Daily visitor counters delete themselves after two days.
gc firestore fields ttls update expireAt --collection-group=melony_usage --enable-ttl --async >/dev/null || \
  echo "Could not set the TTL policy now; re-run later (old counters are harmless, just not deleted)."

step "3/7 Secrets"
create_secret() {
  local name="$1" value="$2"
  if gc secrets describe "$name" >/dev/null 2>&1; then
    echo "$name already exists; keeping it. (Add a new version with: gcloud secrets versions add $name --data-file=-)"
  else
    printf '%s' "$value" | gc secrets create "$name" --replication-policy=automatic --data-file=-
  fi
}
if ! gc secrets describe "$KEY_SECRET" >/dev/null 2>&1; then
  read -r -s -p "Paste the ${PLATFORM} API key (input hidden): " API_KEY
  echo
  [[ -n "$API_KEY" ]] || { echo "No key given." >&2; exit 1; }
  create_secret "$KEY_SECRET" "$API_KEY"
  unset API_KEY
else
  create_secret "$KEY_SECRET" ""
fi
create_secret "$TOKEN_SECRET" "$(openssl rand -base64 48 | tr -d '\n')"

step "4/7 Runtime identity (least privilege)"
gc iam service-accounts describe "$RUNTIME_SA" >/dev/null 2>&1 || \
  gc iam service-accounts create melony-runtime --display-name="Melony server (runtime)"
# Read and write Firestore documents. Nothing else in the project.
gc projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$RUNTIME_SA" \
  --role=roles/datastore.user --condition=None >/dev/null
# Read only these two secrets.
for secret in "$KEY_SECRET" "$TOKEN_SECRET"; do
  gc secrets add-iam-policy-binding "$secret" --member="serviceAccount:$RUNTIME_SA" \
    --role=roles/secretmanager.secretAccessor >/dev/null
done

step "5/7 Image repository"
gc artifacts repositories describe "$REPOSITORY" --location="$REGION" >/dev/null 2>&1 || \
  gc artifacts repositories create "$REPOSITORY" --location="$REGION" --repository-format=docker \
    --description="Melony server images"

step "6/7 Deploy identity for GitHub Actions"
gc iam service-accounts describe "$DEPLOYER_SA" >/dev/null 2>&1 || \
  gc iam service-accounts create melony-deployer --display-name="Melony deploys (GitHub Actions)"
# Push images to this one repository.
gc artifacts repositories add-iam-policy-binding "$REPOSITORY" --location="$REGION" \
  --member="serviceAccount:$DEPLOYER_SA" --role=roles/artifactregistry.writer >/dev/null
# Deploy Cloud Run services, and make this one public (the website chat must be reachable).
gc projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOYER_SA" \
  --role=roles/run.admin --condition=None >/dev/null
# Run the service as melony-runtime, and only as that.
gc iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --member="serviceAccount:$DEPLOYER_SA" --role=roles/iam.serviceAccountUser >/dev/null

step "7/7 Workload Identity Federation (GitHub → Google Cloud, no keys)"
gc iam workload-identity-pools describe "$POOL" --location=global >/dev/null 2>&1 || \
  gc iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub Actions"
gc iam workload-identity-pools providers describe "$PROVIDER" --location=global \
  --workload-identity-pool="$POOL" >/dev/null 2>&1 || \
  gc iam workload-identity-pools providers create-oidc "$PROVIDER" --location=global \
    --workload-identity-pool="$POOL" --display-name="GitHub" \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition="assertion.repository == '${GITHUB_REPO}'"
# Only workflows in this one repository may act as the deployer.
gc iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${GITHUB_REPO}" \
  >/dev/null

cat <<EOF

Done. In GitHub → ${GITHUB_REPO} → Settings → Secrets and variables → Actions → Variables, add:

  GCP_PROJECT_ID      ${PROJECT_ID}
  GCP_REGION          ${REGION}
  GCP_WIF_PROVIDER    projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}
  GCP_DEPLOYER_SA     ${DEPLOYER_SA}
  CLOUD_RUN_SERVICE   ${SERVICE}
  MELONY_PLATFORM     ${PLATFORM}

(These are not secrets. The API key never leaves Secret Manager.)
Then fill in env.yaml, push to main, and the deploy workflow ships it.
EOF
