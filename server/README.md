# The server behind the sign-up form

People enter their name and mail address on the [website](https://vaivikop.github.io/factory-life-releases/). This small program stores that, sends each of them a personal download link by mail, and shows the list to whoever has the key. The game files and all updates stay on GitHub.

## You need

- A Linux server with [Docker](https://docs.docker.com/engine/install/). The smallest one is enough
- An address that points to it, for example `api.yourdomain.com` (an A record with the address of the server)
- A mail account for sending, and its password. With Gmail: switch on two-step verification, then make an [app password](https://myaccount.google.com/apppasswords). **Take an account that is only for this,** because the password opens the whole mailbox

## Start it

```
git clone --depth 1 https://github.com/vaivikop/factory-life-releases
cd factory-life-releases/server
sh setup.sh
```

The script asks for the address, the mail account and the port, starts everything, and says whether the mail account works. The container listens on port **45080** of the server.

It also asks whether something on the server already does https:

- **No:** it starts [Caddy](https://caddyserver.com) next to it, which gets a certificate by itself. The ports 80 and 443 have to be open
- **Yes** (nginx, Caddy, Cloudflare Tunnel, Coolify and so on): it prints the lines that you need. If your proxy runs in a container of its own, it cannot reach `127.0.0.1`: set `BIND=172.17.0.1` in `.env` and send it to `172.17.0.1:45080`

Then open `https://your-address/health` in a browser. It says `{"ok":true}`. **Send that address to Vaivik.** The website shows the form as soon as it knows the address.

Without the script: copy `.env.example` to `.env`, fill it in, then `docker compose up -d --build`.

## Later

| | |
|---|---|
| The list of players | `https://your-address/admin`, with the key from the script. Also as a table for Excel |
| New version of this program | `git pull && docker compose up -d --build` |
| Something is wrong | `docker compose logs --tail 50` |
| Another port | `HOST_PORT` in `.env`, then `docker compose up -d` |
| Backup | `docker compose stop && docker compose cp api:/data ./backup && docker compose start` |
| **Never** | `docker compose down -v`. The `-v` deletes the list |

`.env` and the backup contain passwords and the data of people. Never put them on GitHub, and do not send them around.

## How it treats data

| | |
|---|---|
| Stored | Name, mail, phone if given, answers, when they agreed, number of downloads |
| Never stored | Internet addresses, passwords, the links themselves (only their checksum) |
| A link | 3 downloads, 7 days. Opening it uses nothing up. The same mail address gets a new one, at most 4 a day |
| Deleting | Everybody can do it with the link in their mail. In the list there is a button for it |
| Against machines | A hidden field, 30 sign-ups an hour from one place |

**What it cannot do:** the files are public on GitHub, because the updater of the game needs them there. Whoever finds the release page can download without signing up.

`npm ci && npm test` walks through all of it. On GitHub every change is also tested in a real container.
