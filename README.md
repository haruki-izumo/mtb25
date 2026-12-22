# Interview Manager

Internal web app for managing job interviews across candidate profiles.

## Tech stack

- Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui
- PostgreSQL + Prisma
- Docker Compose for local Postgres

## Prerequisites

- Node.js 20+
- Docker Desktop **or** PostgreSQL 16+ locally on port 5432

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Start Postgres

**Docker Compose (recommended):**

```bash
docker compose up -d
```

This starts Postgres with user/password/db `interview` / `interview` / `interview_manager`.

**Local Postgres:** create a role and database that match `.env.example` (or update `DATABASE_URL`):

```sql
CREATE ROLE interview LOGIN PASSWORD 'interview' CREATEDB;
CREATE DATABASE interview_manager OWNER interview;
```

### 3. Environment

```bash
cp .env.example .env
```

Default connection string:

```
DATABASE_URL="postgresql://interview:interview@localhost:5432/interview_manager?schema=public"
```

### 4. Migrate and, optionally, seed demo data

```bash
npx prisma migrate dev
```

On a **disposable local database**, run the demo seed explicitly. It deletes existing data and creates demo accounts with a shared password.

```bash
ALLOW_DEMO_SEED=1 npm run db:seed
```

In Windows PowerShell, use `$env:ALLOW_DEMO_SEED = "1"`, run `npm run db:seed`, and then `Remove-Item Env:ALLOW_DEMO_SEED`. Use the default local database name `interview_manager`. Do not point the command at a live database or use it through a database tunnel.

### 5. Auth secret

Ensure `.env` has `AUTH_SECRET` (see `.env.example`). Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 6. Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and sign in.

### Tests

```bash
npm test
```

## Seed accounts

Password for all users: `password123`

| Email | Role |
|-------|------|
| admin@example.com | ADMIN |
| taylor@example.com | MEMBER |
| jamie@example.com | MEMBER |
| chris@example.com | MEMBER |
| avery@example.com | MEMBER |
| drew@example.com | MEMBER |
| morgan@example.com | INTERVIEWER |

Seed includes 6 profiles (US/UK/CA), weekly availability, ~25 interview processes with rounds across the current and previous week, and team announcements.

## Useful scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start Next.js dev server |
| `npm run db:migrate` | Run Prisma migrations |
| `npm run db:seed` | Replace disposable local data with demo data (explicit opt-in required) |
| `npm run db:studio` | Open Prisma Studio |
| `npm run db:bootstrap-admin` | Create the first admin on an installation without users |

## Deploy (Render)

Set these environment variables on the Render service (local `.env` is not uploaded):

| Variable | Required | Notes |
|----------|----------|--------|
| `DATABASE_URL` | yes | Render Postgres connection string |
| `AUTH_SECRET` | yes | Long random string (same generator as Setup §5) |
| `AUTH_URL` | yes | Public app URL, e.g. `https://your-service.onrender.com` |
| `EXTENSION_JWT_SECRET` | recommended | Separate secret for the Chrome extension API JWTs |

Without `AUTH_SECRET`, Auth.js fails at runtime with `MissingSecret`.

**Build / start commands**

| Setting | Value |
|---------|--------|
| Build Command | `npm install && npx prisma migrate deploy && npm run build` |
| Start Command | `npm run start` |

`npm run build` runs `prisma generate` before `next build` so TypeScript sees the current schema. `npm run start` runs `prisma migrate deploy` before `next start`, so a deploy applies pending migrations (including `Round.phoneCallDirection`) against the runtime `DATABASE_URL` even if the build command skips migrate. Keep migrate in the build command too so a failed migration fails the deploy before the new server replaces the old one.

**Create the first administrator (one-time)**

Do not run the demo seed or a database reset on Render. After migrations have been applied, bootstrap the first admin from the authenticated Render shell with the service’s existing `DATABASE_URL`. If accounts already exist, the command refuses to change anything.

```bash
read -r -p "Admin name: " BOOTSTRAP_ADMIN_NAME
read -r -p "Admin email: " BOOTSTRAP_ADMIN_EMAIL
read -r -s -p "Admin password: " BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export BOOTSTRAP_ADMIN_NAME BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD
npm run db:bootstrap-admin
unset BOOTSTRAP_ADMIN_NAME BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD
```

Use a unique password of at least 16 characters and at most 72 UTF-8 bytes. Do not save bootstrap values as permanent Render environment variables. Demo credentials only work in the local demo database.

## Notes

- All timestamps are stored in **UTC**
- Status / sidebar group definitions live in `lib/status.ts`
- See `docs/SPEC.md` for the full product and technical spec

