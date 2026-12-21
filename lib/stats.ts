import { sql, type ProfileRow } from "./db";
import { REPORT_TZ, bucketForSpan, type Bucket, type Range, type Stats, type Totals } from "./report";

// Earnings aggregates (technical-design.md §8).
//
// "Earned" = money the creator still has: everything paid and not refunded.
// The spec's queries left out 'hidden', but hiding a Super Chat only takes it
// off stream; the payment stays with the creator, so it counts here.
const EARNED = sql`status in ('paid', 'approved', 'shown', 'hidden')`;
const AT = sql`coalesce(paid_at, created_at)`;

export async function getStats(profile: ProfileRow, range: Range): Promise<Stats> {
  const pid = profile.id;
  const feePercent = Number(profile.fee_percent) || 0;
  const unit = range === "today" ? "day" : range; // date_trunc / interval unit

  // Bounds stay text, and are cast `::text::timestamptz` in the queries. With a
  // bare `::timestamptz`, postgres.js sees a timestamp parameter and passes it
  // through a JS Date: '-infinity' throws and microseconds are lost.
  let start = "-infinity";
  let prev: { start: string; end: string } | null = null;
  let bucket: Bucket = range === "today" ? "hour" : "day";
  let first: string; // first and last bucket, local wall-clock time
  let last: string;

  if (range === "all") {
    const [r] = await sql<{ days: number; first: string }[]>`
      select extract(epoch from now() - coalesce(min(${AT}), now()))::float8 / 86400 as days,
             (coalesce(min(${AT}), now()) at time zone ${REPORT_TZ})::text as first
      from superchats where profile_id = ${pid} and ${EARNED}
    `;
    bucket = bucketForSpan(r.days);
    first = r.first;
    const [n] = await sql<{ t: string }[]>`select (now() at time zone ${REPORT_TZ})::text as t`;
    last = n.t;
  } else {
    // Previous period = the same elapsed slice of it (this Mon–Wed vs last
    // Mon–Wed). Against the full period every week would start at -90%.
    const step = `1 ${unit}`;
    const [b] = await sql<Record<"start" | "prev_start" | "prev_end" | "first" | "last", string>[]>`
      with t as (
        select now() at time zone ${REPORT_TZ} as n,
               date_trunc(${unit}, now() at time zone ${REPORT_TZ}) as s
      )
      select (s at time zone ${REPORT_TZ})::text as start,
             ((s - ${step}::interval) at time zone ${REPORT_TZ})::text as prev_start,
             ((n - ${step}::interval) at time zone ${REPORT_TZ})::text as prev_end,
             s::text as first,
             (s + ${step}::interval - interval '1 second')::text as last
      from t
    `;
    start = b.start;
    prev = { start: b.prev_start, end: b.prev_end };
    first = b.first;
    last = b.last;
  }

  const totals = (from: string, to: string) => sql<Totals[]>`
    select coalesce(sum(amount), 0)::float8 as gross,
           coalesce(sum(coalesce(razorpay_fee, round(amount * ${feePercent}::numeric / 100))), 0)::float8 as fee,
           count(*)::int as count,
           coalesce(max(amount), 0)::int as max,
           count(distinct lower(btrim(sender_name))) filter (where not coalesce(is_anonymous, false))::int as supporters,
           count(razorpay_fee)::int as "feeKnown"
    from superchats
    where profile_id = ${pid} and ${EARNED}
      and ${AT} >= ${from}::text::timestamptz and ${AT} < ${to}::text::timestamptz
  `;

  const [[now], before, [refunded], series, byTier, top] = await Promise.all([
    totals(start, "infinity"),
    prev ? totals(prev.start, prev.end) : Promise.resolve([]),
    sql<{ count: number; amount: number }[]>`
      select count(*)::int as count, coalesce(sum(amount), 0)::float8 as amount
      from superchats
      where profile_id = ${pid} and status = 'refunded' and ${AT} >= ${start}::text::timestamptz
    `,
    // Empty buckets are returned as zeros, so quiet days show as gaps.
    sql<Stats["series"]>`
      with b as (
        select generate_series(
          date_trunc(${bucket}, ${first}::text::timestamp),
          date_trunc(${bucket}, ${last}::text::timestamp),
          ${`1 ${bucket}`}::interval) as at
      ), s as (
        select date_trunc(${bucket}, ${AT} at time zone ${REPORT_TZ}) as at,
               sum(amount)::float8 as amount, count(*)::int as count
        from superchats
        where profile_id = ${pid} and ${EARNED} and ${AT} >= ${start}::text::timestamptz
        group by 1
      )
      select to_char(b.at, 'YYYY-MM-DD"T"HH24:MI') as at,
             coalesce(s.amount, 0) as amount, coalesce(s.count, 0) as count
      from b left join s using (at) order by b.at
    `,
    sql<Stats["byTier"]>`
      select coalesce(tier_name, 'No tier') as tier,
             (array_agg(tier_color order by ${AT} desc))[1] as color,
             sum(amount)::float8 as amount, count(*)::int as count
      from superchats
      where profile_id = ${pid} and ${EARNED} and ${AT} >= ${start}::text::timestamptz
      group by 1 order by 3 desc, 1
    `,
    // Names are self-typed: "Rahul" and "rahul " are treated as one person.
    sql<Stats["top"]>`
      select (array_agg(btrim(sender_name) order by ${AT} desc))[1] as name,
             sum(amount)::float8 as amount, count(*)::int as count
      from superchats
      where profile_id = ${pid} and ${EARNED} and ${AT} >= ${start}::text::timestamptz
        and not coalesce(is_anonymous, false) and btrim(sender_name) <> ''
      group by lower(btrim(sender_name)) order by 2 desc, 1 limit 10
    `,
  ]);

  return {
    range,
    totals: now,
    previous: before[0] ?? null,
    refunded,
    bucket,
    series,
    byTier,
    top,
    feePercent,
    retention: {
      mode: profile.retention_mode,
      count: profile.retention_count,
      days: profile.retention_days,
    },
  };
}
