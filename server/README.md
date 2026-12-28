# FACTORY LIFE server

The small server behind [the website](https://vaivikop.github.io/factory-life-releases/) and the game. It

- stores sign-ups and sends each of them a personal download link by mail,
- gives out the game itself behind these links,
- takes reviews, bug reports and ideas that players send from inside the game,
- introduces friends who want to play together, and keeps the factories they have together,
- shows everything in an [admin panel](#admin-panel) that opens with your key only.

A new version is published on GitHub as before, because the game updates itself from there. The server looks for it every ten minutes, fetches it, compares its checksum, and gives it out from then on. Nothing has to be copied by hand.

- [How it fits together](#how-it-fits-together)
- [Before you start](#before-you-start)
- [Settings](#settings)
- [Deploy with Portainer](#deploy-with-portainer)
- [Deploy with Docker Compose](#deploy-with-docker-compose)
- [Connect Cloudflare](#connect-cloudflare)
- [Check it](#check-it)
- [Admin panel](#admin-panel)
- [Everyday work](#everyday-work)
- [Backups](#backups)
- [Security](#security)
- [API](#api)
- [When something is wrong](#when-something-is-wrong)
- [Development](#development)

## How it fits together

```mermaid
flowchart LR
  V[Visitor or game] -->|https| C[Cloudflare]
  C --> T[cloudflared-vaivik]
  subgraph cloudflared-vaivik-net
    T --> A[factory-life-api]
  end
  subgraph factory-life-internal
    A --> D[(factory-life-mysql)]
    B[factory-life-backup] --> D
  end
  A -->|SMTP| M[Mail server]
```

| Container | Image | What it does | Folder on the server |
|---|---|---|---|
| `factory-life-api` | `factory-life-api`, built from [Dockerfile](Dockerfile) | The API, the game files and the admin panel, on port 8080 inside its networks | volume `factory-life-files`, about 300 MB. It fills itself and needs no backup |
| `factory-life-mysql` | `mysql:8.4` | The database | `DATA_PATH/mysql` |
| `factory-life-backup` | `factory-life-backup`, built from [Dockerfile](Dockerfile) | One backup every night | `BACKUP_PATH` |
| `cloudflared-vaivik` | `cloudflare/cloudflared` | The tunnel, the only way in | none |

No container opens a port on the server.

## Before you start

You need:

1. A Linux server with Docker 24 or newer, and about 1 GB of free memory. Portainer if you like
2. A domain at Cloudflare, and a tunnel with its token: Zero Trust, Networks, Tunnels
3. A mail account for sending. With Gmail: switch on two-step verification, then make an [app password](https://myaccount.google.com/apppasswords). Take an account that is only for this, because the password opens the whole mailbox

Then, once on the server:

```bash
# the network that the tunnel and the API share
docker network create cloudflared-vaivik-net

# this repository, with its empty folders for data and backups
sudo git clone https://github.com/vaivikop/factory-life-releases /opt/factory-life-releases
```

If the network exists already, Docker says so, and that is fine.

The folders are `/opt/factory-life-releases/server/data` and `/opt/factory-life-releases/server/backups`. Any other place works too. Rights do not have to be set: MySQL takes over its own folder, and backups belong to whoever owns the folder they are in.

## Settings

All of them are environment variables. [.env.example](.env.example) has them ready to copy.

| Variable | Needed | Default | Meaning |
|---|---|---|---|
| `PUBLIC_URL` | yes | | Address of this server from outside, with https. The links in the mails begin with it |
| `ADMIN_KEY` | yes | | Opens the admin panel at `/admin`. At least 24 characters: `openssl rand -hex 24` |
| `MYSQL_PASSWORD` | yes | | Password of the API for its database: `openssl rand -hex 24` |
| `MYSQL_ROOT_PASSWORD` | yes | | Password of the administrator of MySQL, another one |
| `MYSQL_DATABASE` | | `factory_life` | Name of the database |
| `MYSQL_USER` | | `factory_life` | Name of the API in MySQL |
| `SMTP_HOST` | | `smtp.gmail.com` | Mail server |
| `SMTP_PORT` | | `465` | `465` with `SMTP_SECURE=true`, `587` with `SMTP_SECURE=false` |
| `SMTP_SECURE` | | `true` | `true`: encrypted from the start. `false`: the connection must switch to encryption (STARTTLS) before the password is sent |
| `SMTP_USER` | yes | | User name, with Gmail the whole address |
| `SMTP_PASSWORD` | yes | | With Gmail the app password |
| `SMTP_FROM` | yes | | Address that the mails come from, with Gmail the same as `SMTP_USER` |
| `TUNNEL_TOKEN` | with the tunnel | | Token of the Cloudflare tunnel |
| `COMPOSE_PROFILES` | | | `tunnel` starts `cloudflared-vaivik` in this stack. Leave it empty if you run that container yourself |
| `DATA_PATH` | | `./data` | Folder for the database. **In Portainer always a full path** |
| `BACKUP_PATH` | | `./backups` | Folder for the backups. **In Portainer always a full path** |
| `BUILD_CONTEXT` | web editor only | `.` | Where the images are built from, see [Deploy with Portainer](#deploy-with-portainer) |
| `BACKUP_TIME` | | `21:30` | When the backup is made, in UTC. 21:30 is three at night in India |
| `SITE_URL` | | the website | The only website that may send sign-ups |
| `DOWNLOADS_PER_LINK` | | `3` | How often a link works |
| `LINK_DAYS` | | `7` | How long a link works |
| `TURN_KEY_ID`, `TURN_KEY_TOKEN` | | | A relay for [playing together](#playing-together). It can cost money, and most people never need it |

`MYSQL_*` count when the database is created for the first time. [Changing them later](#change-a-password) takes one more step.

## Deploy with Portainer

1. **Stacks, Add stack.** Name: `factory-life`
2. Build method: **Repository**

   | Field | Value |
   |---|---|
   | Repository URL | `https://github.com/vaivikop/factory-life-releases` |
   | Repository reference | `refs/heads/main` |
   | Compose path | `server/compose.yaml` |

3. **Environment variables, Advanced mode:** paste the content of [.env.example](.env.example) and fill in the empty ones, without quotation marks. `DATA_PATH` and `BACKUP_PATH` have to be full paths, for example `/opt/factory-life-releases/server/data`. Portainer keeps its own copy of the repository, and a relative path would point into that
4. **Deploy the stack.** The first time takes two or three minutes: the images are built, and MySQL creates its files

**With the web editor instead of the repository:** choose *Web editor*, paste [compose.yaml](compose.yaml), and add one more variable, so that Portainer knows where to build from:

```
BUILD_CONTEXT=https://github.com/vaivikop/factory-life-releases.git#main:server
```

To update, paste the new file and choose **Update the stack**.

**Update:** open the stack, **Pull and redeploy**. The data stays, and new tables and columns are added by themselves.

**Coming from the version with SQLite?** Remove the old stack first, because the containers have other names now. `cloudflared-vaivik` may stay if you have started it yourself.

## Deploy with Docker Compose

```bash
cd /opt/factory-life-releases/server
sudo cp .env.example .env
sudo nano .env
sudo docker compose up -d --build --wait
```

**Update:** `sudo git pull && sudo docker compose up -d --build --wait`

## Connect Cloudflare

At your tunnel, under **Public hostnames**:

| Field | Value |
|---|---|
| Hostname | the address in `PUBLIC_URL`, without https |
| Service type | `HTTP` |
| Service URL | `factory-life-api:8080` |

Do not put Cloudflare Access or a bot challenge in front of `/api/` and `/health`. The website and the game could not answer it.

## Check it

| Look at | It should say |
|---|---|
| `docker ps` | `factory-life-api` and `factory-life-mysql` are `healthy` |
| `docker logs factory-life-api` | `mail account works` and `listening on port 8080`, and no line that begins with `files:` |
| `https://your-address/health` | `{"ok":true}`. It asks the database as well |
| `https://your-address/admin`, page **Server** | Only green points, and the version of the game that players get. The first time it takes a minute or two until the game has been fetched |

The website asks `/health` by itself, and shows its form as soon as the answer is right.

## Admin panel

`https://your-address/admin`, with `ADMIN_KEY`.

| Page | What is there |
|---|---|
| Overview | Players, downloads, who would pay and how much, the rating, sign-ups and downloads of the last 30 days, and what happened last |
| Game | How the game is played, from players who have allowed it: who plays now, players each day, how long, who comes back, how far they get, where new players stop, what they use, computers and pictures a second, errors. For a week, a month, three months or a year |
| Website | Visits, where they come from, and how many of them open the form and sign up |
| Players | Everybody who has signed up. Search, filter, sort, send a new link, delete, save for Excel, copy the addresses of those who want news |
| Feedback | Opinions, reviews, bugs and ideas from the game, and what the short questions say all together. Answer by mail, tick off, delete, save for Excel |
| Server | Database, mail account, game files, and since when it runs |

It keeps itself up to date every minute.

**Who can open it:** only somebody with `ADMIN_KEY`. After signing in, a cookie that scripts and other websites cannot use keeps the panel open for twelve hours, or until **Sign out**. After ten wrong keys in an hour from one address, even the right one has to wait. The panel never stores the key in the browser.

**A second lock, if you like:** Cloudflare can ask for a code by mail before the page even opens. Zero Trust, Access, Applications, **Add**, self-hosted, your address with the path `admin`, and a policy *Allow* with your own mail address. Only for the path `admin`, never for the whole address: the website and the game could not answer it.

## Playing together

From version 1.5 on, friends play in one factory. This server introduces them:

1. The host opens a game and gets a code like `KESTREL-4827`
2. A friend types the code. Both computers tell each other through this server how they can be reached
3. From then on they talk directly, encrypted, and nothing of the game comes by here

The rooms are in memory only. Nothing about them is written into the database or a log, and a restart does not end games that are running. The panel shows how many games are open.

**A factory that stays** (from version 1.7.1 of the game on) is saved here, so that each of the friends can go on with it, also alone, and always with the same code:

- One of them is the host and has the true factory. Their game saves it here every minute. When they go, the next one who opens it is the host
- Who may open it is decided once, by somebody who belongs to it. The code alone only allows to ask
- Nothing is replaced without a word: a version that does not follow the last one is refused, and the game shows both
- The newest ten versions stay, and the last one of each of 14 days. Only the owner can go back to one, or delete the factory
- One of them takes 10 to 20 KB, all its older versions together about 300 KB. That is a guess from careers up to level 20. The panel shows how many there are

Games up to 1.7.0 do not notice any of this. **For an update you do nothing but Pull and redeploy**: the three tables `factories`, `factory_people` and `factory_saves` make themselves.

**A relay, only if you need it.** A few networks, mostly in companies and with some mobile providers, allow no direct connection. For those, Cloudflare can pass the data on:

1. In the Cloudflare dashboard open **Realtime**, **TURN**, and create a key
2. Put its id into `TURN_KEY_ID` and its token into `TURN_KEY_TOKEN`, and deploy again

The game uses it only when there is no direct way. Cloudflare asks for money for what goes through it: 0.05 dollars for a gigabyte when this was written, and one player needs about 0.1 gigabytes an hour. Without the two settings everything else works, and nothing costs anything.

## Everyday work

| Task | How |
|---|---|
| See sign-ups and feedback | In the [admin panel](#admin-panel) |
| Somebody has not got the mail | **Players**, **Send link** |
| Delete somebody | **Players**, **Delete**. People can also do it themselves with the link in their mail |
| Publish a new version of the game | Nothing to do here: the server finds it within ten minutes. Faster with the button on the page **Server** |
| Read the log | `docker logs --tail 100 factory-life-api` |
| Open the database | `docker exec -it factory-life-mysql sh -c 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"'` |

### Change a password

`ADMIN_KEY` and `SMTP_*`: change the variable and deploy again.

`MYSQL_PASSWORD` is stored in the database as well. Change it there first, then change the variable and deploy again:

```bash
docker exec -it factory-life-mysql mysql -uroot -p -e "ALTER USER 'factory_life'@'%' IDENTIFIED BY 'the new password';"
```

## Backups

Every night `factory-life-backup` writes one file into `BACKUP_PATH`:

```
backup-factory-life-<unix time>.zip
├── database/factory_life.sql   the tables, as mysqldump writes them
└── code/                       this folder, without any passwords
```

- **One right now:** `docker exec factory-life-backup backup`
- **They are not deleted by themselves.** An empty one is 32 KB. Copy them to another computer now and then: a backup on the same disk does not survive the disk
- **Older versions of factories** (the table `factory_saves`) are not in it, only the newest one of each. Otherwise every night would copy all of them again
- **The settings are not in it,** because they are secret. Keep a copy of them in a password manager

### Put a backup back

Into a running stack, over what is there:

```bash
cd /opt/factory-life-releases/server/backups
unzip -p backup-factory-life-1234567890.zip '*/database/factory_life.sql' \
  | docker exec -i factory-life-mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
```

On a new server: deploy as above, then the same command. Into a database that you have emptied by hand: `docker restart factory-life-api` afterwards, so that it makes the table which is not in the backup.

## Security

- **One way in.** No port is open. Only the tunnel reaches the API, and only the API and the backup reach the database, in a network without a way to the internet
- **Few rights.** The API runs as an ordinary user on a read-only file system, without Linux capabilities. It uses a MySQL account that knows this one database
- **The lists need the key.** Ten wrong tries in an hour from one address, and it has to wait
- **Passwords** are never written into a log, an image or a backup. Whoever may use Docker or Portainer on the server can read them, so keep that to people you trust
- **Always encrypted.** Whoever comes with `http://` is sent to `https://` before anything is read, and browsers remember that for a year
- **Mails** only leave over an encrypted connection
- **Only the game and your website may write.** A browser always says from which website it comes. Every other website is refused
- **Limits for one visitor,** and a home with many IPv6 addresses counts as one: 30 sign-ups an hour, 4 links a day for one mail address, 20 messages an hour, 30 games opened an hour, 40 wrong codes an hour, 60 times into a factory an hour, 10 new factories a day, 100 new players a day
- **Limits for all together:** 400 mails, 2000 messages and 2000 new factories a day, 20,000 factories in all. More would lock a Gmail account. The page **Server** of the panel shows when it was reached. A restart begins to count anew
- **No links in names,** because the name stands in the mail
- **Never put `.env`, `data` or `backups` on GitHub.** `.gitignore` keeps them out

What everybody can reach, and why it cannot be locked:

| Address | Who needs it | What a stranger gets |
|---|---|---|
| `/health` | The website | "It runs" |
| `/api/join`, `/api/hit` | The website | Nothing. They can only send something |
| `/api/feedback`, `/api/stats` | The game | Nothing. They can only send something |
| `/api/room/…` | The game | Without a code nothing. With a code they can knock, and the host decides |
| `/api/factory/…` | The game | Without a code nothing. With a code they can ask to come in, and hear whether somebody is there. Who belongs to it, they do not hear |
| `/d/…`, `/get/…` | Players with a link from their mail | Nothing without the link |
| `/admin` | You | An empty page that asks for the key |

**There is no secret key in the game,** and that is on purpose: everybody who has the game could read it out. So somebody who tries hard can send invented numbers or messages. The limits keep that small, and nobody can read anything that way.

What is stored about people:

| | |
|---|---|
| Sign-up | Name, mail address, phone number if given, answers, when they agreed, number of downloads |
| Feedback | The text, which the player has seen before sending it, the version of the game, technical details if switched on, a mail address if they want an answer |
| Numbers of the game | Only after a yes in the game: a random number instead of a name, version, Windows, graphics card, memory, screen, minutes, level, orders, money in the game, how far the guide has come, how often something was done, pictures a second, errors. Switching it off in the game deletes all of it, and what has not been used for 18 months is deleted by itself |
| Visits of the website | How many each day, and from which other website. No cookies, nothing about the visitor |
| Links | Only a checksum of the link, so that nobody can use it who reads the database |
| Downloads | Which file, which version, and when |
| Playing together | Nothing. The two descriptions of how to reach each other, which contain internet addresses, are in memory for up to three minutes |
| Factories of friends | The saved factory with older versions, and for each who belongs to it the name in the game, colour, figure, last visit, and a checksum of a secret number of their game. What they did, in numbers. Names of those who ask to come in, for 30 days. Deleted by the owner at once, and after a year without anybody by itself |
| Never | Internet addresses |

**What it cannot do:** the mails lead to this server only. But the game updates itself from its public release page, so whoever finds that page can download without signing up.

## API

| Request | Answer |
|---|---|
| `GET /health` | `200 {"ok":true}`, or `503` when the database does not answer |
| `POST /api/join` | Sign-up from the website: `name`, `email`, `phone`, `pay` (`yes`, `maybe`, `no`), `amount`, `currency` (`INR`, `USD`), `agree`, `news`. `422` says what is wrong with which field |
| `POST /api/feedback` | From the game: `kind` (`review`, `bug`, `idea`, `survey`), `text`, `title`, `rating` (1 to 5), `email`, `version`, and with `survey` the `answers` |
| `POST /api/stats` | From the game, after a yes: numbers since it was started. A later report takes the place of the one before |
| `POST /api/stats/forget` | From the game: deletes everything of `id` |
| `POST /api/hit` | From the website: `what` (`home`, `form`, `sent`) and `source`, the name of the website somebody comes from |
| `POST /api/room/open`, `/host`, `/look`, `/knock`, `/answer` | Introduces friends who [play together](#playing-together) |
| `POST /api/factory/mine`, `/new`, `/open`, `/save`, `/close`, `/keep`, `/let`, `/drop`, `/leave`, `/code`, `/rule`, `/old`, `/back`, `/delete` | Factories that friends have together. Always with `key`, the secret number of the game, which is never stored and never written into a log |
| `GET /d/<link>` | Page behind a download link, with `POST /d/<link>/get` and `POST /d/<link>/forget` |
| `GET /get/<seal>/<file>` | The file itself. The address comes from the page above, works for six hours, and an interrupted download goes on where it was |
| `GET /admin` | The admin panel |
| `POST /admin/login`, `/admin/logout` | Signing in with `{"key": "..."}`, for the panel |
| `GET /admin/overview` | Numbers of the last 30 days, and the state of the server |
| `GET /admin/stats?days=30` | Everything on the pages Game and Website, for 7, 30, 90 or 365 days |
| `POST /admin/players/<id>/link` | Sends a new link |
| `POST /admin/feedback/<id>/done`, `/open` | Ticks a message off, or opens it again |
| `POST /admin/files` | Looks for a new version now |
| `GET /admin/players`, `/admin/feedback`, both also with `.csv` | The lists |
| `DELETE /admin/players/<id>`, `/admin/feedback/<id>` | Deletes one entry |

Everything below `/admin/` needs the cookie of the panel, or `Authorization: Bearer <ADMIN_KEY>` for your own scripts.

## When something is wrong

Start with `docker ps -a` and `docker logs --tail 50 factory-life-api`.

| What you see | Why, and what helps |
|---|---|
| Portainer: `set MYSQL_PASSWORD` or a similar word | That variable is empty. Fill it in and deploy again |
| `network cloudflared-vaivik-net declared as external, but could not be found` | `docker network create cloudflared-vaivik-net` |
| `The container name "/cloudflared-vaivik" is already in use` | You run the tunnel yourself. Leave `COMPOSE_PROFILES` empty, or remove your container: `docker rm -f cloudflared-vaivik` |
| Cloudflare shows error 502 | The API is not running, or the service at the tunnel is not `factory-life-api:8080` |
| Cloudflare shows error 1033 | The tunnel is not running. `docker logs cloudflared-vaivik` |
| `MySQL at factory-life-mysql: ER_ACCESS_DENIED_ERROR` | `MYSQL_PASSWORD` is not the one from the first start. [Change it](#change-a-password), or, only if nothing is stored yet, delete `DATA_PATH/mysql` and deploy again |
| `factory-life-mysql` never becomes healthy | `docker logs factory-life-mysql`. Most often the disk is full, or `DATA_PATH/mysql` holds files of something else |
| `mail account does NOT work: Invalid login` | With Gmail it has to be an app password, and `SMTP_USER` the whole address |
| `mail account does NOT work: ... timeout` | Many hosting companies block port 465 or 587. Ask them, or use another `SMTP_PORT` |
| `files: ...` in the log, or a red point at **Game files** | The server cannot reach github.com, or the disk is full. Players are asked to try again, and lose no download. It tries again every ten minutes |
| `/health` works, but the website shows no form | `SITE_URL` is wrong, or a bot protection of Cloudflare stands in front |

## Development

```bash
docker run -d --name test-mysql -p 3306:3306 -e MYSQL_DATABASE=factory_life_test \
  -e MYSQL_USER=factory_life -e MYSQL_PASSWORD=test -e MYSQL_ROOT_PASSWORD=test mysql:8.4
npm ci
npm test
```

| File | |
|---|---|
| `server.mjs` | Everything about requests and mails |
| `rooms.mjs` | Introduces friends who play together |
| `factories.mjs` | The rules for factories that friends have together. Knows nothing about MySQL or requests, so the game runs the same file in its tests |
| `db.mjs` | Everything about the database, with its tables |
| `stats.mjs` | Numbers of the game and visits of the website: what is accepted, its tables, and what the panel shows |
| `files.mjs` | Fetches the game, checks it, and gives it out |
| `public/` | The admin panel, and the style of the pages behind the links |
| `Dockerfile`, `compose.yaml` | Both images, and the stack |
| `data/`, `backups/` | Empty here, filled on the server |

On GitHub every change runs through [the tests](../.github/workflows/server.yml) with a real MySQL, starts the whole stack, restores a backup, and deploys it with a real Portainer.
