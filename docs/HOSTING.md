# Putting the website online (Fly.io)

**Why Fly.io:** real disk for the databases, HTTPS and a free `*.fly.dev` address, sleeps when unused, daily disk snapshots.
**Cost (checked 2026-12-28):** the Free plan covers $5 of usage a month but needs a credit card. Above $5 the account moves to pay-as-you-go automatically, so check the first bill.
**Region:** Singapore. Mumbai is not on Fly's list of regions that stay after the 2027 closures.

## First time (from the repository root)
```
fly auth signup                                   # or: fly auth login
fly apps create <name>
fly secrets set TIMESHEETS_SETUP_CODE=<20+ random characters> --stage -a <name>
fly deploy --ha=false -a <name>                   # one machine only: it owns the disk
```
Open `https://<name>.fly.dev` and create your account with the setup code. Sign-up then closes.

## Later
- New version: `fly deploy --ha=false -a <name>`
- Forgotten password: `fly ssh console -a <name> -C "setpriv --reuid=node --regid=node --init-groups node /srv/server/index.mjs --reset-password you@example.com"`
- Snapshots (kept 30 days): `fly volumes list -a <name>`, then `fly volumes snapshots list <volume id>`
- Never run two machines: each would have its own disk and its own data.
- Keep your own copy too: Settings -> Data & backup -> Download a copy.
