import postgres from "postgres";

// Single shared connection (session pooler). `prepare: false` keeps it
// compatible with the transaction pooler too if the URL is swapped.
declare global {
  // eslint-disable-next-line no-var
  var __sql: ReturnType<typeof postgres> | undefined;
}

function create() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set — see .env.example");
  }
  return postgres(url, {
    ssl: "require",
    prepare: false,
    max: 4,
    idle_timeout: 30,
  });
}

export const sql = globalThis.__sql ?? (globalThis.__sql = create());

// 42703 undefined_column / 42P01 undefined_table: the code is newer than the
// database. Callers turn this into a 503 that names the migration instead of
// an anonymous 500.
export function isMissingSchema(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "42703" || code === "42P01";
}

export type ProfileRow = {
  id: string;
  user_id: string | null; // the account that made this page; null for the home creator
  handle: string | null;
  display_name: string;
  tagline: string | null;
  avatar_url: string | null;
  currency: string;
  razorpay_key_id: string | null;
  preset_amounts: number[] | null;
  min_amount: number;
  moderation_mode: "auto" | "approve" | "hold_below";
  hold_below_amount: number | null;
  fee_percent: string;
  is_live: boolean | null;
  overlay_settings: Record<string, unknown> | null;
  retention_mode: "unlimited" | "count" | "days";
  retention_count: number;
  retention_days: number;
};

export type TierRow = {
  id: number;
  profile_id: string;
  name: string;
  color: string;
  min_amount: number;
  max_message: number;
  pin_seconds: number;
};

// The "home" creator: the only one on a self-hosted install (lib/creators.ts).
export async function getProfile(): Promise<ProfileRow | null> {
  const rows = await sql<ProfileRow[]>`
    select * from profiles order by created_at asc, id asc limit 1
  `;
  return rows[0] ?? null;
}

export async function getTiers(profileId: string): Promise<TierRow[]> {
  return sql<TierRow[]>`
    select * from tiers where profile_id = ${profileId} order by min_amount asc
  `;
}
