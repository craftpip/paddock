#!/bin/sh
# Give Paddock an https address, with a certificate from Nginx Proxy Manager on the same machine. Looks for a renewed one every day.
#   ./install.sh <container> '<name on the certificate>'
set -eu
[ $# = 2 ] || { echo "usage: $0 <container> '<name on the certificate>'" >&2; exit 1; }
case "$1$2" in *[!A-Za-z0-9.*_-]*) echo "unexpected characters in the names" >&2; exit 1 ;; esac
cd "$(dirname "$0")"; DIR=$(pwd -P); UNITS="$HOME/.config/systemd/user"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
sh "$DIR/fetch-cert.sh" "$1" "$2"
mkdir -p "$UNITS"
printf '[Unit]\nDescription=Fetch the certificate for Paddock\n\n[Service]\nType=oneshot\nExecStart=/bin/sh "%s/fetch-cert.sh" "%s" "%s"\n' "$DIR" "$1" "$2" > "$UNITS/paddock-cert.service"
printf '[Unit]\nDescription=Look for a renewed certificate for Paddock\n\n[Timer]\nOnCalendar=daily\nRandomizedDelaySec=1h\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' > "$UNITS/paddock-cert.timer"
systemctl --user daemon-reload
systemctl --user enable --now paddock-cert.timer
