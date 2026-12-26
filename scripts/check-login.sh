#!/usr/bin/env bash
# Run in Google Cloud Shell after reproducing the login failure.
set -euo pipefail
project=safi-hpp
region=us-central1
fn=resolveEmployeeLogin
mode=${1:---check}
[[ "$mode" == --check || "$mode" == --fix ]] || exit 2
info=$(gcloud functions describe "$fn" --gen2 --region="$region" --project="$project" --format='value(serviceConfig.serviceAccountEmail,serviceConfig.service)')
read -r account service <<<"$info"
service=${service##*/}
[[ "$account" == *@*.gserviceaccount.com && "$service" =~ ^[a-z0-9-]+$ ]] || exit 1
echo "Function: $service   Runtime identity: $account"
filter="resource.type=cloud_run_revision AND resource.labels.service_name=\"$service\" AND resource.labels.location=\"$region\" AND severity>=ERROR"
logs=$(gcloud logging read "$filter" --project="$project" --freshness=1h --limit=10 --format='json(textPayload,jsonPayload.message,jsonPayload.reason)')
if grep -Eiq 'SIGNING_API_DISABLED|iamcredentials.googleapis.com.*(disabled|has not been used)' <<<"$logs"; then
  echo 'SIGNING_API_DISABLED'
  if [[ "$mode" == --fix ]]; then
    gcloud services enable iamcredentials.googleapis.com --project="$project"
  fi
elif grep -Eiq 'SIGNBLOB_DENIED|iam.serviceAccounts.signBlob.{0,80}denied' <<<"$logs"; then
  echo 'SIGNBLOB_DENIED'
  if [[ "$mode" == --fix ]]; then
    role=SafiEmployeeLoginSigner
    if ! gcloud iam roles describe "$role" --project="$project" >/dev/null; then
      gcloud iam roles create "$role" --project="$project" --title="Safi employee login signing" --permissions=iam.serviceAccounts.signBlob --stage=GA
    fi
    permissions=$(gcloud iam roles describe "$role" --project="$project" --format='value(includedPermissions)')
    [[ "$permissions" == iam.serviceAccounts.signBlob ]] || { echo 'Unexpected role permissions. Stopping.'; exit 1; }
    gcloud iam service-accounts add-iam-policy-binding "$account" --project="$project" --member="serviceAccount:$account" --role="projects/$project/roles/$role" --condition=None
  fi
else
  echo 'No confirmed signing permission error in recent logs. No settings changed. Check the error code on the phone.'
  exit 0
fi
if [[ "$mode" == --check ]]; then echo 'Read only. Run with --fix to apply the indicated change.'; fi
