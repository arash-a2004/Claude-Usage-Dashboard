# Claude Usage Dashboard

See how much **Claude Code** each teammate uses, which models account for the most tokens, and what that usage would cost at API list prices. Run one self-hosted server and a small collector on each Mac, Linux machine, or Windows PC.

**No Anthropic API key required.** The collectors read local Claude Code usage records, not the Anthropic billing API. Prompts, responses, and tool contents stay on the device.

[Quick start](#quick-start) · [Connect a teammate](#connect-a-teammate) · [How collection works](#how-collection-works) · [Fetch usage data](#fetch-usage-data) · [Docker](#docker) · [Troubleshooting](#troubleshooting)

![Overview showing seven days of token usage, estimated API cost, requests, active members, and monthly budget](docs/screenshots/overview.png)

*All screenshots use synthetic data. The cards and chart follow the selected dates; the budget always tracks the current calendar month.*

## Quick start

The server needs **Node.js 22.18+** (26 recommended) and npm. SQLite is built into Node. The browser UI and Chart.js are served locally.

```sh
git clone https://github.com/arash-a2004/Claude-Usage-Dashboard.git
cd Claude-Usage-Dashboard
npm ci
npm start
```

Open **[http://localhost:8086](http://localhost:8086)**. A new database starts empty. `npm start` builds the two downloadable installers, creates the SQLite schema, and seeds model prices.

1. Go to **Settings → Member access → Add member**. Give each person a unique name.
2. Copy the personal install command for their OS, or copy the token for the interactive installation below. The token is shown **once**.
3. Run the collector as the user who runs Claude Code. Check **Settings → Last upload**, then refresh **Overview**. The collector only sends data when it has samples to upload.

> [!IMPORTANT]
> The defaults are for a local trial. Without `DASHBOARD_PASSWORD`, **anyone who can reach the server can administer it**. Before inviting teammates, [configure a reachable HTTPS address and password](#team-deployment). `localhost` on a teammate's computer points to their computer, not your server.

### Try a local preview without installing anything

From the checkout, use one of these commands on a machine with Claude Code. Neither reads an install token, uploads data, nor changes sync state.

```sh
# macOS / Linux
python3 -I collector/posix/collector.py --preview
```

```powershell
# Windows PowerShell
powershell.exe -NoProfile -File .\collector\windows\collector.ps1 -Preview
```

No transcripts yet? Try the bundled fixtures. Their timestamps are deliberately old, so this example expands the lookback **only for the fixture directory**:

```sh
python3 -I collector/posix/collector.py --json --projects-dir test/fixtures/transcripts --days 30000
```

Expected: [two deduplicated samples](test/fixtures/expected.json), totaling **19,275 tokens**. Preview output is an array; the collector wraps it in a `samples` object when uploading.

## Explore the dashboard

**Members** compares each person's input, output, cache reads, cache writes, requests, sessions, cost, and last recorded activity. Click a row to investigate an individual change in usage.

![Team members with token counts by type, request and session totals, costs, and last activity](docs/screenshots/members.png)

**Models** separates token share from cost. In this example Sonnet 4.6 accounts for 42.3% of tokens but costs less than Opus 4.6 at 32.7% of tokens.

![Model table comparing token share and cost for five Claude models](docs/screenshots/models.png)

<details>
<summary><strong>Member detail</strong> — daily usage, model split and weekday-by-hour heatmap</summary>

Choose **Today** for hourly bars, **7 days** or **30 days** for daily bars, or a custom range of up to 366 days. The heatmap counts requests, not tokens.

![Individual usage chart, per-model breakdown, and hourly request heatmap for a fictional member](docs/screenshots/member-activity.png)

</details>

## Team deployment

Copy [`.env.example`](.env.example) to `.env` in the project root. Set a strong, unique password and the origin teammates will use. For example, with a reverse proxy on the same host:

```dotenv
HOST=127.0.0.1
PORT=8086
DATABASE_PATH=./data/dashboard.sqlite
PUBLIC_URL=https://usage.example.org
DASHBOARD_PASSWORD=replace-with-a-long-random-password
```

| Setting | Default | What it controls |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Node's bind address. Only bind `0.0.0.0` if the network is protected. |
| `PORT` | `8086` | HTTP listener port. |
| `DATABASE_PATH` | `./data/dashboard.sqlite` | Persistent file used by both the server and CLI. |
| `PUBLIC_URL` | `http://localhost:<PORT>` | Origin embedded in install commands. No path, credentials, or query string. |
| `DASHBOARD_PASSWORD` | unset | Shared administrator password, separate from individual upload tokens. |

Environment variables override `.env`. Restart after making changes. Node serves HTTP; configure TLS on the reverse proxy and forward requests to the Node port. `PUBLIC_URL` does not configure DNS or TLS. An HTTPS public URL marks the session cookie `Secure`, so sign in over HTTPS.

The collectors accept HTTPS or HTTP on `localhost`, loopback IPs, private IPv4 addresses (RFC 1918), and unique-local IPv6 addresses. **Prefer HTTPS even on a LAN.** Plain HTTP leaves tokens and downloads exposed to interception. Use a trusted installer source and keep the service private.

### Manage members from the terminal

The CLI reads the same database and `.env` as the server. Use a name or numeric ID for rename, rotate, and revoke. Choose the ID from `list` rather than assuming it is `1`.

```sh
node src/cli.ts member add "Alex Chen"
node src/cli.ts member list
node src/cli.ts member rename "Alex Chen" "Alex C."
node src/cli.ts member rotate "Alex C."
node src/cli.ts member revoke "Alex C."
```

**Rotate** replaces the token immediately and re-enables a revoked member. Reinstall with the new token. **Revoke** stops uploads without deleting history or uninstalling anything on the device. Both actions are also available in Settings.

## Connect a teammate

The generated one-line command downloads and runs the installer. Share it privately: it contains a personal token and may be stored in shell history. To avoid entering a token on the command line, download the installer and use its interactive prompt instead. Run as the current user, not as root or Administrator.

Both installers read `CLAUDE_USAGE_URL` (the server origin) and `CLAUDE_USAGE_TOKEN` (the **member** token) if supplied. Neither requires the dashboard password or an Anthropic API key. Review a preview with a teammate before rolling out to the team.

### macOS and Linux

Requires Bash 3.2+ and Python 3.6+ with the standard library. Replace the example origin with the address from your manager. Save the built installer to a file; do not pipe it into Bash.

```sh
export CLAUDE_USAGE_URL=https://usage.example.org
curl -fsS "$CLAUDE_USAGE_URL/download/install.sh" -o install.sh
bash install.sh --no-schedule     # fresh install; prompts for your token
bash install.sh --run --preview   # inspect the eight outgoing fields locally
bash install.sh --run --full      # send the last seven days now
bash install.sh                   # re-enter the token to enable the schedule
bash install.sh --status
```

For direct installation after review, run `bash install.sh` once. The installer also accepts `--url` and `--token`. `--no-schedule` does not disable an already installed job.

| OS | Installation directory | Schedule |
| --- | --- | --- |
| macOS | `~/Library/Application Support/ClaudeUsageDashboard/` | launchd agent `com.claude-usage-dashboard.collector`, at load and every 30 minutes |
| Linux | `~/.local/share/claude-usage-dashboard/` | systemd user timer `claude-usage-dashboard.timer` or cron every 30 minutes |

User services may require a logged-in session. To remove the job, collector, configuration, and state, run `bash install.sh --uninstall`. Download the installer again if necessary.

### Windows

Requires Windows PowerShell 5.1 and Task Scheduler. The Windows installer enables scheduling immediately. For a preview **before** installation, use the [source preview](#try-a-local-preview-without-installing-anything) above. From PowerShell:

```powershell
$env:CLAUDE_USAGE_URL = 'https://usage.example.org'
Invoke-WebRequest "$env:CLAUDE_USAGE_URL/download/install.cmd" -OutFile .\install.cmd -UseBasicParsing -MaximumRedirection 0
.\install.cmd
```

Enter the member token at the prompt. The `ClaudeUsageDashboard` task runs as the current user about a minute after installation, at logon, and every 30 minutes. Scheduler arguments contain no token.

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard'
powershell.exe -NoProfile -File "$dir\collector.ps1" -Preview
powershell.exe -NoProfile -File "$dir\collector.ps1" -Full
Get-ScheduledTaskInfo -TaskName ClaudeUsageDashboard
```

<details>
<summary>Uninstall on Windows</summary>

Run as the installing user:

```powershell
Unregister-ScheduledTask -TaskName ClaudeUsageDashboard -Confirm:$false
$dir = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard'
'collector.ps1','config.json','state.json' | ForEach-Object { Remove-Item -LiteralPath (Join-Path $dir $_) -ErrorAction SilentlyContinue }
```

</details>

## How collection works

```text
Claude Code on each device              Your server                    Browser or script
~/.claude/projects/**/*.jsonl           Node.js + Hono                  Dashboard session
  → read assistant usage locally        POST /api/ingest/samples       GET /api/stats/*
  → merge duplicates and hash IDs  ───► validate → upsert into SQLite ───► aggregate by date,
  → send metadata with member token     join current model prices           member or model
```

1. **Find transcripts.** The [Python](collector/posix/collector.py) and [PowerShell](collector/windows/collector.ps1) collectors scan `~/.claude/projects/**/*.jsonl` (`%USERPROFILE%\.claude\projects` on Windows). Set `CLAUDE_CONFIG_DIR` to the **parent** of `projects`, or pass `--projects-dir` / `-ProjectsDir` directly. macOS retains a custom config directory when scheduling. For other schedulers, ensure the variable is available to the job.
2. **Filter locally.** Read one JSON record per line. Keep `type: "assistant"` records with `message.id` and `message.usage` in the last seven days, allowing ten minutes of forward clock skew. Ignore malformed rows, invalid counts and `<synthetic>` models.
3. **Deduplicate.** Streaming updates can repeat a message ID. The collector and server retain the earliest timestamp and the maximum of each token counter for that member and message. Replaying a batch does not create additional requests.
4. **Upload changes.** Send `POST /api/ingest/samples` with `Authorization: Bearer <member token>` and `Content-Type: application/json`. Each body is `{ "samples": [...] }` with 1–500 entries and a 2 MiB limit. The server derives the member from the token, not a client-supplied name.
5. **Checkpoint.** `state.json` tracks hashed file paths, sizes, and modification times. Unchanged files are skipped. State advances only after every upload batch succeeds. Missing or corrupt state triggers a rescan.

### What leaves the device

| Payload field | Source in a Claude Code record |
| --- | --- |
| `sampleKey` | SHA-256 hex of `message.id` |
| `sessionKey` | SHA-256 hex of `sessionId`, or the filename without `.jsonl` when missing |
| `occurredAt` | `timestamp`, normalized to UTC milliseconds |
| `model` | `message.model`, or `unknown` |
| `inputTokens` | `message.usage.input_tokens` |
| `outputTokens` | `message.usage.output_tokens` |
| `cacheReadTokens` | `message.usage.cache_read_input_tokens` |
| `cacheWriteTokens` | `message.usage.cache_creation_input_tokens` |

Missing counters default to zero. The collector does **not** send prompts, responses, tool inputs or outputs, file paths, project names, or raw session/message IDs. The hashes are stable pseudonyms, not anonymity: the server associates requests with a named member.

The server stores a SHA-256 digest of each random 32-byte member token. The collector stores the bearer token in a private `config.json` (mode `0600` on Unix, restricted directory ACL on Windows). Protect the database, backups, and proxy logs. Do not log authorization headers or request bodies. Usage history is retained until removed from storage.

## Fetch usage data

There are two ways to read usage: **preview local records** on a device, or **query aggregated statistics** on the server. A member token can upload only; it cannot read team statistics.

### Local JSON and manual backfill

```sh
# Read local metadata as JSON without uploading or changing state
bash install.sh --run --json --projects-dir "$HOME/.claude/projects"

# Upload a 30-day backfill, including unchanged files
bash install.sh --run --full --days 30
```

```powershell
$collector = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard\collector.ps1'
powershell.exe -NoProfile -File $collector -Json -ProjectsDir "$HOME\.claude\projects"
powershell.exe -NoProfile -File $collector -Full -Days 30
```

`--full` / `-Full` ignores file fingerprints, **not** the date window. Use `--days N` / `-Days N` to extend the window. Only locally retained transcripts can be recovered.

### Dashboard API

For an unprotected **local trial**, fetch totals and daily usage with curl:

```sh
BASE=http://127.0.0.1:8086
curl -fsS "$BASE/api/stats/summary"
curl -fsS "$BASE/api/stats/members"
curl -fsSG "$BASE/api/stats/series" \
  --data-urlencode 'from=2026-12-19T00:00:00Z' \
  --data-urlencode 'to=2026-12-26T00:00:00Z' \
  --data-urlencode 'bucket=day' --data-urlencode 'tz=0' --data-urlencode 'byModel=1'
```

Replace the example dates with a range containing uploads. Omit both bounds for all stored history. A summary for the [two fixture records](test/fixtures/expected.json) uploaded under one member looks like this:

```json
{
  "range": { "from": null, "to": null },
  "requests": 2,
  "inputTokens": 10100,
  "outputTokens": 6150,
  "cacheReadTokens": 2250,
  "cacheWriteTokens": 775,
  "totalTokens": 19275,
  "costUsd": 0.19100625,
  "unpricedRequests": 0,
  "activeMembers": 1,
  "sessions": 2
}
```

For a **password-protected server**, `POST /api/login` with JSON `{ "password": "…" }`, retain the returned `cud_session` cookie, and `POST /api/logout` when done. The following Python 3 example prompts for the password, keeps the cookie in memory, and prints a per-member breakdown for the last seven days. Set `CLAUDE_USAGE_URL` to your trusted HTTPS origin first.

```python
import getpass, http.cookiejar, json, os, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

base = os.environ['CLAUDE_USAGE_URL'].rstrip('/')
client = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def api(path, body=None):
    data = None if body is None else json.dumps(body).encode('utf-8')
    request = urllib.request.Request(base + '/api/' + path, data=data,
                                     headers={'Content-Type': 'application/json'})
    with client.open(request, timeout=15) as response:
        return json.load(response)

api('login', {'password': getpass.getpass('Dashboard password: ')})
try:
    now = datetime.now(timezone.utc)
    query = urllib.parse.urlencode({'from': (now - timedelta(days=7)).isoformat(),
                                    'to': now.isoformat()})
    for row in api('stats/members?' + query)['members']:
        print(row['id'], row['name'], row['totalTokens'], row['costUsd'])
finally:
    api('logout', {})
```

| GET endpoint | Response | Optional grouping / filter |
| --- | --- | --- |
| `/api/stats/summary` | Totals, active members and distinct sessions | Team-wide |
| `/api/stats/members` | `members[]` including inactive members and IDs | Team-wide |
| `/api/stats/models` | `models[]` with token counts and costs | `memberId` |
| `/api/stats/series` | `points[]` with wall-clock bucket labels | `bucket=day` or `hour`, `byModel=1`, `memberId`, `tz` |
| `/api/stats/activity` | `cells[]` with weekday (Sunday = 0), hour and requests | `memberId`, `tz` |

All five accept ISO timestamps with a timezone: `from` is **inclusive**, `to` is **exclusive**. `tz` is a fixed offset in minutes east of UTC (e.g. `210` for UTC+03:30); it changes bucket labels, not range boundaries. The dashboard uses the browser's local dates. A single fixed offset may shift buckets across daylight-saving transitions. Empty buckets are omitted by the API.

`GET /api/auth` reports `passwordProtected` and `loggedIn`. Dashboard sessions are HttpOnly, expire after 12 hours, and disappear on restart. This is one shared administrator role, not a read-only analytics account. `GET /api/health` is public.

## Interpreting costs

`totalTokens` is the sum of all four counters. Each counter is multiplied by its model's USD-per-million rate and divided by 1,000,000. **This is equivalent API cost, not a Pro/Max bill or a measurement of remaining quota.** The monthly budget is a visual target, not an enforced spending cap.

- `costUsd: null` means there was usage but no matching price. Mixed totals exclude unpriced requests; check `unpricedRequests` before reporting a total. Empty ranges have zero cost.
- Add exact model IDs in **Settings → Model prices**. Prices are applied to all dates, including previous usage. The [seed file](pricing/pricing.json) loads once and records sources and verification dates.
- Fable 5.2, Opus 5.6, Sonnet 5.6, and Haiku 5.5 were checked against [Claude pricing](https://claude.com/pricing) on 2026-12-25. Other rates are prior LiteLLM estimates. Five-minute write rates may undercount one-hour writes. Long-context or fast-mode premiums, discounts, and taxes are not modeled.

## Docker

Set `DASHBOARD_PASSWORD` and `PUBLIC_URL` in `.env`, then run:

```sh
docker compose up -d --build
docker compose exec dashboard node src/cli.ts member list
docker compose logs dashboard
```

[Compose](compose.yaml) requires a password, publishes to `127.0.0.1` by default, and stores SQLite in a named volume mounted at `/data`. Use `BIND_ADDRESS` for a different host interface. If you change the published `PORT`, update `PUBLIC_URL` too. The container runs as `node` on `0.0.0.0:8086` internally.

`docker compose down` stops the stack and preserves the named volume. Back up with SQLite's online backup mechanism or stop the server before copying database files, including WAL sidecars. Do not share the live database file across hosts.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Preview returns `[]` | Confirm this user runs Claude Code, check `CLAUDE_CONFIG_DIR` and try a longer lookback. Claude web chats and other applications are not collected. |
| Preview has rows but the dashboard is empty | Check the dashboard dates, server origin, and **Last upload**. Run a manual full sync. No heartbeat is sent when nothing changed. |
| Upload returns `401` | Verify the member has not been revoked. Rotate a lost token and reinstall using the new command. |
| Statistics return `401` | Log in with the dashboard password and keep the session cookie. Bearer tokens are for ingestion only. |
| Teammate cannot connect | Ensure the generated command uses your reachable `PUBLIC_URL`, not `localhost`. Check TLS and `/api/health`. |
| Totals differ from another tool | Compare the same timezone, dates, cache categories and message deduplication rules. Missing transcripts cannot be fetched from Anthropic by this dashboard. |

## Development

```sh
npm run dev               # restart on server changes
npm run build:collectors  # rebuild collector-dist/install.sh and install.cmd
npm run typecheck
npm test
```

The [installer builder](scripts/build-collectors.mjs) embeds reviewable sources from [collector/](collector/) into standalone downloads. Generated installers, `.env`, the database and `node_modules` are not tracked. Tests use in-memory SQLite, synthetic transcripts, and a temporary installer home with a loopback receiver. [CI](.github/workflows/ci.yml) targets Linux, macOS and Windows. The Windows preview uses Windows PowerShell 5.1; other platforms skip that check if `pwsh` is unavailable.

This release uses local transcripts only. It does not run an OpenTelemetry receiver or require any Anthropic account credentials.
