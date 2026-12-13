import "server-only";
import { createClient } from "@supabase/supabase-js";

/* The service role: every table, past row-level security. A Client Component
   that imports this, even through another file, fails the build. */

export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);
