#!/usr/bin/env bash
# Builds the image here and ships it to the server over SSH, so the server never
# builds anything and no registry is involved.
#
#   deploy/deploy.sh deploy@SERVER
#
# The server needs ~/testudo/.env first; deploy/.env.example lists what goes in it.
set -euo pipefail

target=${1:?usage: deploy/deploy.sh deploy@SERVER}
cd "$(dirname "$0")/.."

if ! ssh "$target" 'test -s testudo/.env'; then
  echo "$target has no ~/testudo/.env. Create it from deploy/.env.example first." >&2
  exit 1
fi

docker buildx build --platform linux/amd64 --tag testudo-backend:latest --load .
docker save testudo-backend:latest | gzip | ssh "$target" 'gunzip | docker load'
scp -q deploy/compose.yaml deploy/Caddyfile "$target:testudo/"
ssh "$target" 'cd testudo && docker compose up -d --remove-orphans && docker image prune -f > /dev/null'

host=$(ssh "$target" 'grep "^SITE_HOST=" testudo/.env | cut -d= -f2')
for _ in $(seq 1 30); do
  if curl -fsS "https://$host/api/health" > /dev/null 2>&1; then
    echo "Deployed. https://$host answers."
    exit 0
  fi
  sleep 2
done
echo "Deployed, but https://$host/api/health did not answer within a minute." >&2
exit 1
