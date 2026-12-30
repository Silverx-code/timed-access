# How timed-access works

## Overview

This is a small Node.js and Express app for giving people temporary access to one account from a shared list. Each person gets a unique invite URL. Opening the URL does not start the timer; pressing **Start** begins a 20-minute countdown. During that time, the invite holder can choose one account, which is then reserved for that invite.

## Project files

- `server.js` contains the web server, invite generation, route handlers, timer, and account selection logic.
- `public/index.html`, `public/styles.css`, and `public/app.js` make up the lightweight responsive invite frontend.
- `public/expired.html` and `public/unavailable.html` provide styled error screens for expired or invalid links.
- `accounts.csv` contains the available account names and passwords. Its first row is a header: `name,password`.
- `package.json` declares the Express dependency and the `npm start` command.
- `data.json` is created by the server and stores invite tokens and their state. It is not present until the app runs.
- `render.yaml` describes the Render Free web service.
- `/admin` is a password-protected page for monitoring invite usage.

## Starting the app

Install dependencies and start the server:

```sh
npm install
npm start
```

The default port is `3000`. Set `PORT` to use another port. `BASE_URL` controls the public URL printed for invite links; otherwise it defaults to `http://localhost:<PORT>`. Set it to the externally reachable address when people will open links from another device or network.

`INVITES` sets how many invite tokens to maintain. If it is unset or `0`, the app uses the number of accounts in `accounts.csv`. On startup it creates random tokens until `data.json` has that many entries; it does not remove existing tokens if the desired count is lowered.

## What happens on a request

1. On startup, the app reads `accounts.csv`, loads `data.json` if present, creates any missing invite tokens, saves the data, and prints one URL per token.
2. A request to `/t/:token` is checked against the invite store. Unknown tokens receive a 404 page. Started invites older than 20 minutes receive a 403 page. For valid tokens, the route returns invite state as JSON for the frontend.
3. For a new invite, the page explains the timer and shows a **Start** button. This avoids starting the clock just because a messaging app fetched the URL for a link preview.
4. Pressing **Start** sends a POST request. The server records the current time only if the invite has not already started, saves `data.json`, and redirects back to the invite page. The frontend then fetches the invite state.
5. While time remains, the page shows a countdown. If no account has been assigned, it lists accounts not already chosen by another invite.
6. Choosing a name sends a POST request. The server checks that the name exists, is still unclaimed, and that this invite has not already selected an account. A valid choice is saved and displayed with its password on subsequent visits to that invite.
7. At expiry, the middleware blocks the invite, including access to the account details.

## Stored data

`data.json` is an object keyed by random invite tokens. Each value may contain:

```json
{
  "start": 1790000000000,
  "account": "student01"
}
```

`start` is a JavaScript timestamp in milliseconds. `account` is added after a successful selection. The app writes the complete data object to disk after starting an invite or choosing an account.

## Routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/` | Show a landing page that tells visitors to use their personal invite link. |
| `GET` | `/t/:token` | Serve the invite frontend. |
| `GET` | `/api/t/:token` | Return invite state as JSON for the frontend. |
| `POST` | `/t/:token/start` | Start the 20-minute timer once. |
| `POST` | `/t/:token/pick` | Attempt to reserve an available account for the invite. |

All `/t/:token` routes pass through invite validation and expiry checks. Responses are marked `Cache-Control: no-store` so browsers and proxies should not cache credential pages. Static frontend assets are served from `/assets`.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port for the Express server. |
| `BASE_URL` | `http://localhost:<PORT>` | Base URL used when printing invite links. |
| `INVITES` | Number of accounts | Target number of invite tokens in `data.json`. |
| `DATA_DIR` | Project folder | Directory where the app stores `data.json`; set this to the persistent disk mount on Render. |
| `ACCOUNTS_CSV` | Contents of `accounts.csv` | Optional CSV text used instead of reading the local file. Use this as a private environment variable when deploying without credentials in Git. |
| `ADMIN_USER` | `admin` | Username for the monitoring page's HTTP Basic sign-in. |
| `ADMIN_PASSWORD` | None | Required password for `/admin`. Set a strong private value in the host's environment settings. |
| `RENDER_EXTERNAL_URL` | None | Set automatically by Render and used as the base URL for printed invite links. |

## Notes for operators

- Keep `accounts.csv` private: the app serves passwords to invite holders after they choose an account.
- Back up `data.json` if invite assignments need to survive a server move or recovery.
- Invite state is stored in one local JSON file. This is suitable for a simple single-process deployment; multiple server instances or simultaneous writes can lead to inconsistent state.
- Expiry is enforced by the server clock when a request arrives. The browser countdown is only a display; it does not control access.
- The account list is loaded at process startup, so restart the server after changing `accounts.csv`.

## Finishing and running the project

1. Replace the example credentials in `accounts.csv` with the real accounts you intend to share. Keep this file out of public source control and backups that are not private.
2. Install dependencies with `npm install`.
3. Run the app locally with `npm start`, then open `http://localhost:3000` to see the landing page.
4. Copy one of the invite URLs printed in the terminal and open it in a browser. Check that starting the timer, selecting an account, refreshing the page, and waiting for expiry behave as expected.
5. Before sharing invite URLs outside your machine, set `BASE_URL` to the app's public HTTPS address and `PORT` if the host requires a specific port. Keep `accounts.csv` and `data.json` private and persistent on the host.

The starter page at `/` is informational. People should open their specific `/t/:token` URL to start. After starting, the frontend requests JSON from that same URL to show available account names and, after a choice, the assigned username and password. The timer display is in the browser; the server still enforces expiry on each request.

## Deploying to Render

The `render.yaml` Blueprint creates a Node web service on Render's Free plan and prompts for the private `ACCOUNTS_CSV` value.

1. Put the project in a **private** GitHub repository. `.gitignore` excludes `accounts.csv`, `data.json`, and local environment files so credentials and invite state are not committed.
2. In Render, choose **New > Blueprint** and connect the repository. Render reads `render.yaml` to create the Free web service.
3. In the service's Environment settings, add `ACCOUNTS_CSV` with the full CSV content, including the `name,password` header and all account rows, and set a strong `ADMIN_PASSWORD`. Keep both values private. `ADMIN_USER` defaults to `admin`, or set it to another username.
4. Deploy, then open the service's `onrender.com` URL. `RENDER_EXTERNAL_URL` supplies the public URL when invite links are printed in the service logs.
5. Copy a printed `/t/<token>` URL and test starting, choosing an account, and refreshing before distributing the links.
6. Visit `/admin` on the service URL and sign in with `ADMIN_USER` (or `admin`) and `ADMIN_PASSWORD` to see which links are unused, started, assigned, or expired. The page shows the account name but never its password.

### Free plan limitation

The Free plan has no persistent disk. `data.json`, including the generated invite tokens, timer start times, and account reservations, is lost whenever Render restarts, redeploys, or spins down the service. Render spins down Free web services after 15 minutes without inbound traffic, then takes about a minute to wake them. A restart can therefore invalidate already-shared invite links and erase account reservations. Use this setup only for a brief demonstration or one-time trial where losing state is acceptable. Render's Free plan also includes 750 instance hours per workspace per calendar month. See [Render's Free service limits](https://render.com/docs/free).

The current design is intended for a small single-process deployment. Before using it for valuable or sensitive accounts, consider adding an admin-only way to rotate invite links, a durable database, request throttling, and a deployment platform that supports HTTPS.
