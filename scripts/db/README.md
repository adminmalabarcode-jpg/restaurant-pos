# Database backups and staging

## Nightly backup (free)
`.github/workflows/db-backup.yml` dumps production every night at 02:30 IST, encrypts it with
`BACKUP_PASSPHRASE` and keeps it 30 days under GitHub → Actions → "Nightly database backup" → a run → Artifacts.
Uploaded files (logos, photos, screenshots) live in Supabase Storage and are not in the dump.

### Restore a backup
```sh
gpg --decrypt backup-2026-12-14.tar.gz.gpg > backup.tar.gz   # asks for BACKUP_PASSPHRASE
mkdir b && tar -xzf backup.tar.gz -C b
# Into an EMPTY project (never over a live database without a plan):
pg_restore --dbname="$TARGET_DB_URL" --no-owner --data-only --disable-triggers b/auth-storage.dump
pg_restore --dbname="$TARGET_DB_URL" --no-owner b/public.dump
```
To bring back one business only, restore into a spare project and copy that business's rows
(`where restaurant_id = '…'`) back to production.

## Staging
`restaurant-pos-staging` (project `hnhpcldzdlcbuvwhwfcd`) is a separate free Supabase project.
Preview deployments on Vercel use it; production uses `restaurant-pos`.
Refresh it from production with GitHub → Actions → "Copy production to staging" → Run workflow.
New migrations go to staging first, then production when the branch is merged.
