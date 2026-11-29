#!/bin/sh
set -e
# Persistent disks are mounted at start-up and owned by root, so give the
# data folder to the unprivileged app user, then drop root.
mkdir -p "$DATA_DIR"
chown -R node:node "$DATA_DIR"
exec su-exec node "$@"
