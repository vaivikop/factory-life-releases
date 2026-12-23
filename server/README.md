# The server behind the sign-up form

People enter their name and mail address on the [website](https://vaivikop.github.io/factory-life-releases/). This small program stores that, and sends each of them a personal download link by mail. It also takes the reviews, bug reports and ideas that players send from inside the game. Whoever has the key sees both lists. The game files and all updates stay on GitHub.

## You need

- A Linux server with [Docker](https://docs.docker.com/engine/install/). The smallest one is enough
- A domain at Cloudflare and a tunnel: Zero Trust, Networks, Tunnels, Create a tunnel, Cloudflared. Copy its **token**
- A mail account for sending, and its password. With Gmail: switch on two-step verification, then make an [app password](https://myaccount.google.com/apppasswords). **Take an account that is only for this,** because the password opens the whole mailbox

No port has to be open, and no certificate is needed: the server is only reachable through the tunnel.

## Start it

```
git clone --depth 1 https://github.com/vaivikop/factory-life-releases
cd factory-life-releases/server
sh setup.sh
```

The script asks for the address, the mail account, the token and the folder for the data. It writes all of it into `.env`, starts two containers in the network `cloudflared-vaivik-net`, and says whether the mail account works.

| Container            | What it does                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `factory-life-api`   | The server. It has no open port                                                                         |
| `cloudflared-vaivik` | The tunnel. If you have started it yourself with `docker run`, the script sees that and leaves it alone |

**In Cloudflare,** at your tunnel, add a public hostname:

|          |                                    |
| -------- | ---------------------------------- |
| Hostname | `api-factorylife.vaivik.in`        |
| Service  | `HTTP` and `factory-life-api:8080` |

Then open `https://api-factorylife.vaivik.in/health` in a browser. It says `{"ok":true}`. **Send that address to Vaivik.** The website shows the form as soon as it knows the address.

Without the script:

```
cp .env.example .env
mkdir data
docker network create cloudflared-vaivik-net
docker compose up -d --build
```

Replace every `CHANGE_ME` in `.env` before the last line, and set `RUN_AS` to your user, so that the server may write into `data`.

## Data and backups

The database is one file, `data/players.db`. Another place: `DATA_PATH` in `.env`. With `DATA_PATH=players` Docker keeps it in a volume of its own instead.

```
sh backup.sh
```

makes `backups/backup-factory-life-<unix time>.zip`, also while the server runs:

| In the file            |                                           |
| ---------------------- | ----------------------------------------- |
| `database/players.sql` | The database as text                      |
| `database/players.db`  | The database for putting it back, checked |
| `code/`                | This folder with `.env` and all settings  |

Every night at three, with `crontab -e`: `0 3 * * * cd /path/to/server && sh backup.sh`. Old backups are not deleted. Copy them to another computer now and then.

To put one back, on this or on a new server:

```
unzip backup-factory-life-1234567890.zip
cd backup-factory-life-1234567890/code
mkdir data && cp ../database/players.db data/
sh setup.sh
```

`.env` and the backups contain passwords and the data of people. Never put them on GitHub, and do not send them around.

## Later

|                                             |                                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| The list of players                         | `https://api-factorylife.vaivik.in/admin`, with the key from the script. Also as a table for Excel |
| New version of this program                 | `git pull && docker compose up -d --build`                                                         |
| Something is wrong                          | `docker compose logs --tail 50`                                                                    |
| Error 502 at Cloudflare                     | The service is not `factory-life-api:8080`, or the tunnel is in another network                    |
| The form does not send, but `/health` works | Bot protection or Access of Cloudflare stands in front of `/api/join`. Make an exception for it    |
| Something in `.env` has changed             | `docker compose up -d`                                                                             |

## How it treats data

|                  |                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Stored           | Name, mail, phone if given, answers, when they agreed, number of downloads                                                                |
| From the game    | What the player has written and seen before sending, the version, technical details if switched on, a mail address if they want an answer |
| Never stored     | Internet addresses, passwords, the links themselves (only their checksum)                                                                 |
| A link           | 3 downloads, 7 days. Opening it uses nothing up. The same mail address gets a new one, at most 4 a day                                    |
| Deleting         | Everybody can do it with the link in their mail. In the list there is a button for it                                                     |
| Against machines | A hidden field, 30 sign-ups an hour from one place                                                                                        |

**What it cannot do:** the files are public on GitHub, because the updater of the game needs them there. Whoever finds the release page can download without signing up.

`npm ci && npm test` walks through all of it. On GitHub every change is also tested in a real container.
