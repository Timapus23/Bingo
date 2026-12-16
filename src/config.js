// Supabase connection. The anon key is meant to be public: the database only lets it
// read games and call the PIN-checked functions in supabase/schema.sql.
// Values can also come from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY at build time.
// With both empty the app runs in demo mode and keeps games in this browser only.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://bsqivveyddggrxawnkyr.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_bCeesKW_wGYl1OZbphBb9Q_vCgFiKLq';
