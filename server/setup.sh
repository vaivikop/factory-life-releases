#!/bin/sh
# Asks for everything the server needs, writes it into .env, and starts it behind the Cloudflare tunnel.
# In this folder: sh setup.sh. It can be run again at any time.
set -eu
cd "$(dirname "$0")"
umask 077
net=cloudflared-vaivik-net
tunnel=cloudflared-vaivik
say() { printf '%s\n' "$*"; }
ask() {
  printf '%s%s: ' "$1" "${2:+ [$2]}" >&2
  IFS= read -r answer || exit 1
  printf '%s' "${answer:-${2:-}}"
}
# the same, but nobody can read along
secret() {
  if [ -t 0 ]; then stty -echo; trap 'stty echo' EXIT INT TERM; fi
  answer=$(ask "$1 (stays invisible)")
  if [ -t 0 ]; then stty echo; trap - EXIT INT TERM; fi
  say '' >&2
}
value() { sed -n "s/^$1=//p" .env | tail -1; }
# every sign as %xx, so that no password can break the address of the mail server
code() { printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n' | sed 's/../%&/g'; }

command -v docker > /dev/null 2>&1 || { say 'Docker is missing: https://docs.docker.com/engine/install/'; exit 1; }
docker compose version > /dev/null 2>&1 || { say 'Docker is there, but too old: "docker compose" is missing'; exit 1; }
docker info > /dev/null 2>&1 || { say 'Docker does not answer. Is it running, and may you use it? Perhaps: sudo sh setup.sh'; exit 1; }

# is the tunnel there already, started by hand and not by this folder?
own=n
if docker container inspect "$tunnel" > /dev/null 2>&1; then
  project=$(docker container inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$tunnel")
  [ "$project" = factory-life ] || own=y
fi

new=y
if [ -f .env ]; then new=$(ask 'There is a .env already. Fill it in again? y or n' n); fi
if [ "$new" = y ]; then
  say ''
  say 'The public hostname that the tunnel has in Cloudflare, for example api.yourdomain.com'
  domain=$(ask 'Address' | sed -e 's#^https*://##' -e 's#/.*$##')
  case $domain in *.*) ;; *) say 'That is not an address'; exit 1 ;; esac
  say ''
  say 'The mail account that sends the links. Gmail needs an app password: https://myaccount.google.com/apppasswords'
  mail=$(ask 'Mail address')
  case $mail in *@*.*) ;; *) say 'That is not a mail address'; exit 1 ;; esac
  smtp=$(ask 'Mail server' smtp.gmail.com:465)
  secret 'App password'
  password=$answer
  case $smtp in smtp.gmail.com*) password=$(printf '%s' "$password" | tr -d ' ') ;; esac
  [ -n "$password" ] || { say 'Without a password no mail can be sent'; exit 1; }
  case $smtp in *:465) scheme=smtps ;; *) scheme=smtp ;; esac
  say ''
  token=''
  profile=''
  if [ "$own" = y ]; then
    say "The container $tunnel runs already, so it stays as it is."
  else
    say 'The token of the tunnel, from Cloudflare: Zero Trust, Networks, Tunnels'
    secret 'Token'
    token=$answer
    [ -n "$token" ] || { say 'Without the token nobody reaches the server'; exit 1; }
    profile=tunnel
  fi
  say ''
  say 'Where the data is kept: a folder that you can look into, or the word players for a volume inside Docker'
  data=$(ask 'Data' ./data)
  key=$(od -An -v -tx1 -N24 /dev/urandom | tr -d ' \n')
  [ ! -f .env ] || cp -p .env ".env.old-$(date +%s)"
  cat > .env << END
PUBLIC_URL=https://$domain
SITE_URL=https://vaivikop.github.io/factory-life-releases/
TUNNEL_TOKEN=$token
COMPOSE_PROFILES=$profile
ADMIN_KEY=$key
SMTP_URL=$scheme://$(code "$mail"):$(code "$password")@$smtp
MAIL_FROM=FACTORY LIFE <$mail>
DATA_PATH=$data
BACKUP_PATH=./backups
DOWNLOADS_PER_LINK=3
LINK_DAYS=7
END
fi

if grep -v '^#' .env | grep -q CHANGE_ME; then
  say 'These values in .env are still missing:'
  grep -v '^#' .env | grep CHANGE_ME | sed 's/=.*//; s/^/  /'
  exit 1
fi

# the files in the data folder belong to you, and never to root
as=1000:1000
data=$(value DATA_PATH)
data=${data:-./data}
case $data in
  */* | .*)
    mkdir -p "$data"
    if [ "$(id -u)" = 0 ]; then chown -R "$as" "$data"; else as=$(id -u):$(id -g); fi
    ;;
esac
{ grep -v '^RUN_AS=' .env; say "RUN_AS=$as"; } > .env.new
mv .env.new .env

docker network inspect "$net" > /dev/null 2>&1 || docker network create "$net" > /dev/null
if [ "$own" = y ]; then docker network connect "$net" "$tunnel" > /dev/null 2>&1 || true; fi

say ''
say 'Starting. The first time takes a minute.'
docker compose up -d --build
i=0
until docker compose exec -T api wget -qO- http://127.0.0.1:8080/health > /dev/null 2>&1; do
  i=$((i + 1))
  [ $i -lt 30 ] || { docker compose logs --tail 20 api; say 'It does not answer. The reason stands above.'; exit 1; }
  sleep 1
done
sleep 4
say ''
say 'The server runs. No port is open, only the tunnel reaches it.'
docker compose logs --no-log-prefix api | grep '^mail account' | tail -1 || true
say ''
say 'In Cloudflare (Zero Trust, Networks, Tunnels, your tunnel, Public Hostname):'
say "  Hostname  $(value PUBLIC_URL | sed 's#^https://##')"
say '  Service   HTTP   factory-life-api:8080'
say ''
say "Test it in a browser:   $(value PUBLIC_URL)/health"
say "Your list of players:   $(value PUBLIC_URL)/admin"
say "Your key for the list:  $(value ADMIN_KEY)"
say "Your data:              $data"
say 'A backup:               sh backup.sh'
say ''
say 'Keep the key for yourself. It also stands in .env'
