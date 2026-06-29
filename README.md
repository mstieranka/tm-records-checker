# Trackmania Records Checker

Use this tool to get notified (via ntfy.sh, by getting a message in the standard terminal output or in a management UI) if one of your Trackmania (2020) maps uploaded on Trackmania Exchange gets a new top 10 record.

> [!NOTE]
> I'm using this for my purposes only so the implementation is a bit lacking. If you make a PR, I may look at it, but functionality of this app is not guaranteed and neither is ongoing development. Thank you for understanding.

## Getting started

First, pull/download this repository. Then complete the following steps:

### 1. Configure the environment

Copy `.env.example` to `.env` and fill it in:

- `DATABASE_URL` _[required]_ - connection string for a PostgreSQL database.
- `SETTINGS_ENC_KEY` _[required]_ - a base64-encoded 32-byte key used to encrypt secret settings (passwords, client secrets) at rest. Generate one with:

  ```sh
  openssl rand -base64 32
  ```

  > [!IMPORTANT]
  > Keep this key safe and **never change or lose it** once secrets are stored. The app cannot decrypt your saved secrets without it and will refuse to start if it doesn't match. This is intentional and done to avoid silently corrupting data.

### 2. Run it

You can run the app with Docker Compose (recommended). This also starts PostgreSQL and applies database migrations automatically.

```sh
docker compose up -d
```

Alternatively, you can run the app locally against your own PostgreSQL instance:

```sh
bun install
bun run db:migrate   # create the database schema
bun run build
bun run start
```

(Tested with Bun 1.3.13.)

### 3. First-run setup

Open the app in your browser. The first time, you'll be redirected to a **Setup** page that collects the required settings (marked _[required]_ below). After completing it you can log in, and you can change any setting later from the **Settings** page.

## Configuration reference

These are entered on the Setup/Settings pages:

- **Base URL** _[required]_ - the public URL of the app; used in push notifications and to build the GitHub login redirect URI.
- **API**
  - **TMX user ID** _[required]_ - the Trackmania Exchange numeric user ID whose maps are checked.
  - **TM basic auth** _[required]_ - service account username and password, used to read map records.
  - **TM OAuth** _[required]_ - a client ID and secret needed to show display names (e.g. `playerTM` instead of `bf64ca65-f1da-4662-b827-e84fb59b821f`), because Nadeo removed the endpoint from their public API (wtf?). You can learn more about how to get the ID and secret [here](https://webservices.openplanet.dev/oauth/auth#machine-to-machine-flow).
  - **User-Agent** - value sent as the `User-Agent` header on outgoing API requests. Has a sensible default.
- **GitHub OAuth** _[required]_ - this app uses the GitHub OAuth API for logging in, so you'll need a GitHub account and [an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) (use `{baseUrl}/auth/callback` as the callback URL).
  - **Client ID** and **Client secret** _[required]_ - credentials for the OAuth app.
  - **Allowed usernames** _[required]_ - the app only allows access to the people in this list, so put your or your friends' GitHub usernames here (one per line).
- **Notifications** - only [ntfy](https://ntfy.sh) is supported currently. Leave the ntfy topic blank to disable notifications; otherwise create a topic with some long and random name (these are unauthenticated, so it's better to be secure) and set that as the topic. **Empty count before notify** controls how many consecutive empty record checks happen before a notification is sent.
