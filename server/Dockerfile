# Two images from one file: "api" is the server, "backup" writes a dump of the database every night.

FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:24-alpine AS api
LABEL org.opencontainers.image.title="factory-life-api" \
      org.opencontainers.image.description="Sign-ups, downloads, feedback and the admin panel of FACTORY LIFE" \
      org.opencontainers.image.source="https://github.com/vaivikop/factory-life-releases"
ENV NODE_ENV=production PORT=8080 FILES_PATH=/files
WORKDIR /app
COPY --chown=node:node --from=dependencies /app/node_modules ./node_modules
COPY --chown=node:node package.json server.mjs db.mjs factories.mjs files.mjs rooms.mjs stats.mjs ./
COPY --chown=node:node public ./public
# the volume for the files of the game gets its owner from here
RUN mkdir /files && chown node:node /files
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
CMD ["node", "server.mjs"]

# Built on MySQL itself, so that mysqldump always has the version of the database
FROM mysql:8.4 AS backup
LABEL org.opencontainers.image.title="factory-life-backup" \
      org.opencontainers.image.source="https://github.com/vaivikop/factory-life-releases"
RUN microdnf install -y zip && microdnf clean all
COPY . /code
COPY --chmod=755 <<'SCRIPT' /usr/local/bin/backup
#!/bin/bash
# "backup" makes one now, "backup schedule" makes one every day at BACKUP_TIME (UTC)
set -euo pipefail
umask 077

backup() {
  local name work
  name=backup-factory-life-$(date +%s)
  work=$(mktemp -d)
  trap 'rm -rf "$work"' RETURN
  mkdir -p "$work/$name/database"
  MYSQL_PWD="$DB_PASSWORD" mysqldump --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
    --single-transaction --no-tablespaces --default-character-set=utf8mb4 \
    --ignore-table="$DB_NAME.factory_saves" \
    --result-file="$work/$name/database/$DB_NAME.sql" "$DB_NAME"
  tail -n 1 "$work/$name/database/$DB_NAME.sql" | grep -q 'Dump completed'
  cp -R /code "$work/$name/code"
  (cd "$work" && zip -qr "$name.zip" "$name")
  cp "$work/$name.zip" "/backups/$name.zip.part"
  # it belongs to whoever owns the folder, and nobody else can read it
  chown --reference=/backups "/backups/$name.zip.part"
  mv "/backups/$name.zip.part" "/backups/$name.zip"
  echo "/backups/$name.zip"
}

if [ "${1:-now}" != schedule ]; then
  backup
  exit
fi
echo "one backup every day at $BACKUP_TIME UTC"
while :; do
  next=$(date -d "today $BACKUP_TIME" +%s)
  now=$(date +%s)
  [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $BACKUP_TIME" +%s)
  sleep $((next - now))
  # a night without a backup must not end the nights after it
  bash -c backup || echo 'the backup failed' >&2
  sleep 60
done
SCRIPT
ENTRYPOINT ["backup"]
CMD ["schedule"]
