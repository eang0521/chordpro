# Setting up accounts and the song library (Supabase)

R4E Worship (Rehearsing for Eternity) is a static site, hosted on Vercel. Signed-in
users' songs live in a Supabase project that the browser talks to directly; row-level security
keeps each person's songs private.
Until the project's URL and key are filled in (step 5), the app runs signed-out only, exactly as
before.

Everything here is done by hand in the Vercel and Supabase dashboards. It's all free tier.

## 0. Host the site on Vercel

1. Go to <https://vercel.com/new>, sign in with GitHub, and import the `eang0521/chordpro` repo
   (allow Vercel access to it when GitHub asks).
2. Vercel detects **Vite**. Leave the defaults (build `npm run build`, output `dist`) and
   click **Deploy**. No environment variables are needed.
3. The production address is `https://r4eworship.com` (a custom domain under the project's
   **Domains**; `r4e-chordpro.vercel.app` and `www.r4eworship.com` redirect to it).

From then on every push to `main` deploys to that address, and every other branch gets its own
preview address.

## 1. Create the Supabase project

1. Go to <https://supabase.com>, sign in (GitHub sign-in is fine) and click **New project**.
2. Pick your organization, name it `chordpro`, set a database password (keep it in your password
   manager; the app never needs it) and choose the region closest to you. Click **Create new project**.
3. Wait a minute or two for it to finish setting up.

Free projects are paused after about a week with no activity. Signing in or saving a song counts
as activity; if it does pause, **Restore** it from the dashboard and nothing is lost.

## 2. Create the songs table

1. **SQL Editor → New query**.
2. Paste all of [`migrations/0001_songs.sql`](migrations/0001_songs.sql) and click **Run**. It
   should say *Success. No rows returned*.
3. Check **Table Editor → songs** exists and is marked **RLS enabled**.

## 3. Sign-in with email and password

1. **Authentication → Sign In / Providers → Email**: make sure **Email** is enabled and
   **Allow new users to sign up** is on (or nobody can make an account).
2. Same page: keep **Confirm email** **on**. This matters: publishing rights (step 6) go by email
   address, so without confirmation anyone could create an account with a publisher's address and
   publish as them.
3. Same page: set **Minimum password length** to `8` (the app asks for 8 too), and turn on
   **Prevent use of leaked passwords** if your plan offers it.
4. Optional: **Authentication → Emails** to change the wording of the **Confirm signup** and
   **Reset Password** emails.

New accounts get one email, to confirm the address; after that people sign in with their
password. **Forgot password?** emails a link that signs them in and asks for a new password, and
signs out their other devices once it's saved. Anyone who made their account back when sign-in was
by emailed link has no password yet: they use **Forgot password?** once to choose one.

Supabase's built-in mailer only sends a few emails an hour and is meant for light use. That's
fine for you and a few friends; if more people use it, set up your own SMTP under
**Authentication → Emails → SMTP Settings** (Resend, Brevo and others have free tiers).

## 4. Redirect URLs

**Authentication → URL Configuration**:

- **Site URL**: `https://r4eworship.com/`
- **Redirect URLs**: add
  - `https://r4eworship.com/`
  - `http://localhost:5173/`
  - optionally `http://localhost:4173/` for `npm run preview`
  - optionally `https://*-eang0521s-projects.vercel.app/**` to sign in on branch previews (check
    the exact team name in a preview address; Supabase allows the `*` and `**` wildcards)

Confirmation and reset links come back to whichever of these the app is running on, and Supabase refuses any
address not on the list.

## 5. Connect the app

**Project Settings → API Keys** (or the **Connect** button):

- **Project URL**: `https://<project-ref>.supabase.co`
- **Publishable key** (`sb_publishable_…`), or the legacy **anon** key (`eyJ…`)

