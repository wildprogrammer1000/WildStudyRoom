#!/bin/bash
# SSH forced command, installed separately from the checked-out application.
set -euo pipefail
export PATH=/usr/bin:/bin
umask 077
if [[ ! ${SSH_ORIGINAL_COMMAND:-} =~ ^deploy\ ([0-9a-f]{40})$ ]]; then
  echo 'Expected deploy <commit SHA>' >&2
  exit 2
fi
revision=${BASH_REMATCH[1]}
cd "$HOME/wildstudyroom"
exec 9>.release.lock
flock -w 120 9
image=ghcr.io/wildprogrammer1000/wildstudyroom:$revision
docker pull --quiet "$image"
[[ $(docker inspect --type image -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$revision" ]]
[[ $(docker inspect --type image -f '{{index .Config.Labels "org.opencontainers.image.source"}}' "$image") == 'https://github.com/wildprogrammer1000/WildStudyRoom' ]]
# Preserve the known-good tag until the replacement passes its checks.
previous=$(sed -n 's/^IMAGE_TAG=//p' .env)
[[ $previous =~ ^[0-9a-f]{40}$ ]]
run_release() {
  IMAGE_TAG="$1" docker compose up -d --pull never --wait --wait-timeout 75 &&
    curl -fsS --max-time 5 http://127.0.0.1:13500/healthz > /dev/null
}
if run_release "$revision" &&
   curl -fsS --max-time 5 http://127.0.0.1:13500/api/seats > /dev/null; then
  sed "s/^IMAGE_TAG=.*/IMAGE_TAG=$revision/" .env > .env.next
  mv .env.next .env
  echo "Live: $revision"
else
  echo 'Health check failed. Restoring the previous image.' >&2
  run_release "$previous"
  exit 1
fi
