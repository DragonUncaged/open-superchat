"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/nav";

const inputStyle: CSSProperties = {
  width: "100%",
  background: "#1C2029",
  border: "1px solid #262B36",
  borderRadius: 12,
  padding: "13px 14px",
  color: "#F2F4F8",
  font: "500 14px/1.3 'Space Grotesk'",
  outline: "none",
};

type Mode = "signin" | "signup" | "magic";

// `open`: anyone may create an account (lib/mode.ts signupOpen).
export default function LoginClient({ demo, open }: { demo: boolean; open: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  // Must stay on this origin — see lib/nav.ts for why startsWith("/") alone
  // still lets "//evil.com" through.
  const next = safeNextPath(params.get("next"));

  const [mode, setMode] = useState<Mode>(open && next === "/start" ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The link only signs in the browser that asked for it, but it confirms the
  // address wherever it is opened.
  const [notice, setNotice] = useState(
    params.get("error") === "auth_callback"
      ? "That link has expired or was opened in another browser. If you were confirming your email, it may have worked: sign in with your password."
      : ""
  );

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = createSupabaseBrowser();
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (error) throw new Error(error.message);
        router.push(next);
        router.refresh();
      } else if (mode === "signup") {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || "Could not create the account");
        if (d.needsConfirmation) {
          setNotice("Almost there: open the link we just emailed you. No email? You may already have an account, so try signing in.");
          setMode("signin");
        } else {
          const { error } = await supabase.auth.signInWithPassword({
            email: email.trim().toLowerCase(),
            password,
          });
          if (error) throw new Error(error.message);
          router.push(next);
          router.refresh();
        }
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim().toLowerCase(),
          options: {
            shouldCreateUser: false, // strangers never get accounts
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (error) throw new Error(error.message);
        setNotice("Magic link sent — check your inbox.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "#0B0D12",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "#14171F",
          border: "1px solid #262B36",
          borderRadius: 20,
          padding: 28,
          boxShadow: "0 0 60px rgba(124,92,255,.12), 0 30px 80px rgba(0,0,0,.5)",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 4 }}>
          <div style={{ font: "700 12px/1 'JetBrains Mono'", letterSpacing: ".16em", color: "#7C5CFF", textTransform: "uppercase" }}>
            OpenSuperChat
          </div>
          <h1 style={{ font: "700 22px/1.2 'Space Grotesk'", margin: "10px 0 6px" }}>
            {mode !== "signup" ? "Creator dashboard" : open ? "Create an account" : "First-time setup"}
          </h1>
          <div style={{ font: "400 12.5px/1.5 'Space Grotesk'", color: "#6B7385" }}>
            {!open
              ? "Access is allowlist-only — there is no public signup."
              : mode === "signup"
                ? "Next, you'll pick a username for your tip page."
                : "Manage your tip page, alerts and earnings."}
          </div>
        </div>

        <input
          type="email"
          value={email}
          onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
          placeholder="you@example.com"
          style={inputStyle}
        />
        {mode !== "magic" && (
          <input
            type="password"
            value={password}
            onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder={mode === "signup" ? "Choose a password (8+ chars)" : "Password"}
            style={inputStyle}
          />
        )}

        {error && (
          <div style={{ font: "500 12.5px/1.5 'Space Grotesk'", color: "#FF7B7B", background: "rgba(255,82,82,.08)", border: "1px solid rgba(255,82,82,.3)", borderRadius: 10, padding: "10px 12px" }}>
            {error}
          </div>
        )}
        {notice && (
          <div style={{ font: "500 12.5px/1.5 'Space Grotesk'", color: "#6EE7A0", background: "rgba(0,200,83,.08)", border: "1px solid rgba(0,200,83,.3)", borderRadius: 10, padding: "10px 12px" }}>
            {notice}
          </div>
        )}

        <button
          onClick={submit}
          disabled={busy || !email.trim() || (mode !== "magic" && !password)}
          style={{
            cursor: busy ? "wait" : "pointer",
            border: "none",
            borderRadius: 12,
            padding: 14,
            font: "700 14px/1 'Space Grotesk'",
            background: "#7C5CFF",
            color: "#fff",
            boxShadow: "0 0 28px rgba(124,92,255,.4)",
            opacity: busy || !email.trim() || (mode !== "magic" && !password) ? 0.6 : 1,
            transition: "all .2s ease",
          }}
        >
          {busy
            ? "Working…"
            : mode === "signin"
              ? "Sign in"
              : mode === "signup"
                ? "Create my account"
                : "Send magic link"}
        </button>

        <div style={{ display: "flex", justifyContent: "space-between", font: "500 12px/1 'Space Grotesk'" }}>
          {mode !== "signin" ? (
            <button onClick={() => { setMode("signin"); setError(""); }} style={linkBtn}>
              ← Sign in
            </button>
          ) : (
            <button onClick={() => { setMode("signup"); setError(""); }} style={linkBtn}>
              {open ? "New here? Create an account" : "First time? Set a password"}
            </button>
          )}
          {mode !== "magic" && (
            <button onClick={() => { setMode("magic"); setError(""); }} style={linkBtn}>
              Email me a magic link
            </button>
          )}
        </div>
        {demo && (
          <div style={{ borderTop: "1px solid #262B36", paddingTop: 16, textAlign: "center", font: "400 13px/1.5 'Space Grotesk'", color: "#8A93A5" }}>
            Just looking? <Link href="/demo" style={{ color: "#B4A3FF", fontWeight: 600 }}>Try the demo</Link>, no account needed.
          </div>
        )}
      </div>
    </div>
  );
}

const linkBtn: CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  color: "#9AA3B2",
  font: "500 12px/1 'Space Grotesk'",
  padding: 4,
};