Put both in `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in
[`src/lib/supabaseClient.ts`](../src/lib/supabaseClient.ts). They are public by design;
row-level security is what protects the data. Never use the **secret** / **service_role**
key there: it bypasses row-level security.

## 6. Public songs

1. **SQL Editor → New query**: paste all of
   [`migrations/0002_public_songs.sql`](migrations/0002_public_songs.sql) and **Run**.
2. **Table Editor → publishers → Insert row**: add each person who may publish, by the email
   they sign in with, **in lowercase** (e.g. `someone@example.com`). Delete a row to take
   publishing away; their songs already published stay public.

Anyone can browse **Public songs** without signing in. Publishers see **Publish** (or
**Update public version**) on their own library songs, and **Remove from public songs** on the
public page of a song they published. The list itself can't be read or changed from the site,
only from this dashboard.

To take down any public song (whoever published it), delete its row in **Table Editor →
public_songs**.

## 7. Sets

**SQL Editor → New query**: paste all of [`migrations/0003_sets.sql`](migrations/0003_sets.sql)
and **Run**. Until then, **Sets** in the menu says it couldn't load them.

Each person's sets are private, like their songs. **Share link** on a set makes a link anyone
can open, signed in or not, to see that set and print it; it shows the songs as they are now,
so later edits come through. **Stop sharing** turns the link off, and sharing again makes a new
one.

## 8. Song versions

**SQL Editor → New query**: paste all of
[`migrations/0004_song_versions.sql`](migrations/0004_song_versions.sql) and **Run**, before
the app version that uses it is deployed (it reads the new columns). Every existing song
becomes a song with one unnamed ("Original") version; a public song joins the library song
it was published from. Group other versions by hand with **Move…** on a song's page.

## 9. Capo charts in shared sets

**SQL Editor → New query**: paste all of [`migrations/0005_set_capo.sql`](migrations/0005_set_capo.sql)
and **Run**. Capos set on a set's songs work in the set itself (and its PDF) without it; this
lets a shared set's link show them too. Until then, a shared set shows every song without its capo.

## 10. Edited slides in shared sets

**SQL Editor → New query**: paste all of [`migrations/0007_set_slides.sql`](migrations/0007_set_slides.sql)
and **Run**. Slides edited for a set's songs work in the set itself without it; this lets a shared
set's link present them too. Until then, a shared set shows the slides made from each song's words.

## 11. Site stats

1. **SQL Editor → New query**: paste all of
   [`migrations/0008_site_stats.sql`](migrations/0008_site_stats.sql) and **Run**, before the
   app version that records visits is deployed (until then its recording just fails quietly).
2. **Table Editor → stats_viewers → Insert row**: add your own sign-in email, **in lowercase**.
   Anyone on this list sees **Stats** in the menu once signed in; nobody else can read the numbers.

From then on the site records each screen shown and a few actions (downloads, printing,
presenting slides, creating an account) in `site_events`. It stores no cookies, IP addresses or
account ids: a browser is known by a random id it keeps itself, so "visitors" are browsers.
Nothing is recorded on the dev server, from browsers that ask not to be tracked, or from a
browser where **Count my own visits** is off on the Stats page (it starts off in the browser you
first open Stats in). Counting starts the day it goes live; there's no history before that.

Every visit counts as activity, so a site with visitors also keeps the project from pausing.
The table grows by a row per page view; if it ever gets large, clear out old rows with
`delete from public.site_events where created_at < now() - interval '13 months';`.

## 12. Deleting accounts

**SQL Editor → New query**: paste all of
[`migrations/0009_delete_account.sql`](migrations/0009_delete_account.sql) and **Run**. Until
then, **Delete my account** on the Privacy page says it couldn't delete the account.

It deletes the signed-in account itself, with its songs and sets, and takes its email off the
publishers and stats viewers lists. Songs it published stay in the public songs with no publisher.
To delete someone's account for them, use **Authentication → Users** in the dashboard.

## Checking row-level security

With two accounts (two email addresses, each signed in in its own browser), each sees only
their own songs. Opening another account's song id gives "That song isn't in your library any
more". In the SQL editor you can also pick the **authenticated** role and impersonate one user
to see that `select * from songs` returns only theirs.

## Adding Google sign-in later

Supabase supports it with no code beyond a button calling
`supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: authRedirectUrl() } })`.
Google's consent screen asks for a privacy policy URL (a short page on the site will do), then
an OAuth client whose redirect URI is the callback URL shown in Supabase's Google provider.