### Optional request diagnostics

Set `MTB25_PERF_LOG=1` on a test or deployed service to enable one-line JSON
diagnostics in the server logs. Leave it unset to disable them.

- `mtb25.page_preparation`: Home and Applications render preparation. `authMs`
  is the time that page waited for its shared render-session result; `dataMs`
  includes database work and data shaping; `elapsedMs` is the overall preparation
  span. These are not end-to-end browser, Proxy, or React rendering timings.
- `mtb25.request_error`: unexpected errors caught by Next.js, with method,
  framework route template, and phase only. Responses deliberately returned
  with an error status and infrastructure errors may not appear in this stream.

Compare repeated signed-in navigations with the same account and filters.
The diagnostics do not log raw URLs, query strings, headers, sessions, applicant
data, exception messages, or stacks. Disable the flag after the measurement window.

### Member chat

Open **Chat** in the sidebar to send a direct message to an admin or member in
your assigned team. Only the two participants can access a conversation in the
app, and both must still belong to the same team. Interviewer accounts and
accounts without a team do not have access. Chat never uses applicant records.

The inbox sorts active conversations by most recent message and shows unread
counts and previews. Inside a conversation, members can reply, react, search
messages, edit or delete their own messages, and see when the recipient opens
the latest messages. Chat history is paginated. Checking for updates runs only
on the Chat page when the tab is visible: every 8 seconds for an open
conversation and every 15 seconds for the inbox. No email, push, attachments, or
external messaging provider is used. Messages live in the app database and are
deleted when either account is deleted. This is not end-to-end encryption.
The additive chat migration is applied by the existing production start command
(`prisma migrate deploy`); apply it to your local database before testing.

Choose **New group** and add at least two eligible teammates to start a private
group. The creator can add teammates from the group members panel, up to 50
members total. New members only see messages sent after joining. Leaving a
group removes access; if the manager leaves, the longest-standing eligible
remaining member takes over. Groups use per-member unread counts and the same
message actions as direct chat, but do not expose individual read receipts.

### Install Interview Manager on Windows and enable chat alerts

Open **Chat** in Edge or Chrome, then use the browser’s install control to
install Interview Manager. Pin it to the taskbar. Open **Desktop alerts** and
select **Enable notifications** on each device. Alerts are opt-in, contain no
sender names or message text, and open Chat. Windows or browser notification
settings can suppress alerts. The badge shows combined group and direct
unread counts. It refreshes when Chat is open or a push arrives; reading on
another device while this app is closed is reflected at the next refresh.

Browser push must be configured on the server first. Generate one persistent
VAPID key pair with `npx --no-install web-push generate-vapid-keys`. Set
`MTB25_PUSH_SUBJECT` to an operational `mailto:` contact, and save
`MTB25_PUSH_PUBLIC_KEY` and `MTB25_PUSH_PRIVATE_KEY` in Render environment
variables. Never commit or expose the private key. Use separate keys in
development and production. Keep the production keys stable: rotating them
requires devices to re-enable notifications. Run the chat push migration with
the normal deployment. Installation and the in-app unread badge do not need
VAPID configuration; background alerts do. Push delivery is best-effort and
does not block message sends. The service worker never caches private content.

Right-click a message (or use its three-dot button) to reply, copy its text,
react, or forward it to another direct or group conversation. Forwarding shows
the text and destination before sending. It creates a separate copy with a
Forwarded message label and does not include the source sender, conversation,
replies, or reactions. Deleting the original does not delete a forwarded copy.

Use **Pin message** from message actions (any participant in a direct chat;
group manager in a group). Pins, search results, and reply quotes open a bounded
window around the original. **Back to latest** returns to the live conversation.
New group members still cannot browse or open pre-join messages.

Use the paperclip for private PNG, JPEG, WebP, or PDF attachments up to 5 MB.
Images preview in chat and PDFs download. Attachments are checked against
conversation access on every read and aren't included in text forwards;
deleting the original message removes the stored file.

In groups, **Mention teammate** adds a tag and that teammate sees **Mentioned
you** and an unread @ marker in the inbox. The bell in each conversation mutes browser/PWA push notifications for
that chat without marking it read. This does not change the separate native
Windows preview's notification logic. Active conversations refresh about every
three seconds, idle conversations about every eight, and hidden tabs pause.
Typing signals expire after ten seconds and never include the draft text.

### Security and rollout

- Web sessions and Chrome extension sessions are tied to the immutable account
  ID. Password resets and admin role changes invalidate older sessions. Version
  zero keeps existing ID-bound sessions compatible; signing out of the
  extension revokes the token it presents.
