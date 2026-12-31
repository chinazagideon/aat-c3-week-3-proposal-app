# Week 3: AI Proposal / Document Application

This folder contains the Week 3 project brief and the reference assets for the build.

## Files

- `PRD.md`: the project brief
- `assets/intake-form-fields.md`: the intake fields from the proposal request form
- `assets/proposal-template.md`: the proposal structure students can adapt
- `assets/client-email-template.md`: the client email structure students can adapt

Start with `PRD.md`, then use the files in `assets/` as reference material for the application.

## The application

- `docs/overview.md`: the system on one page
- `docs/evidence.md`: test results for the seven PRD scenarios
- `docs/decisions.md`: what is being built, and why
- `docs/go-live.md`: what to do before real client data is used
- `backend/`: FastAPI service and background worker
- `frontend/`: Next.js app. The browser only talks to this; it passes requests on to the backend

### Run it locally

You need Docker and Node 20.9 or later.

```bash
cp backend/.env.example backend/.env
```

```bash
docker compose run --rm api sh -c "alembic upgrade head && python -m app.seed"
```

Optional: add eight sample proposals, so the home page has something to show. There is one or more at each main stage,
from draft to won and lost, all for `sales@demo.example`.

```bash
docker compose run --rm api python -m app.seed_demo
```

The clients are made up. It uses simulated AI and email whatever `backend/.env` says, so it costs nothing and sends
nothing. Running it again adds nothing, and it refuses to run in production.

```bash
docker compose up --build
```

In a second terminal, in `frontend/`:

```bash
npm install
npm run dev
```

Open http://localhost:3000 and sign in as `sales@demo.example`, `approver@demo.example` to approve, or `manager@demo.example` for company sales and the audit log. The password is `DEMO_PASSWORD` in `backend/.env`.

Drafts are simulated by default and labelled as such. To use Claude, set `SIMULATE_LLM=false` and
`ANTHROPIC_API_KEY` in `backend/.env`, then run `docker compose up` again.

Search over supporting files is simulated too, by matching shared words. For real search, set
`EMBEDDINGS_MODE=voyage` and `VOYAGE_API_KEY`. Files added earlier are then made searchable again by themselves.
Admins add shared material under Company library: sign in as `admin@demo.example`. They also manage people, AI models
and spending there.

To add the backup AI, set `OPENAI_API_KEY`. To try the call notetaker, set `NOTES_WEBHOOK_SECRET` as described in
`backend/.env.example`, restart, then run `docker compose exec api python -m app.send_notes`. It sends a sample transcript
and a new draft appears for the salesperson.

Emails are simulated too. To see one, with the client's link, run `docker compose logs worker`. To try each failure,
give the client an address starting with `fail-`, `down-` or `maybe-`.

### Test it

```bash
docker compose exec db createdb -U postgres proposals_test
cd backend && uv run pytest
```

