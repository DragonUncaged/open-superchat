// The one polling loop every overlay mode uses: token header, backoff, and a
// connection state the stage can show.

import type { DashboardApi } from "@/components/dashboard/api";

export type Conn = {
  state: "connecting" | "ok" | "retrying" | "unauthorized" | "unavailable";
  msg: string;
};
export const CONNECTING: Conn = { state: "connecting", msg: "Connecting…" };
const OK: Conn = { state: "ok", msg: "" };

const POLL_MS = 2000;
const MAX_BACKOFF_MS = 15_000;

export function startPolling<T>({
  fetch,
  token,
  body,
  onData,
  onConn,
}: {
  fetch: DashboardApi["fetch"]; // the demo answers without a server
  token: string;
  body: () => object;
  onData: (data: T) => void;
  onConn: (c: Conn) => void;
}): () => void {
  if (!token) {
    onConn({ state: "unauthorized", msg: "This overlay URL has no token" });
    return () => {};
  }
  let stopped = false;
  let failures = 0;
  let timer: number | undefined;
  const again = (ms: number) => {
    if (!stopped) timer = window.setTimeout(poll, ms);
  };
  const fail = (c: Conn) => {
    failures++;
    onConn(c);
    again(Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** failures));
  };

  async function poll() {
    try {
      const res = await fetch("/api/overlay/poll", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Overlay-Token": token },
        body: JSON.stringify(body()),
        cache: "no-store",
      });
      if (stopped) return;
      if (res.status === 401) {
        onConn({ state: "unauthorized", msg: "Overlay token rejected — copy the overlay URL again from the dashboard" });
        return again(10_000);
      }
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        if (stopped) return;
        return fail({ state: res.status === 503 ? "unavailable" : "retrying", msg: d.error || `Server answered ${res.status}` });
      }
      const data = (await res.json()) as T;
      if (stopped) return;
      failures = 0;
      onConn(OK);
      onData(data);
      again(POLL_MS);
    } catch {
      if (!stopped) fail({ state: "retrying", msg: "Can't reach the server — retrying" });
    }
  }

  void poll();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}
