# swap-requests

Every state change of a staff swap: create, change who is asked, cancel,
decline, accept, and the administrator's approve and reject. The browser
never writes the swap tables or the roster for a swap; it calls this.

| File | What it is |
| --- | --- |
| `index.ts` | Who is calling (a signed-in user, or the database) and which action. |
| `actions.js` | What each action does. Plain JavaScript, tested in `actions.test.js` with an in-memory store. |
| `store.ts` | The real database behind `actions.js` (service role). |
| `email.ts` | The one email layout every swap event uses. |
| `../_shared/swapRules.js` | The rules. The browser imports the same file through `src/lib/swapRules.js`. |

The database side (tables, access rules, the functions that apply a swap in
one transaction, the trigger that cancels a request when its shift is
edited, the hourly expiry job) is
`supabase/migrations/20261209100000_swap_enum_values.sql` and
`20261209100100_staff_swaps.sql`. After applying them, run
`supabase/tests/staff_swaps_verify.sql`.

## One-time setup

1. **Deploy without JWT verification** — the database calls this with no
   user session; the function checks the user's JWT itself:

   ```bash
   supabase functions deploy swap-requests --no-verify-jwt
   ```

2. **Pick a secret**, e.g. `openssl rand -hex 32`.

3. **Function secrets** (Project Settings → Edge Functions → Secrets):

   | Name | Required | Notes |
   | --- | --- | --- |
   | `SWAP_REQUESTS_SECRET` | yes | The secret from step 2. |
   | `GMAIL_SMTP_USER` / `GMAIL_SMTP_PASS` | yes | Already set for the other email functions; secrets are per project. |
   | `APP_URL` | recommended | The production URL, for the "Open in RotaCat" button. Without it the button is left out. |

4. **Vault secrets**, so the database knows where to send its emails (SQL
   editor, once):

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/swap-requests', 'swap_requests_url');
   select vault.create_secret('<the secret from step 2>', 'swap_requests_secret');
   ```

   Until both exist the trigger and the hourly job still write their in-app
   notices and simply send no email (a warning goes to the Postgres log).

## Who is emailed

| Event | Requester | Colleagues asked | Administrators |
| --- | --- | --- | --- |
| Request created | | each: app + email | |
| A colleague declines | app | | |
| Accepted, no rule broken, applied | app + email | winner: app + email; others "filled": app + email | app |
| Accepted, needs admin | app + email | others "filled": app + email | app + email |
| Admin approves or rejects | app + email | winner: app + email | |
| Cancelled, expired | app | still-waiting colleagues: app | |
| Admin undo, or the shift edited under an open request | app + email | app + email | |
| Waiting for admin, shift within 24 hours (once) | | | app + email |

"App" is a row in `notifications`. The bell that shows them is not built
yet (`docs/notifications/BUILD_PLAN.md`); the Swaps page and email are how
people find out.
