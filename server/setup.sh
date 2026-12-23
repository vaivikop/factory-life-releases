#!/bin/sh
# Asks for everything the server needs, writes it into .env, and starts it. In this folder: sh setup.sh
set -eu
cd "$(dirname "$0")"
say() { printf '%s\n' "$*"; }
ask() {
  printf '%s%s: ' "$1" "${2:+ [$2]}" >&2
  IFS= read -r answer || exit 1
  printf '%s' "${answer:-${2:-}}"
}
# every sign as %xx, so that no password can break the address of the mail server
code() { printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n' | sed 's/../%&/g'; }

# is a port of this server taken? Without ss nobody knows, and the answer is no
taken() { command -v ss > /dev/null 2>&1 && ss -ltnH | awk '{print $4}' | grep -q ":$1\$"; }

command -v docker > /dev/null 2>&1 || { say 'Docker is missing: https://docs.docker.com/engine/install/'; exit 1; }
docker compose version > /dev/null 2>&1 || { say 'Docker is there, but too old: "docker compose" is missing'; exit 1; }

new=y
if [ -f .env ]; then new=$(ask 'There is a .env already. Fill it in again? y or n' n); fi
if [ "$new" = y ]; then
  say ''
  say 'The address of this server, for example api.yourdomain.com. It has to point here already.'
  domain=$(ask 'Address' | sed -e 's#^https*://##' -e 's#/.*$##')
  case $domain in *.*) ;; *) say 'That is not an address'; exit 1 ;; esac
  say ''
  say 'The mail account that sends the links. Gmail needs an app password: https://myaccount.google.com/apppasswords'
  mail=$(ask 'Mail address')
  case $mail in *@*.*) ;; *) say 'That is not a mail address'; exit 1 ;; esac
  smtp=$(ask 'Mail server' smtp.gmail.com:465)
  if [ -t 0 ]; then stty -echo; trap 'stty echo' EXIT INT TERM; fi
  password=$(ask 'App password (stays invisible)')
  if [ -t 0 ]; then stty echo; trap - EXIT INT TERM; fi
  case $smtp in smtp.gmail.com*) password=$(printf '%s' "$password" | tr -d ' ') ;; esac
  [ -n "$password" ] || { say ''; say 'Without a password no mail can be sent'; exit 1; }
  case $smtp in *:465) scheme=smtps ;; *) scheme=smtp ;; esac
  say ''
  say ''
  port=$(ask 'Outside port of the container' 45080)
  say ''
  guess=n
  if taken 443 || taken 80; then
    say 'The port 80 or 443 is taken, so something on this server already does https.'
    guess=y
  fi
  own=$(ask 'Does something on this server already do https (nginx, Caddy, Cloudflare)? y or n' $guess)
  proxy=1
  if [ "$own" = y ]; then
    [ "$(ask 'Is it Cloudflare? y or n' n)" = y ] && proxy=cloudflare
    profile=''
  else
    profile=https
  fi
  key=$(od -An -v -tx1 -N24 /dev/urandom | tr -d ' \n')
  [ ! -f .env ] || cp -p .env ".env.old-$(date +%Y%m%d%H%M%S)"
  umask 077
  cat > .env << END
PUBLIC_URL=https://$domain
SITE_URL=https://vaivikop.github.io/factory-life-releases/
TRUST_PROXY=$proxy
ADMIN_KEY=$key
SMTP_URL=$scheme://$(code "$mail"):$(code "$password")@$smtp
MAIL_FROM=FACTORY LIFE <$mail>
DOWNLOADS_PER_LINK=3
LINK_DAYS=7
HOST_PORT=$port
BIND=127.0.0.1
DOMAIN=$domain
COMPOSE_PROFILES=$profile
END
fi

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
value() { sed -n "s/^$1=//p" .env; }
say ''
say "The server runs on port $(value HOST_PORT)."
docker compose logs --no-log-prefix api | grep '^mail account' | tail -1 || true
say ''
if [ -z "$(value COMPOSE_PROFILES)" ]; then
  say 'Let your web server pass the address on:'
  say "  nginx   location / { proxy_pass http://127.0.0.1:$(value HOST_PORT); proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for; }"
  say "  Caddy   $(value DOMAIN) { reverse_proxy 127.0.0.1:$(value HOST_PORT) }"
  say "  Cloudflare Tunnel   http://localhost:$(value HOST_PORT)"
  say ''
fi
say "Test it in a browser:   $(value PUBLIC_URL)/health"
say "Your list of players:   $(value PUBLIC_URL)/admin"
say "Your key for the list:  $(value ADMIN_KEY)"
say 'Keep the key for yourself. It also stands in .env'
