#!/bin/sh
# Install Paddock as a service for the current user. Safe to run again: it updates the service and keeps your settings.
#   ./install.sh              install or update, and start
#   ./install.sh password     change the password for signing in
#   ./install.sh uninstall    stop and remove the service; settings and open terminals stay
set -eu
cd "$(dirname "$0")"
DIR=$(pwd -P)
DATA="$HOME/.config/paddock"
UNIT="$HOME/.config/systemd/user/paddock.service"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
die() { echo "paddock: $*" >&2; exit 1; }

[ "$(id -u)" != 0 ] || die "run this as your own user, without sudo"
command -v systemctl >/dev/null || die "this needs Linux with systemd"

case "${1:-install}" in
  uninstall)
    systemctl --user disable --now paddock.service 2>/dev/null || true
    rm -f "$UNIT"
    systemctl --user daemon-reload
    echo "Service removed. Settings are still in $DATA, and open terminals are still running in tmux."
    exit 0 ;;
  password)
    command -v node >/dev/null || die "node is missing"
    exec node scripts/password.js ;;
  install) ;;
  *) die "usage: ./install.sh [password|uninstall]" ;;
esac

for c in node npm tmux ssh curl; do command -v "$c" >/dev/null || die "$c is missing, install it first (for example: sudo apt install $c)"; done
NODE=$(command -v node)
[ "$("$NODE" -p 'parseInt(process.versions.node)')" -ge 18 ] || die "Node 18 or newer is needed, this is $("$NODE" -v)"
case "$DIR$NODE" in *[[:space:]%]*) die "the install folder and Node's path can't contain spaces or %" ;; esac

npm install --omit=dev --no-audit --no-fund || die "npm install failed. If it was compiling node-pty: sudo apt install build-essential python3"

mkdir -p -m 700 "$DATA"
if [ ! -f "$DATA/config.json" ]; then
  (umask 077; "$NODE" -e 'console.log(JSON.stringify({port: 8310, devices: [{id: "here", name: os.hostname(), local: true}]}, null, 2))' > "$DATA/config.json")
  echo "Created $DATA/config.json with this machine only. Add the others there (see config.example.json)."
fi

# The first time, make up a password. Not if Knock does the signing in (see README.md).
PASSWORD=
if [ ! -f "$DATA/password.json" ] && ! "$NODE" -e 'process.exit(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).knock ? 0 : 1)' "$DATA/config.json"; then
  PASSWORD=$("$NODE" scripts/password.js --random)
fi

mkdir -p "$(dirname "$UNIT")"
sed -e "s|@DIR@|$DIR|g" -e "s|@NODE@|$NODE|g" systemd/paddock.service.in > "$UNIT"
systemctl --user daemon-reload
systemctl --user enable paddock.service
systemctl --user restart paddock.service

# Without lingering, a user service only runs while the user is logged in.
[ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" = yes ] || loginctl enable-linger 2>/dev/null \
  || echo "To start Paddock at boot, run: sudo loginctl enable-linger $(id -un)"

PORT=$("$NODE" -p 'JSON.parse(fs.readFileSync(process.argv[1], "utf8")).port || 8310' "$DATA/config.json")
i=0
until curl -fs "http://127.0.0.1:$PORT/health" >/dev/null; do
  i=$((i + 1)); [ $i -lt 20 ] || die "the service didn't start. See: journalctl --user -u paddock -n 30"
  sleep 0.5
done
echo "Paddock is running on port $PORT."
[ -z "$PASSWORD" ] || printf '\nSign in with this password: %s\nChange it with: ./install.sh password\n' "$PASSWORD"
