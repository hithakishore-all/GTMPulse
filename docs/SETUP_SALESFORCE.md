# Use Salesforce as the system of record (optional)

GTM Pulse works without Salesforce. With it, the demo accounts and contacts live in your org, and each Postgres account carries its real `salesforce_id`.

1. **Get a free Developer Edition org** at <https://developer.salesforce.com/signup>.
2. **Install the Salesforce CLI** from <https://developer.salesforce.com/tools/salesforcecli> and check it works: `sf --version`.
3. **Sign in.** Run `sf org login web --alias pulse-dev`. This opens a browser, and you sign in yourself.
4. **Seed the org with anonymous Apex** (no import wizard needed):
   ```bash
   sf apex run --file salesforce/seed.apex --target-org pulse-dev
   ```
   The script deletes its own records first, so it's safe to re-run. It uses `BillingCountryCode` and `BillingStateCode`, so it works with state and country picklists. Anonymous Apex also avoids field-level security errors.
5. **Export the new IDs:**
   ```bash
   mkdir -p salesforce/export
   sf data query --query "SELECT Id, Description FROM Account WHERE Description LIKE 'GTM Pulse demo%'" --target-org pulse-dev --json > salesforce/export/accounts.json
   ```
6. **Build the sync SQL and run it** with the owner connection:
   ```bash
   python3 salesforce/build_sync_sql.py
   psql "$GTM_PULSE_ADMIN_DATABASE_URL" -f postgres/06_sync_salesforce.sql
   ```
   This adds `salesforce_id` to each account with `jsonb_set`. No `psql`? Paste the file into your provider's SQL editor.

No org? `postgres/06_sync_salesforce.sample.sql` does the same thing with stand-in IDs, so you can see the shape.

`salesforce/export/` and `postgres/06_sync_salesforce.sql` are git-ignored because they hold your org's record IDs.
