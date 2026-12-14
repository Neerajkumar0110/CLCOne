#!/usr/bin/env bash
# (Re)create the learner Code Lab container. Idempotent.
set -euo pipefail
cd "$(dirname "$0")"
docker build -t clc-codelab-student:1 .
mkdir -p /opt/clc-codelab/projects
chown -R 1000:1000 /opt/clc-codelab/projects
docker rm -f clc-codelab-student >/dev/null 2>&1 || true
docker run -d --name clc-codelab-student --restart unless-stopped \
  -p 127.0.0.1:3100:3000 \
  -v /opt/clc-codelab/projects:/home/workspace/projects \
  --memory 4g --cpus 2 --pids-limit 1024 \
  --cap-drop ALL --security-opt no-new-privileges \
  clc-codelab-student:1 \
  --host 0.0.0.0 --port 3000 --without-connection-token \
  --server-base-path /code-lab --disable-telemetry \
  --default-folder /home/workspace/projects
sleep 4
docker ps --filter name=clc-codelab-student --format '{{.Names}} {{.Status}}'
