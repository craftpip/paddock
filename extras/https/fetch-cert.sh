#!/bin/sh
# Copy a certificate from an Nginx Proxy Manager container for Paddock's own https address. Paddock notices a new one by itself.
#   fetch-cert.sh <container> <name on the certificate, such as *.example.com>
set -eu
umask 077
BOX=$1; NAME=$2
OUT="$HOME/.config/paddock/tls"
mkdir -p "$OUT"
# Of the certificates with that name, the one that is valid the longest.
DIR=$(docker exec "$BOX" sh -c '
  for c in /etc/letsencrypt/live/*/fullchain.pem; do
    openssl x509 -in "$c" -noout -ext subjectAltName | tr -d " " | tr "," "\n" | grep -qxF "DNS:$1" || continue
    echo "$(date -d "$(openssl x509 -in "$c" -noout -enddate | cut -d= -f2)" +%s) ${c%/*}"
  done | sort -rn | head -n 1 | cut -d" " -f2' sh "$NAME")
[ -n "$DIR" ] || { echo "no certificate for $NAME in $BOX" >&2; exit 1; }
docker exec "$BOX" cat "$DIR/privkey.pem" > "$OUT/key.new"
docker exec "$BOX" cat "$DIR/fullchain.pem" > "$OUT/cert.new"
openssl x509 -in "$OUT/cert.new" -noout -checkend 0 >/dev/null || { echo "the certificate for $NAME has expired" >&2; exit 1; }
[ "$(openssl x509 -in "$OUT/cert.new" -noout -pubkey)" = "$(openssl pkey -in "$OUT/key.new" -pubout)" ] || { echo "certificate and key don't match" >&2; exit 1; }
if cmp -s "$OUT/cert.new" "$OUT/cert.pem" && cmp -s "$OUT/key.new" "$OUT/key.pem"; then rm "$OUT/cert.new" "$OUT/key.new"; echo "already up to date"; exit 0; fi
mv "$OUT/key.new" "$OUT/key.pem"; mv "$OUT/cert.new" "$OUT/cert.pem"
echo "new certificate, valid until $(openssl x509 -in "$OUT/cert.pem" -noout -enddate | cut -d= -f2)"
