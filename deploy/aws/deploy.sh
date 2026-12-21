#!/usr/bin/env bash
# Build both images for Graviton, push them to this stack's ECR repositories,
# and roll the single Fargate task (ADR-008).
#
#   AWS_PROFILE=my-profile deploy/aws/deploy.sh                 # build, push, deploy
#   AWS_PROFILE=my-profile deploy/aws/deploy.sh --stop          # DesiredCount=0 (keeps the bucket)
#
# Extra CloudFormation parameters go in PARAMETERS, for example
#   PARAMETERS="CapacityProvider=FARGATE AllowedLogins=you@github" deploy/aws/deploy.sh
# The SSM parameters in deploy/aws/README.md must exist before the task starts.
set -euo pipefail

: "${AWS_PROFILE:?set AWS_PROFILE (the AWS CLI profile to deploy with)}"
REGION="${AWS_REGION:-eu-west-1}"
STACK="${STACK:-brainarium}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
TEMPLATE="$HERE/brainarium-fargate.yaml"
read -r -a EXTRA <<<"${PARAMETERS:-}"

cfn_deploy() {
  aws cloudformation deploy --region "$REGION" --stack-name "$STACK" \
    --template-file "$TEMPLATE" --capabilities CAPABILITY_IAM \
    --no-fail-on-empty-changeset --parameter-overrides "$@" ${EXTRA[@]+"${EXTRA[@]}"}
}

output() {
  aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}

if [ "${1:-}" = "--stop" ]; then
  cfn_deploy DesiredCount=0 "ImageTag=$(aws cloudformation describe-stacks --region "$REGION" \
    --stack-name "$STACK" --query "Stacks[0].Parameters[?ParameterKey=='ImageTag'].ParameterValue" --output text)"
  exit 0
fi

TAG="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
git -C "$REPO_ROOT" diff --quiet HEAD -- || TAG="$TAG-dirty-$(date +%s)"

# The repositories live in the stack, so a first deploy creates the stack
# with no task before there is anything to push.
if ! aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" >/dev/null 2>&1; then
  echo ">> Creating $STACK without a task"
  cfn_deploy DesiredCount=0 "ImageTag=$TAG"
fi

WEB_REPO="$(output WebRepositoryUri)"
MCP_REPO="$(output McpRepositoryUri)"
aws ecr get-login-password --region "$REGION" |
  docker login --username AWS --password-stdin "${WEB_REPO%%/*}" >/dev/null

echo ">> Building and pushing $TAG"
docker buildx build --platform linux/arm64 --provenance=false \
  -f "$REPO_ROOT/deploy/docker/web.Dockerfile" -t "$WEB_REPO:$TAG" --push "$REPO_ROOT"
docker buildx build --platform linux/arm64 --provenance=false \
  -f "$REPO_ROOT/deploy/docker/mcp.Dockerfile" -t "$MCP_REPO:$TAG" --push "$REPO_ROOT"

echo ">> Deploying $TAG"
cfn_deploy DesiredCount=1 "ImageTag=$TAG"
aws ecs wait services-stable --region "$REGION" --cluster "$(output Cluster)" --services "$(output Service)"
echo ">> Up: $(output Url)"
