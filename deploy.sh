#!/bin/sh
# Copy Paddock to another machine over SSH and install or update it there. Open terminals keep running: they live in tmux.
#   ./deploy.sh <host>:<folder>     or put <host>:<folder> in a file named .deploy
set -eu
cd "$(dirname "$0")"
TO=${1:-$(cat .deploy 2>/dev/null || true)}
case "$TO" in ?*:/?*) ;; *) echo "usage: ./deploy.sh <host>:</full/path>" >&2; exit 1 ;; esac
rsync -a --delete --exclude .git --exclude node_modules --exclude .deploy --exclude CLAUDE.local.md ./ "$TO/"
ssh "${TO%%:*}" "cd '${TO#*:}' && ./install.sh"
