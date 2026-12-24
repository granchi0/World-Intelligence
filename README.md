# World Intelligence

Cloud-first Telegram news and research assistant. This repository is a clean implementation and does not reuse code from the owner's other bots.

## Architecture

- **Cloudflare Worker**: Telegram webhook, scheduled ingestion and briefing delivery.
- **Cloudflare D1**: persistent article/event history, sent state and user feedback.
- **Gemini API**: multilingual classification and Italian synthesis.
- **GitHub Actions**: tests and deployment pipeline; GitHub is not used as a 24/7 server.

The Worker runs on Cloudflare. No personal computer needs to stay online.

## Initial setup

1. Create a Cloudflare D1 database named `world-intelligence`.
2. Apply `migrations/0001_init.sql`.
3. Create a Worker from this repository and bind the D1 database as `DB`.
4. Configure the Worker secrets listed below.
5. Deploy the Worker, then set the Telegram webhook to `https://<worker-host>/telegram` with the same webhook secret.
6. Configure the scheduled trigger `*/5 * * * *`. The Worker checks Europe/Rome local time and runs each briefing slot once. Cron delivery is best-effort, not an exact-to-the-second guarantee.

## Worker secrets

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `GEMINI_API_KEY`

Worker variables:
- `GEMINI_MODEL` (default: `gemini-2.5-flash`)
- `TELEGRAM_CHAT_ID` (optional; if set, briefings go only to this chat)

Never commit real credentials. Do not put secrets in GitHub files or issue comments.

## Briefing schedule

- 06:45 Europe/Rome: since 19:00 on the previous local day
- 14:00 Europe/Rome: morning window
- 19:00 Europe/Rome: afternoon window

The first version uses RSS discovery and URL-level deduplication. Event clustering, cross-source corroboration, user-specific adaptive ranking and full web-grounded dossier research are planned next milestones; this starter must not be mistaken for the completed intelligence platform.

## Local checks

```sh
npm install
npm test
```

## Telegram commands

- `/start`, `/help`
- `/briefing`
- `/cerca <argomento>`

The research command currently returns an explicit limited-mode response until the web research pipeline is enabled.
