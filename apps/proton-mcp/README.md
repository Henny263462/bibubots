# proton-mcp

A standalone [MCP](https://modelcontextprotocol.io) server over stdio for **Proton Mail, Calendar and Contacts**.
It wraps the unofficial [`proton` CLI](https://github.com/roman-16/proton-cli) (MIT, docs at
<https://proton-cli.lerchster.dev>), which does all encryption locally with the account's own keys.

It is part of BibuBots but has no dependency on it: any MCP client that can start a stdio server can use it.

## Requirements

- Node.js 24+
- The `proton` binary on `PATH` (tested with proton-cli **5.8.1**), or its path in `PROTON_BIN`
- An account signed in with `proton account login` (or `proton-mcp login`, below)

## Run

```sh
pnpm --filter @bibubots/proton-mcp build   # writes dist/ (main.js + package.json)
cd apps/proton-mcp/dist && npm install       # node-pty, only needed for `proton-mcp login`
node dist/main.js                            # MCP server on stdin/stdout
```

Example client configuration:

```json
{ "mcpServers": { "proton": { "command": "proton-mcp", "env": { "PROTON_PROFILE": "default" } } } }
```

One process serves one account. Run one per account and pick it with `PROTON_PROFILE`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PROTON_PROFILE` | `default` | proton CLI profile (= signed-in account) to act as |
| `PROTON_BIN` | `proton` | path or name of the proton CLI |
| `PROTON_MIN_GAP_MS` | `400` | pause between two CLI runs (Proton reacts to high request rates) |
| `TZ` | system | time zone for dates in tool results |

The CLI keeps its session in `~/.config/proton-cli/sessions/<profile>.json` (Linux), so `HOME` decides
where sessions live.

## Tools

| Tool | What it does | Annotations |
| --- | --- | --- |
| `mail_list` | Threads in a folder (default inbox), optionally unread only | read-only |
| `mail_search` | Threads by keyword, sender, recipient, subject, date (all folders) | read-only |
| `mail_read_thread` | A whole thread, decrypted, quotes stripped, long bodies truncated | read-only |
| `mail_draft` | Saves a new mail or a reply into a thread as a draft (does not send) | write |
| `mail_send` | Sends a draft, a reply or a new mail | **destructive**, open world |
| `mail_move` / `mail_archive` | Moves threads to a folder / to the archive | write, idempotent |
| `mail_mark_read` | Marks threads read or unread | write, idempotent |
| `mail_labels` | Lists system folders, custom folders and labels | read-only |
| `calendar_list_events` | Events in a date range (default: next 7 days) | read-only |
| `calendar_create_event` | Creates an event in the own calendar (no invitations) | write |
| `contacts_search` | Contacts by name or address | read-only |

All CLI calls run one at a time with a short pause in between. Reads that hit a network error are
retried once; anything that changes the account never is. Errors come back as short German messages
(for example `Proton-Anmeldung abgelaufen, bitte neu verbinden.` when the session is gone).
Mail bodies are passed to the CLI on stdin, never as command-line arguments.

## `proton-mcp login`

Signs the profile `PROTON_PROFILE` in by driving `proton account login` in a pseudo terminal. It speaks
a JSON-lines protocol: one question per line on stdout, one answer per line on stdin.

```text
→ {"ask":"email","label":"E-Mail-Adresse","secret":false}
← user@proton.me
→ {"ask":"password","label":"Passwort","secret":true}
← ********
→ {"ask":"totp","label":"Zwei-Faktor-Code (aus der Authenticator-App)","secret":false}   (only if the account uses 2FA)
← 123456
→ {"ok":true,"label":"user@proton.me"}
```

Other questions appear only when the CLI asks them: `mailbox_password` (two-password mode) and
`verify` (Proton's CAPTCHA page; the label holds the URL, any answer continues). Failures end with
`{"error":"…"}`. Security keys (FIDO) cannot be used here; the account needs an authenticator app as
second factor. Answers go only into the pseudo terminal and are never printed or logged.

## Development

```sh
pnpm --filter @bibubots/proton-mcp test       # unit tests + a fake proton CLI (no network)
pnpm --filter @bibubots/proton-mcp typecheck
```
