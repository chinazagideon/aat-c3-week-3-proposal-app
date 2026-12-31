# Go-live checklist

This build is for fictional client data only. Everything here must be done before real client data goes in.

## Before the demo deployment

- [ ] Turn off the Data API in the Supabase project's settings, before the first migration. It can put every table on the web, including password hashes, and ours have no row-level security.
- [ ] Check that the Supabase project runs Postgres 17, the version we test on.
- [ ] Check that the first migration turned on the `vector` extension. If it wasn't allowed to, turn it on under Database, Extensions, and deploy again.
- [ ] Set every key as a Fly secret, or a Secret on Vercel for the web app, never in a file.
- [ ] Try OpenAI, Voyage and Resend with real keys. Until now only stand-ins have answered. For OpenAI, check that drafts aren't cut short: its hidden reasoning counts towards our 8,000-token limit.

## Before real client data

- [ ] Opt out of Voyage using our data for training. It needs a payment method on file and an organization Admin: Voyage dashboard, Organization, Terms of Service.
- [ ] Agree data processing terms with each provider that gets client data: Anthropic, OpenAI, Voyage, Resend, Fly, Vercel and Supabase.
- [ ] Move off Supabase's Free plan, which has no automatic backups.
- [ ] Connect to the database with `sslmode=verify-full` and Supabase's certificate. `require` encrypts but doesn't check who is answering.
- [ ] Accept, or remove, the 30-day retention that Claude Opus 5.6 requires.
- [ ] Turn on email before adding real people. Without it, links for choosing a password have to be made on the server.
- [ ] Have everyone whose password an Admin once set choose a new one, because that Admin has seen it.
- [ ] Set retention periods for proposals, uploaded text and access logs.
- [ ] Add automatic detection of names in free text. Today only the names typed in the form are hidden, so a shortened company name gets through.
- [ ] Remove the demo accounts and the "made-up client details only" notice.
- [ ] Restore a backup of the live database into a spare one, and check it.
