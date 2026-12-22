import { DEFAULT_DASHBOARD, type DashboardApi } from "@/components/dashboard/api";
import { DEMO_VERSION, demoRequest, seedDemo, sendDemoChat, type DemoState } from "@/lib/demo";

// The demo's "database": this browser's localStorage, so the viewer page and
// the dashboard share it across tabs. Nothing is sent to the server.
const KEY = "osc-demo";
const MAX_AGE_MS = 6 * 3600_000; // then "2 minutes ago" is no longer true: start fresh
let memory: DemoState | null = null; // for browsers that block storage

export function readDemo(): DemoState {
  const now = Date.now();
  let s = memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) s = JSON.parse(raw) as DemoState;
  } catch {}
  if (s?.v === DEMO_VERSION && now - s.seededAt < MAX_AGE_MS) return s;
  s = seedDemo(now);
  save(s);
  return s;
}

function save(s: DemoState) {
  memory = s;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

export function resetDemo() {
  save(seedDemo(Date.now()));
}

export async function payDemo(input: Parameters<typeof sendDemoChat>[1]) {
  await new Promise((r) => setTimeout(r, 900)); // long enough to see the "processing" step
  const s = readDemo();
  const sent = sendDemoChat(s, input, Date.now());
  save(s);
  return sent;
}

export const demoApi: DashboardApi = {
  ...DEFAULT_DASHBOARD,
  demo: true,
  base: "/demo",
  tipHref: "/demo/tip",
  async fetch(path, init) {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    // A preview in a background tab must not play an alert nobody is watching.
    if (document.visibilityState === "hidden") body.want = 0;
    const s = readDemo();
    const r = demoRequest(s, init?.method ?? "GET", path, body, Date.now());
    if (r.changed) save(s);
    return new Response(JSON.stringify(r.body), { status: r.status });
  },
};
