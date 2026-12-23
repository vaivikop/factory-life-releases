# FACTORY LIFE server

The small server behind [the website](https://vaivikop.github.io/factory-life-releases/) and the game. It

- stores sign-ups and sends each of them a personal download link by mail,
- takes reviews, bug reports and ideas that players send from inside the game,
- shows both lists to whoever has the admin key.

The files of the game and all updates stay on GitHub.

- [How it fits together](#how-it-fits-together)
- [Before you start](#before-you-start)
- [Settings](#settings)
- [Deploy with Portainer](#deploy-with-portainer)
- [Deploy with Docker Compose](#deploy-with-docker-compose)
- [Connect Cloudflare](#connect-cloudflare)
- [Check it](#check-it)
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

| Container             | Image                                                      | What it does                                                 | Folder on the server |
| --------------------- | ---------------------------------------------------------- | ------------------------------------------------------------ | -------------------- |
| `factory-life-api`    | `factory-life-api`, built from [Dockerfile](Dockerfile)    | The API and the admin page, on port 8080 inside its networks | none                 |
| `factory-life-mysql`  | `mysql:8.4`                                                | The database                                                 | `DATA_PATH/mysql`    |
| `factory-life-backup` | `factory-life-backup`, built from [Dockerfile](Dockerfile) | One backup every night                                       | `BACKUP_PATH`        |
| `cloudflared-vaivik`  | `cloudflare/cloudflared`                                   | The tunnel, the only way in                                  | none                 |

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

| Variable              | Needed          | Default          | Meaning                                                                                                                    |
| --------------------- | --------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`          | yes             |                  | Address of this server from outside, with https. The links in the mails begin with it                                      |
| `ADMIN_KEY`           | yes             |                  | Opens the lists at `/admin`. At least 24 characters: `openssl rand -hex 24`                                                |
| `MYSQL_PASSWORD`      | yes             |                  | Password of the API for its database: `openssl rand -hex 24`                                                               |
| `MYSQL_ROOT_PASSWORD` | yes             |                  | Password of the administrator of MySQL, another one                                                                        |
| `MYSQL_DATABASE`      |                 | `factory_life`   | Name of the database                                                                                                       |
| `MYSQL_USER`          |                 | `factory_life`   | Name of the API in MySQL                                                                                                   |
| `SMTP_HOST`           |                 | `smtp.gmail.com` | Mail server                                                                                                                |
| `SMTP_PORT`           |                 | `465`            | `465` with `SMTP_SECURE=true`, `587` with `SMTP_SECURE=false`                                                              |
| `SMTP_SECURE`         |                 | `true`           | `true`: encrypted from the start. `false`: the connection must switch to encryption (STARTTLS) before the password is sent |
| `SMTP_USER`           | yes             |                  | User name, with Gmail the whole address                                                                                    |
| `SMTP_PASSWORD`       | yes             |                  | With Gmail the app password                                                                                                |
| `SMTP_FROM`           | yes             |                  | Address that the mails come from, with Gmail the same as `SMTP_USER`                                                       |
| `TUNNEL_TOKEN`        | with the tunnel |                  | Token of the Cloudflare tunnel                                                                                             |
| `COMPOSE_PROFILES`    |                 |                  | `tunnel` starts `cloudflared-vaivik` in this stack. Leave it empty if you run that container yourself                      |
| `DATA_PATH`           |                 | `./data`         | Folder for the database. **In Portainer always a full path**                                                               |
| `BACKUP_PATH`         |                 | `./backups`      | Folder for the backups. **In Portainer always a full path**                                                                |
| `BUILD_CONTEXT`       | web editor only | `.`              | Where the images are built from, see [Deploy with Portainer](#deploy-with-portainer)                                       |
| `BACKUP_TIME`         |                 | `21:30`          | When the backup is made, in UTC. 21:30 is three at night in India                                                          |
| `SITE_URL`            |                 | the website      | The only website that may send sign-ups                                                                                    |
| `DOWNLOADS_PER_LINK`  |                 | `3`              | How often a link works                                                                                                     |
| `LINK_DAYS`           |                 | `7`              | How long a link works                                                                                                      |

`MYSQL_*` count when the database is created for the first time. [Changing them later](#change-a-password) takes one more step.

## Deploy with Portainer

1. **Stacks, Add stack.** Name: `factory-life`
2. Build method: **Repository**

   | Field                | Value                                               |
   | -------------------- | --------------------------------------------------- |
   | Repository URL       | `https://github.com/vaivikop/factory-life-releases` |
   | Repository reference | `refs/heads/main`                                   |
   | Compose path         | `server/compose.yaml`                               |

3. **Environment variables, Advanced mode:** paste the content of [.env.example](.env.example) and fill in the empty ones, without quotation marks. `DATA_PATH` and `BACKUP_PATH` have to be full paths, for example `/opt/factory-life-releases/server/data`. Portainer keeps its own copy of the repository, and a relative path would point into that
4. **Deploy the stack.** The first time takes two or three minutes: the images are built, and MySQL creates its files

**With the web editor instead of the repository:** choose _Web editor_, paste [compose.yaml](compose.yaml), and add one more variable, so that Portainer knows where to build from:

```
BUILD_CONTEXT=https://github.com/vaivikop/factory-life-releases.git#main:server
```

To update, paste the new file and choose **Update the stack**.

**Update:** open the stack, **Pull and redeploy**. The data stays.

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

| Field        | Value                                      |
| ------------ | ------------------------------------------ |
| Hostname     | the address in `PUBLIC_URL`, without https |
| Service type | `HTTP`                                     |
| Service URL  | `factory-life-api:8080`                    |

Do not put Cloudflare Access or a bot challenge in front of `/api/` and `/health`. The website and the game could not answer it.

## Check it

| Look at                        | It should say                                             |
| ------------------------------ | --------------------------------------------------------- |
| `docker ps`                    | `factory-life-api` and `factory-life-mysql` are `healthy` |
| `docker logs factory-life-api` | `mail account works` and `listening on port 8080`         |
| `https://your-address/health`  | `{"ok":true}`. It asks the database as well               |
| `https://your-address/admin`   | The lists, after you have entered `ADMIN_KEY`             |

The website asks `/health` by itself, and shows its form as soon as the answer is right.

## Everyday work

| Task                      | How                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| See sign-ups and feedback | `https://your-address/admin`. The button above the table saves it for Excel                              |
| Delete somebody           | The button at the end of the line. People can also do it themselves with the link in their mail          |
| Read the log              | `docker logs --tail 100 factory-life-api`                                                                |
| Open the database         | `docker exec -it factory-life-mysql sh -c 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"'` |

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
├── database/factory_life.sql   all tables, as mysqldump writes them
└── code/                       this folder, without any passwords
```

- **One right now:** `docker exec factory-life-backup backup`
- **They are not deleted by themselves.** An empty one is 32 KB. Copy them to another computer now and then: a backup on the same disk does not survive the disk
- **The settings are not in it,** because they are secret. Keep a copy of them in a password manager

### Put a backup back

Into a running stack, over what is there:

```bash
cd /opt/factory-life-releases/server/backups
unzip -p backup-factory-life-1234567890.zip '*/database/factory_life.sql' \
  | docker exec -i factory-life-mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
```

On a new server: deploy as above, then the same command.

## Security

- **One way in.** No port is open. Only the tunnel reaches the API, and only the API and the backup reach the database, in a network without a way to the internet
- **Few rights.** The API runs as an ordinary user on a read-only file system, without Linux capabilities. It uses a MySQL account that knows this one database
- **The lists need the key.** Ten wrong tries in an hour from one address, and it has to wait
- **Passwords** are never written into a log, an image or a backup. Whoever may use Docker or Portainer on the server can read them, so keep that to people you trust
- **Mails** only leave over an encrypted connection
- **Against machines:** a hidden field, 30 sign-ups an hour from one address, 4 links a day for one mail address
- **Never put `.env`, `data` or `backups` on GitHub.** `.gitignore` keeps them out

What is stored about people:

|          |                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-up  | Name, mail address, phone number if given, answers, when they agreed, number of downloads                                                               |
| Feedback | The text, which the player has seen before sending it, the version of the game, technical details if switched on, a mail address if they want an answer |
| Links    | Only a checksum of the link, so that nobody can use it who reads the database                                                                           |
| Never    | Internet addresses                                                                                                                                      |

**What it cannot do:** the files of the game are public on GitHub, because the updater needs them there. Whoever finds the release page can download without signing up.

## API

| Request                                                       | Answer                                                                                                                                                                            |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                                 | `200 {"ok":true}`, or `503` when the database does not answer                                                                                                                     |
| `POST /api/join`                                              | Sign-up from the website: `name`, `email`, `phone`, `pay` (`yes`, `maybe`, `no`), `amount`, `currency` (`INR`, `USD`), `agree`, `news`. `422` says what is wrong with which field |
| `POST /api/feedback`                                          | From the game: `kind` (`review`, `bug`, `idea`), `text`, `title`, `rating` (1 to 5), `email`, `version`                                                                           |
| `GET /d/<link>`                                               | Page behind a download link, with `POST /d/<link>/get` and `POST /d/<link>/forget`                                                                                                |
| `GET /admin`                                                  | Page for the lists                                                                                                                                                                |
| `GET /admin/players`, `/admin/players.csv`, `/admin/feedback` | The lists. They need `Authorization: Bearer <ADMIN_KEY>`                                                                                                                          |
| `DELETE /admin/players/<id>`, `/admin/feedback/<id>`          | Deletes one entry, with the same key                                                                                                                                              |

## When something is wrong

Start with `docker ps -a` and `docker logs --tail 50 factory-life-api`.

| What you see                                                                  | Why, and what helps                                                                                                                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portainer: `set MYSQL_PASSWORD` or a similar word                             | That variable is empty. Fill it in and deploy again                                                                                                                 |
| `network cloudflared-vaivik-net declared as external, but could not be found` | `docker network create cloudflared-vaivik-net`                                                                                                                      |
| `The container name "/cloudflared-vaivik" is already in use`                  | You run the tunnel yourself. Leave `COMPOSE_PROFILES` empty, or remove your container: `docker rm -f cloudflared-vaivik`                                            |
| Cloudflare shows error 502                                                    | The API is not running, or the service at the tunnel is not `factory-life-api:8080`                                                                                 |
| Cloudflare shows error 1033                                                   | The tunnel is not running. `docker logs cloudflared-vaivik`                                                                                                         |
| `MySQL at factory-life-mysql: ER_ACCESS_DENIED_ERROR`                         | `MYSQL_PASSWORD` is not the one from the first start. [Change it](#change-a-password), or, only if nothing is stored yet, delete `DATA_PATH/mysql` and deploy again |
| `factory-life-mysql` never becomes healthy                                    | `docker logs factory-life-mysql`. Most often the disk is full, or `DATA_PATH/mysql` holds files of something else                                                   |
| `mail account does NOT work: Invalid login`                                   | With Gmail it has to be an app password, and `SMTP_USER` the whole address                                                                                          |
| `mail account does NOT work: ... timeout`                                     | Many hosting companies block port 465 or 587. Ask them, or use another `SMTP_PORT`                                                                                  |
| `/health` works, but the website shows no form                                | `SITE_URL` is wrong, or a bot protection of Cloudflare stands in front                                                                                              |

## Development

```bash
docker run -d --name test-mysql -p 3306:3306 -e MYSQL_DATABASE=factory_life_test \
  -e MYSQL_USER=factory_life -e MYSQL_PASSWORD=test -e MYSQL_ROOT_PASSWORD=test mysql:8.4
npm ci
npm test
```

| File                         |                                                |
| ---------------------------- | ---------------------------------------------- |
| `server.mjs`                 | Everything about requests and mails            |
| `db.mjs`                     | Everything about the database, with its tables |
| `public/`                    | The admin page                                 |
| `Dockerfile`, `compose.yaml` | Both images, and the stack                     |
| `data/`, `backups/`          | Empty here, filled on the server               |

On GitHub every change runs through [the tests](../.github/workflows/server.yml) with a real MySQL, starts the whole stack, restores a backup, and deploys it with a real Portainer.
