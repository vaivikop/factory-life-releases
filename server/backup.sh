#!/bin/sh
# Puts everything into one file: backups/backup-factory-life-<unix time>.zip. In this folder: sh backup.sh
#   database/players.sql   the database as text, readable everywhere
#   database/players.db    the database as it is, for putting it back
#   code/                  this folder with .env and all settings, without the data itself
# The server keeps running meanwhile. The file holds passwords and the data of people: keep it to yourself.
set -eu
cd "$(dirname "$0")"
umask 077
value() { sed -n "s/^$1=//p" .env 2> /dev/null | tail -1; }
app=factory-life
to=$(value BACKUP_PATH)
to=${to:-./backups}
data=$(value DATA_PATH)
data=${data:-./data}
name=backup-$app-$(date +%s)

in_api() {
  if [ -n "$(docker compose ps -q --status running api)" ]; then
    docker compose exec -T api "$@"
  else
    docker compose run --rm --no-deps -T api "$@"
  fi
}

mkdir -p "$to"
trap 'rm -f "$to/$name.part"' EXIT
# The code goes in, and the finished file comes out. sqlite and zip are in the container, so nothing has to be installed
tar -cf - --exclude=./node_modules --exclude=./.git --exclude='./.env.old-*' --exclude=./data --exclude=./backups \
  --exclude="./${data#./}" --exclude="./${to#./}" . | in_api sh -ec '
    work=$(mktemp -d)
    trap "rm -rf $work" EXIT
    cd "$work"
    mkdir -p "$0/code" "$0/database"
    tar -xf - -C "$0/code"
    if [ -f /data/players.db ]; then
      sqlite3 -cmd ".timeout 10000" /data/players.db .dump > "$0/database/players.sql"
      sqlite3 -cmd ".timeout 10000" /data/players.db ".backup $0/database/players.db"
      [ "$(sqlite3 "$0/database/players.db" "PRAGMA integrity_check")" = ok ]
      sqlite3 "$0/database/players.db" "SELECT count(*) || '"' players'"' FROM players" >&2
    fi
    zip -qr out.zip "$0"
    unzip -tq out.zip > /dev/null
    cat out.zip
  ' "$name" > "$to/$name.part"
[ -s "$to/$name.part" ] || { echo 'The backup is empty, something went wrong' >&2; exit 1; }
mv "$to/$name.part" "$to/$name.zip"
echo "$to/$name.zip"
