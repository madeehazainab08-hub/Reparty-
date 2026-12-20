# Reparty
1. Create a Supabase project; run `supabase/schema.sql` in the SQL editor.
2. Auth > URL config: add your dev/deploy URL to redirect URLs (email magic link).
3. `cp .env.example .env` and fill the two values.
4. `npm install && npm run dev`
5. To use the Vendor tab: sign in once, then set `vendors.owner_id` to your auth user id.