This runs outside Docker, so it needs [uv](https://docs.astral.sh/uv/) and
[Pango](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html) for the PDFs. On a Mac that is
`brew install pango`.

The tests wipe their database, and refuse to run on one whose name doesn't end in `_test`.

The evaluations are run by hand, in `backend/`. The first is free. The other two spend AI money, within the app's limits.

```bash
uv run python -m evals.failover
```

```bash
uv run python -m evals.run --runs 3 --out evals/results/new.json
```

```bash
uv run python -m evals.judge evals/results/new.json --out evals/results/new-judged.json
```

To compare your own scores with the judge's, fill in `evals/results/owner-scores/scores.csv`, then:

```bash
uv run python -m evals.judge --compare evals/results/owner-scores/scores.csv --judged evals/results/2026-12-29-judged.json
```

### Deploy

The web app runs on Vercel, the API and worker on Fly.io, and the database on Supabase. The API has a public address, but
refuses any request without `PROXY_SECRET`, which only the web app sends.

**The database, on Supabase.** We use it only as a Postgres database.

1. Create a project near the API, which runs in London. Ours is in Ireland, `eu-west-1`. The region can't be changed later.
2. Turn off "Enable Data API" in the Data API settings, before the first deploy. It can put every table on the web, and
   ours have no row-level security because the app never uses it.
3. Copy the direct connection string (port 5432) and add `?sslmode=require` to the end. This is `DATABASE_URL`. If Fly
   can't connect with it, use the session pooler's string instead.

**The API, on Fly.** `backend/fly.toml` names the app `koya-proposals-api`. Names are shared by all Fly users, so you
may need to change it.

1. Create the app: `fly apps create koya-proposals-api`. Deploying doesn't do this for you.
2. Set `DATABASE_URL`, `ANTHROPIC_API_KEY`, `DEMO_PASSWORD`, `LINK_SECRET` and `PROXY_SECRET` with `fly secrets set`. Never commit them.
   Use 32 or more random characters for each of the last two, for example from `openssl rand -hex 32`. `LINK_SECRET`
   signs the clients' links, so changing it breaks links already sent.
3. Set `PUBLIC_URL` in `backend/fly.toml` to the web app's address. Links in emails use it.
4. Run `fly deploy --ha=false` in `backend/`. It creates or updates the tables first. Without `--ha=false`, the first
   deploy adds a spare API machine.
5. Create the demo accounts: `fly ssh console -a koya-proposals-api -C "python -m app.seed"`.

**The web app, on Vercel.**

1. Import the repository and set the Root Directory to `frontend`. Vercel detects Next.js.
2. Add two environment variables, for Production only so that preview deployments can't reach live data:
   - `API_ORIGIN`: `https://koya-proposals-api.fly.dev`
   - `PROXY_SECRET`: the same value as on Fly, with the type Secret
3. Set the function region to London, `lhr1`, near the API. The default is Washington, D.C.
4. Deploy. If the address isn't the one in `PUBLIC_URL`, correct it and run `fly deploy` again.

New approvers and managers need a manager to confirm them, so give someone that role first. Their account must exist:

```bash
fly ssh console -a koya-proposals-api -C "python -m app.grant ada@example.com manager --by 'Your name' --reason 'First manager'"
```

This also gets you back in if no manager or admin is left. Locally, run it with `docker compose exec api`. It goes in the
audit log, but anyone with server access can use it, so keep that to a few people.

People choose their own password through an emailed link. Until email is set up, or if it goes down, make a link on the
server and give it only to that person, because whoever opens it first chooses the password:

```bash
fly ssh console -a koya-proposals-api -C "python -m app.reset_link ada@example.com --by 'Your name' --reason 'Email is down'"
```

It works once, for an hour, and goes in the audit log too. Changing `LINK_SECRET` cancels links not yet used.

The database needs the `vector` extension. The migration adds it, but if the database user isn't allowed to, turn it
on in the Supabase dashboard first, under Database, Extensions.

To allow supporting files, set `VOYAGE_API_KEY` as a secret and `EMBEDDINGS_MODE` to `voyage`. Before using real client
data, opt out of training in Voyage's dashboard: until then they may keep and train on what we send.

To send real email, verify a domain with Resend and set `EMAIL_FROM`, `EMAIL_CONTACT`, `EMAIL_MODE=resend`,
`RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET`. Point the Resend webhook at
`https://<web app>/api/public/webhooks/resend`. Until then nothing can be sent.
To limit who can be emailed, list the addresses in `EMAIL_ALLOWLIST`, separated by commas. Staff accounts count too.

`EMAIL_CONTACT` is the business address clients write to. It is used for replies and shown in every proposal. Set it
before deploying: without it, nothing can be submitted for approval.

For the backup AI, set `OPENAI_API_KEY`. For the call notetaker, set `NOTES_WEBHOOK_SECRET` and point it at
`https://<web app>/api/public/webhooks/call-notes`.

The worker runs all the time and costs money. Fly has no spending cap, so set an alert, and remove the Fly app and the
Supabase project when the demo is over.
