"use client";

import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { rememberCreator } from "@/components/dashboard/api";
import { HANDLE_MAX, handleProblem, normalizeHandle } from "@/lib/handle";

const field: CSSProperties = {
  width: "100%",
  background: "#1C2029",
  border: "1px solid #2F3542",
  borderRadius: 12,
  padding: "13px 14px",
  color: "#F2F4F8",
  font: "500 16px/1.3 'Space Grotesk'",
};
const label: CSSProperties = { font: "600 13px/1.3 'Space Grotesk'", color: "#C6CCD8" };

// "Priya Plays!" → "priya-plays", until they type a username themselves.
const suggest = (name: string) =>
  name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").slice(0, HANDLE_MAX).replace(/^-+|-+$/g, "");

export default function StartClient({ email }: { email: string }) {
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setHost(window.location.host), []);

  const handle = normalizeHandle(typed ?? suggest(name));
  const problem = handle ? handleProblem(handle) : null;

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError("Enter the name viewers will see");
    if (!handle || problem) return setError(problem ?? "Choose a username");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/creators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle, display_name: name }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not create your page");
      rememberCreator(d.id);
      window.location.href = "/dashboard";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create your page");
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: "100dvh", background: "#0B0D12", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form
        onSubmit={create}
        style={{ width: "100%", maxWidth: 440, background: "#14171F", border: "1px solid #262B36", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 18 }}
      >
        <div>
          <h1 style={{ font: "700 26px/1.2 'Space Grotesk'", margin: "0 0 6px" }}>Create your page</h1>
          <div style={{ font: "400 13px/1.5 'Space Grotesk'", color: "#8A93A5" }}>Signed in as {email}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <label htmlFor="name" style={label}>Name viewers will see</label>
          <input id="name" value={name} maxLength={60} autoFocus onChange={(e) => { setName(e.target.value); setError(""); }} style={field} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <label htmlFor="handle" style={label}>Username</label>
          <input
            id="handle"
            value={typed ?? suggest(name)}
            maxLength={HANDLE_MAX + 1}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="handle-help"
            onChange={(e) => { setTyped(e.target.value); setError(""); }}
            style={field}
          />
          <span id="handle-help" style={{ font: "400 13px/1.5 'Space Grotesk'", color: problem ? "#FF7B7B" : "#8A93A5", overflowWrap: "anywhere" }}>
            {problem ?? `Your link: ${host}/${handle || "username"}/tip`}
          </span>
        </div>
        {error && <div role="alert" style={{ font: "500 13px/1.5 'Space Grotesk'", color: "#FF7B7B" }}>{error}</div>}
        <button
          type="submit"
          disabled={busy}
          style={{ cursor: busy ? "wait" : "pointer", border: "none", borderRadius: 12, padding: 15, font: "700 15px/1 'Space Grotesk'", background: "#7C5CFF", color: "#fff", opacity: busy ? 0.6 : 1 }}
        >
          {busy ? "Creating…" : "Create page"}
        </button>
        <div style={{ font: "400 13px/1.5 'Space Grotesk'", color: "#8A93A5" }}>
          Your page can&apos;t take payments yet. Connecting your own Razorpay account is coming next.
        </div>
      </form>
    </div>
  );
}
