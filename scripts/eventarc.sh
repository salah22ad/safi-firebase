#!/usr/bin/env bash
# Run from the safi-firebase checkout. Only --fix can change project IAM.
set -euo pipefail
cd "$(dirname "$0")/.."
project=safi-hpp
role=roles/eventarc.serviceAgent
functions=(dispatchCompanyAnnouncement bell_members bell_partners bell_products bell_purchases bell_returns bell_sales bell_shifts bell_vouchers)
deploy() {
  local targets
  targets=$(printf 'functions:%s,' "${functions[@]}")
  firebase deploy --project "$project" --only "${targets%,}"
}
case "${1:---check}" in
  --retry) deploy; exit ;;
  --check|--fix) ;;
  *) echo "Usage: $0 [--check|--fix|--retry]" >&2; exit 2 ;;
esac
command -v gcloud >/dev/null || { echo 'Run --check or --fix in Google Cloud Shell.' >&2; exit 1; }
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ "$number" =~ ^[0-9]+$ ]] || exit 1
agent="serviceAccount:service-${number}@gcp-sa-eventarc.iam.gserviceaccount.com"
echo "$project  $agent  $role"
binding() {
  gcloud projects get-iam-policy "$project" --format=json |
    python3 -c 'import json,sys
role,agent=sys.argv[1:]
matches=[b for b in json.load(sys.stdin)["bindings"] if b["role"]==role and agent in b.get("members",[])]
print("ok" if any(not b.get("condition") for b in matches) else "conditional" if matches else "missing")' "$role" "$agent"
}
state=$(binding)
case "$state" in
  ok) echo 'Role already present. Allow propagation, then run --retry.' ;;
  conditional) echo 'Conditional binding found. Ask the IAM administrator to review it.' >&2; exit 1 ;;
  missing)
    [[ "${1:-}" == --fix ]] || { echo 'Direct binding missing. Review and run --fix if appropriate.' >&2; exit 1; }
    gcloud services enable eventarc.googleapis.com --project="$project"
    gcloud beta services identity create --service=eventarc.googleapis.com --project="$project"
    state=$(binding)
    if [[ "$state" == missing ]]; then
      gcloud projects add-iam-policy-binding "$project" --member="$agent" --role="$role" --condition=None --quiet >/dev/null
    fi
    [[ "$(binding)" == ok ]] || { echo 'Binding not verified.' >&2; exit 1; }
    echo 'Role verified. Allow several minutes for propagation, then run --retry.'
    ;;
esac
