"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { rememberCreator, useDashboard } from "./api";

export type Me = { email: string; role: "admin" | "viewer" };

const TABS = [
  { path: "", label: "Earnings", key: "earnings" },
  { path: "/feed", label: "Live feed", key: "feed" },
  { path: "/history", label: "History", key: "history" },
  { path: "/settings", label: "Settings", key: "settings" },
] as const;

const ghostBtn: CSSProperties = {
  font: "600 12.5px/1 'Space Grotesk'",
  color: "#9AA3B2",
  textDecoration: "none",
  border: "1px solid #262B36",
  borderRadius: 10,
  padding: "10px 14px",
  background: "#14171F",
  cursor: "pointer",
};

// Shared top bar for every /dashboard page: brand, page title, tabs, the
// signed-in member, tip-page link and sign-out.
export default function DashboardHeader({
  active,
  title,
  me,
  actions,
}: {
  active: (typeof TABS)[number]["key"];
  title: string;
  me: Me | null;
  actions?: ReactNode;
}) {
  const router = useRouter();
  const { base, demo, tipHref, creatorId, creators, canStart, accepting } = useDashboard();

  async function signOut() {
    await createSupabaseBrowser().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  // A full load, not a client navigation: every screen's state belongs to one creator.
  function open(id: string) {
    if (id !== "new") rememberCreator(id);
    window.location.href = id === "new" ? "/start" : base;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "26px 0 4px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ font: "700 12px/1 'JetBrains Mono'", letterSpacing: ".14em", color: "#7C5CFF", textTransform: "uppercase" }}>
            OpenSuperChat
          </div>
          <h1 style={{ font: "700 26px/1.2 'Space Grotesk'", letterSpacing: "-0.01em", margin: "8px 0 0" }}>{title}</h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {(creators.length > 1 || canStart) && (
            <select
              aria-label="Dashboard"
              value={creatorId ?? ""}
              onChange={(e) => open(e.target.value)}
              style={{ ...ghostBtn, color: "#F2F4F8", maxWidth: 220 }}
            >
              {creators.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {canStart && <option value="new">Create your own page…</option>}
            </select>
          )}
          {me && (
            <span style={{ font: "500 11.5px/1 'JetBrains Mono'", color: "#545C6B" }}>
              {me.email} · {me.role}
            </span>
          )}
          {actions}
          <a href={tipHref} target="_blank" rel="noopener" style={ghostBtn}>
            Open tip page ↗
          </a>
          {demo ? (
            <Link href="/" style={{ ...ghostBtn, background: "transparent" }}>Leave demo</Link>
          ) : (
            <button onClick={signOut} style={{ ...ghostBtn, background: "transparent" }}>
              Sign out
            </button>
          )}
        </div>
      </div>
      <nav style={{ display: "flex", gap: 4, borderBottom: "1px solid #20242E" }}>
        {TABS.map((t) => {
          const on = t.key === active;
          return (
            <Link
              key={t.key}
              href={base + t.path}
              aria-current={on ? "page" : undefined}
              style={{
                padding: "10px 14px",
                marginBottom: -1,
                font: `${on ? 700 : 600} 13px/1 'Space Grotesk'`,
                color: on ? "#F2F4F8" : "#6B7385",
                textDecoration: "none",
                borderBottom: `2px solid ${on ? "#7C5CFF" : "transparent"}`,
              }}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
      {!accepting && (
        <div style={{ font: "500 13px/1.5 'Space Grotesk'", color: "#C6CCD8", background: "#1C2029", border: "1px solid #2F3542", borderRadius: 12, padding: "11px 14px" }}>
          This page can&apos;t take payments yet. Connecting your own Razorpay account is coming next; everything else is ready to set up.
        </div>
      )}
    </div>
  );
}
