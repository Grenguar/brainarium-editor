#!/usr/bin/env bash
# Issue an MCP bearer token for an agent host and add its hash to SSM.
#
#   AWS_PROFILE=my-profile deploy/aws/new-mcp-token.sh my-agent rw notes,work
#   AWS_PROFILE=my-profile deploy/aws/new-mcp-token.sh ollama-box ro '*'
#
# Prints the token once; only its SHA-256 is stored. Restart the task
# (deploy/aws/deploy.sh, or `aws ecs update-service --force-new-deployment`)
# so the MCP container reads the new list. Re-using a name replaces that grant.
set -euo pipefail

NAME="${1:?usage: new-mcp-token.sh <name> <ro|rw> <vault,vault|*>}"
SCOPE="${2:?scope ro or rw}"
VAULTS="${3:?comma-separated vault names, or *}"
: "${AWS_PROFILE:?set AWS_PROFILE (the AWS CLI profile to deploy with)}"
REGION="${AWS_REGION:-eu-west-1}"
PARAMETER="${MCP_TOKENS_PARAMETER:-/brainarium/mcp_tokens}"
case "$SCOPE" in ro | rw) ;; *) echo "scope must be ro or rw" >&2; exit 2 ;; esac

TOKEN="bmcp_$(openssl rand -hex 32)"
DIGEST="$(printf '%s' "$TOKEN" | shasum -a 256 | awk '{print $1}')"
CURRENT="$(aws ssm get-parameter --region "$REGION" --name "$PARAMETER" \
  --with-decryption --query Parameter.Value --output text 2>/dev/null || echo '[]')"

UPDATED="$(NAME="$NAME" DIGEST="$DIGEST" SCOPE="$SCOPE" VAULTS="$VAULTS" CURRENT="$CURRENT" python3 -c '
import json, os
grants = [g for g in json.loads(os.environ["CURRENT"] or "[]") if g["name"] != os.environ["NAME"]]
vaults = [v.strip() for v in os.environ["VAULTS"].split(",") if v.strip()]
grants.append({"name": os.environ["NAME"], "sha256": os.environ["DIGEST"],
               "scope": os.environ["SCOPE"], "vaults": vaults})
print(json.dumps(grants, separators=(",", ":")))
')"
aws ssm put-parameter --region "$REGION" --name "$PARAMETER" --type SecureString \
  --overwrite --value "$UPDATED" >/dev/null

echo "Token for $NAME ($SCOPE on $VAULTS). Store it now; it is not shown again:"
echo "$TOKEN"