- Both sign-in paths share the database-backed limit (10 per account in 10
  minutes, with a deployment-wide fallback). Only set
  `LOGIN_TRUSTED_CLIENT_IP_HEADER` if a trusted ingress strips and replaces
  that header with a single verified IP; this enables a separate per-source
  limit. Production requires a real secret for extension auth; prefer a
  dedicated `EXTENSION_JWT_SECRET`.
- Private files are authorized against the current linked record. Existing
  links with a single defensible owner are backfilled; ambiguous or unlinked
  files are kept in the database but are not served. Legacy on-disk uploads are
  no longer read or deleted. Replaced files are not deleted by URL, so
  retained bytes can be reviewed and cleaned up separately.
- Team management uses the acting administrator’s team. Profiles and projects
  still implement a single-organization workspace; do not share an installation
  across unrelated organizations.
- Chat uploads are admitted before the body is buffered and are subject to
  100 MiB per uploader and 500 MiB per team. `/api/ready` checks database
  availability; `/api/health` remains the inexpensive liveness endpoint.
  No Render health-check setting is changed automatically.

### Follow-up queue

Open **Follow-ups** to see due and overdue application steps, later follow-ups, upcoming booked interviews, and records missing a next step. Members see assigned profiles; designated interviewers can view, but not edit, their profiles' follow-up plans. Admins can view all profiles. To schedule a step, choose an eligible owner, write the action, and pick a calendar date. This is separate from application ownership and does not change bid totals. Marking a step done clears the plan; an open application returns to the missing-step list until another step is scheduled. Interview times and “today” use your account timezone. No messages or reminders are sent.

### Job Postings

Open **Jobs** while signed in. The shared feed imports recent remote listings from
Jobicy, Himalayas, and Remote OK. It excludes explicitly hybrid/on-site
roles, known expirations, and unclear location matches. Regional coverage is the
United States, European Union, and Philippines (plus worldwide jobs); “APAC”
alone is not treated as Philippines eligibility. Employers may have country,
timezone, or work-authorisation restrictions; verify the original posting.
Save a listing or paste a posting into **My saved jobs**. Saved jobs are private
to their owner and don't count as applications. Use **Mark as applied** on any
listing to track it privately. Marking a feed listing also saves a copy;
**Undo applied** clears the status without removing the saved copy. Neither
action submits an application or affects bid totals.

Search by keyword across the job title, company, location, and listing text.
Filter by region, job type, date, and whether pay is listed; My saved jobs also
filters by your Applied mark. Date order uses publication date for the feed and
saved date for private copies. Salary sorting requires a currency and pay period
and compares disclosed amounts only, using the lower bound (or sole listed
amount). No currencies or pay periods are converted. New saved copies keep the
source's pay and type details; older/manual copies may not have them.

Open a job card for its description and original posting link. The dialog
loads the full plain-text description on demand when the source provides it,
otherwise it shows the available summary. Saved jobs retain their private
snapshot; existing copies may contain only a summary.

A signed-in visit can refresh stale feed data in the background. The database
allows one sync attempt per source per hour across app instances. Jobicy
follows its public seven-day cursor; Himalayas covers the latest seven days using a newest-first scan and
a resumable backfill; Remote OK provides a rolling public snapshot. Each import is time- and page-bounded, so results can
fill in over successive visits. The sources are independent: a failed board
does not block the others. The optional server-only `HIMALAYAS_API_KEY` raises
that board’s request limits; no key is required to start. Old feed entries
age out after seven days without being seen; absence does not prove a listing
closed. Privately saved copies are not removed. To refresh even on days nobody
visits the page, configure a scheduler to send a `POST /api/job-postings/sync`
with `Authorization: Bearer <JOB_POSTING_SYNC_SECRET>`, using a random secret of
at least 32 characters and storing it in the server and scheduler's secret
settings. Never include the secret in a URL. For a Render Cron Job, use the app repository's production branch, a no-op
build command (`true`), and `node scripts/refresh-job-feed.mjs` as the command.
Set `JOB_POSTING_SYNC_URL` to the production HTTPS sync endpoint and provide the
same secret as on the web service. A `*/30 * * * *` UTC trigger lets the database
cooldown enforce at most one attempt per board per hour, including visit-driven
refreshes. The cron only logs outcome counts. No separate scheduler is required
if visit-driven refresh is enough. Sources with no successful import in two hours
after an initial success are labeled stale; partial refreshes remain labeled separately.

On Render, use `/api/ready` as the web service HTTP Health Check Path. Verify it
returns HTTP 200 without a sign-in redirect before saving the setting. The route
probes the required database without exposing connection details; `/api/health`
remains a liveness check.
