"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useDashboard } from "@/components/dashboard/api";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import { formatINR } from "@/lib/tiers";
import { HANDLE_MAX, handleProblem, normalizeHandle } from "@/lib/handle";

type Admin = { email: string; role: string; created_at: string | null };
type Me = { email: string; role: "admin" | "viewer" };
type RetentionMode = "unlimited" | "count" | "days";
type ModerationMode = "auto" | "approve" | "hold_below";
type Profile = {
  handle: string | null;
  display_name: string;
  moderation_mode: ModerationMode;
  hold_below_amount: number | null;
  tagline: string | null;
  is_live: boolean | null;
  retention_mode: RetentionMode;
  retention_count: number;
  retention_days: number;
};
// From GET /api/settings (members only). The public /api/health only says
// { ok }, so it can't drive this card. When the settings read itself fails,
// only `db` is known.
type Health = {
  db: boolean;
  razorpay?: boolean;
  razorpayKeyId?: string | null;
  razorpayMode?: "test" | "live" | null;
  webhookSecret?: boolean;
};

const card: CSSProperties = {
  background: "#14171F",
  border: "1px solid #262B36",
  borderRadius: 16,
  padding: 22,
  display: "flex",
  flexDirection: "column",
  gap: 14,
};

const label: CSSProperties = {
  font: "600 11.5px/1 'Space Grotesk'",
  color: "#9AA3B2",
};

const inputStyle: CSSProperties = {
  width: "100%",
  background: "#1C2029",
  border: "1px solid #262B36",
  borderRadius: 12,
  padding: "12px 13px",
  color: "#F2F4F8",
  font: "500 13.5px/1.3 'Space Grotesk'",
  outline: "none",
};

const sectionTitle: CSSProperties = {
  font: "700 15px/1.2 'Space Grotesk'",
  color: "#F2F4F8",
};

const sectionSub: CSSProperties = {
  font: "400 12px/1.5 'Space Grotesk'",
  color: "#6B7385",
};

function Pill({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: 999,
        background: ok ? "rgba(0,200,83,.12)" : "rgba(255,196,0,.1)",
        border: `1px solid ${ok ? "rgba(0,200,83,.4)" : "rgba(255,196,0,.35)"}`,
        font: "600 10.5px/1 'JetBrains Mono'",
        color: ok ? "#00C853" : "#FFC400",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: ok ? "#00C853" : "#FFC400" }} />
      {ok ? yes : no}
    </span>
  );
}

function RoleChip({ role }: { role: string }) {
  const admin = role === "admin";
  return (
    <span
      style={{
        padding: "3px 9px",
        borderRadius: 999,
        font: "700 9.5px/1 'JetBrains Mono'",
        letterSpacing: ".06em",
        textTransform: "uppercase",
        background: admin ? "rgba(124,92,255,.14)" : "rgba(154,163,178,.1)",
        border: `1px solid ${admin ? "rgba(124,92,255,.45)" : "rgba(154,163,178,.3)"}`,
        color: admin ? "#B4A3FF" : "#9AA3B2",
        flex: "none",
      }}
    >
      {admin ? "Admin" : "View only"}
    </span>
  );
}

export default function SettingsClient() {
  const { fetch, accepting } = useDashboard();
  const router = useRouter();

  const [me, setMe] = useState<Me | null>(null);
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "viewer">("admin");
  const [adminError, setAdminError] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [tagline, setTagline] = useState("");
  const [handle, setHandle] = useState("");
  const [platform, setPlatform] = useState(false); // many creators: usernames matter
  const [origin, setOrigin] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isLive, setIsLive] = useState(false);
  const [retentionMode, setRetentionMode] = useState<RetentionMode>("unlimited");
  const [retentionCount, setRetentionCount] = useState(2000);
  const [retentionDays, setRetentionDays] = useState(7);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [retState, setRetState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [modMode, setModMode] = useState<ModerationMode>("auto");
  const [holdBelow, setHoldBelow] = useState(100);
  const [modState, setModState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [modError, setModError] = useState("");

  const [health, setHealth] = useState<Health | null>(null);

  const isAdmin = me?.role === "admin";
  const wantedHandle = normalizeHandle(handle);
  const usernameProblem =
    wantedHandle === (profile?.handle ?? "") && wantedHandle ? null : handleProblem(wantedHandle);
  const adminCount = admins.filter((a) => a.role === "admin").length;

  useEffect(() => {
    setOrigin(window.location.host);
    fetch("/api/admins").then(async (r) => {
      if (r.status === 401) {
        window.location.href = "/login";
        return;
      }
      const d = await r.json();
      setAdmins(d.admins ?? []);
      setMe(d.me ?? null);
    });
    fetch("/api/settings")
      .then(async (r) => {
        if (r.status === 401) return {};
        const d = await r.json().catch(() => null);
        if (!d?.profile) throw new Error(String(r.status));
        return d;
      })
      .then((d) => {
        if (d.connections) setHealth(d.connections);
        setPlatform(Boolean(d.platform));
        if (d.profile) {
          setProfile(d.profile);
          setDisplayName(d.profile.display_name ?? "");
          setTagline(d.profile.tagline ?? "");
          setHandle(d.profile.handle ?? "");
          setIsLive(Boolean(d.profile.is_live));
          setRetentionMode(d.profile.retention_mode ?? "unlimited");
          setRetentionCount(d.profile.retention_count ?? 2000);
          setRetentionDays(d.profile.retention_days ?? 7);
          setModMode(d.profile.moderation_mode ?? "auto");
          if (d.profile.hold_below_amount) setHoldBelow(d.profile.hold_below_amount);
        }
      })
      .catch(() => setHealth({ db: false }));
  }, [fetch]);

  async function addAdmin() {
    const email = newEmail.trim().toLowerCase();
    if (!email) return;
    setAdminBusy(true);
    setAdminError("");
    try {
      const res = await fetch("/api/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role: newRole }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not add admin");
      setAdmins(d.admins);
      setNewEmail("");
    } catch (e) {
      setAdminError(e instanceof Error ? e.message : "Could not add admin");
    } finally {
      setAdminBusy(false);
    }
  }

  async function removeAdmin(email: string) {
    setAdminBusy(true);
    setAdminError("");
    try {
      const res = await fetch("/api/admins", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not remove admin");
      setAdmins(d.admins);
    } catch (e) {
      setAdminError(e instanceof Error ? e.message : "Could not remove admin");
    } finally {
      setAdminBusy(false);
    }
  }

  async function saveProfile() {
    setSaveState("saving");
    setSaveError("");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName,
          tagline,
          is_live: isLive,
          ...(platform && handle.trim() ? { handle } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not save");
      if (d.profile) {
        setProfile(d.profile);
        setHandle(d.profile.handle ?? "");
      }
      router.refresh(); // the header's name and tip-page link come from the server
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 1800);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save");
      setSaveState("error");
    }
  }

  async function saveModeration() {
    setModState("saving");
    setModError("");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moderation_mode: modMode, hold_below_amount: holdBelow }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not save");
      setModState("saved");
      setTimeout(() => setModState("idle"), 1800);
    } catch (e) {
      setModError(e instanceof Error ? e.message : "Could not save");
      setModState("error");
    }
  }

  async function saveRetention() {
    setRetState("saving");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          retention_mode: retentionMode,
          retention_count: retentionCount,
          retention_days: retentionDays,
        }),
      });
      if (!res.ok) throw new Error();
      setRetState("saved");
      setTimeout(() => setRetState("idle"), 1800);
    } catch {
      setRetState("error");
    }
  }

  return (
    <div style={{ minHeight: "100dvh", background: "#0B0D12", padding: "0 16px 60px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <DashboardHeader active="settings" title="Settings" me={me} />

        {/* Profile */}
        <section style={card}>
          <div>
            <div style={sectionTitle}>Profile</div>
            <div style={sectionSub}>Drives your public tip page — name, tagline and the LIVE badge.</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={label}>Display name</span>
            <input
              value={displayName}
              onInput={(e) => setDisplayName((e.target as HTMLInputElement).value)}
              disabled={!isAdmin}
              style={{ ...inputStyle, opacity: isAdmin ? 1 : 0.6 }}
            />
          </div>
          {platform && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={label}>Username</span>
              <input
                aria-label="Username"
                value={handle}
                maxLength={HANDLE_MAX + 1}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onInput={(e) => setHandle((e.target as HTMLInputElement).value)}
                disabled={!isAdmin}
                style={{ ...inputStyle, opacity: isAdmin ? 1 : 0.6 }}
              />
              <span style={{ font: "400 12px/1.5 'Space Grotesk'", color: usernameProblem ? "#FF7B7B" : "#8A93A5" }}>
                {usernameProblem ??
                  (wantedHandle !== (profile?.handle ?? "")
                    ? `Your link becomes ${origin}/${wantedHandle}/tip. The old one will lead there too.`
                    : `Your tip page: ${origin}/${wantedHandle}/tip`)}
              </span>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={label}>Tagline</span>
            <input
              value={tagline}
              onInput={(e) => setTagline((e.target as HTMLInputElement).value)}
              disabled={!isAdmin}
              style={{ ...inputStyle, opacity: isAdmin ? 1 : 0.6 }}
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <button
              onClick={() => isAdmin && setIsLive(!isLive)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                cursor: isAdmin ? "pointer" : "not-allowed",
                borderRadius: 12,
                padding: "10px 13px",
                border: `1px solid ${isLive ? "rgba(255,82,82,.5)" : "#262B36"}`,
                background: isLive ? "rgba(255,82,82,.1)" : "#1C2029",
                color: isLive ? "#FF7B7B" : "#9AA3B2",
                font: "600 12px/1 'Space Grotesk'",
                transition: "all .18s ease",
                opacity: isAdmin ? 1 : 0.6,
              }}
            >
              <span
                style={{
                  width: 32,
                  height: 19,
                  borderRadius: 999,
                  background: isLive ? "#FF5252" : "#3A414D",
                  position: "relative",
                  transition: "background .18s ease",
                  flex: "none",
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    top: 2,
                    left: isLive ? 15 : 2,
                    width: 15,
                    height: 15,
                    borderRadius: "50%",
                    background: "#fff",
                    transition: "left .18s ease",
                  }}
                />
              </span>
              {isLive ? "LIVE now" : "Offline"}
            </button>
            <button
              onClick={saveProfile}
              disabled={saveState === "saving" || !profile || !isAdmin}
              style={{
                cursor: profile && isAdmin ? "pointer" : "not-allowed",
                border: "none",
                borderRadius: 12,
                padding: "12px 22px",
                font: "700 13px/1 'Space Grotesk'",
                background: saveState === "saved" ? "#00C853" : "#7C5CFF",
                color: "#fff",
                boxShadow: "0 0 24px rgba(124,92,255,.35)",
                transition: "all .2s ease",
                opacity: saveState === "saving" || !isAdmin ? 0.6 : 1,
              }}
            >
              {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved ✓" : saveState === "error" ? "Retry save" : "Save profile"}
            </button>
          </div>
          {saveError && (
            <div role="alert" style={{ font: "500 12.5px/1.5 'Space Grotesk'", color: "#FF7B7B" }}>{saveError}</div>
          )}
        </section>

        {/* Access — the admins allowlist */}
        <section style={card}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div>
              <div style={sectionTitle}>Dashboard access</div>
              <div style={sectionSub}>
                People who can open this dashboard. <strong>Admin</strong> = full control,{" "}
                <strong>View only</strong> = can look, can&apos;t change anything. They sign in with the email you add.
                When you remove an admin, reset the overlay link in Live feed too: they may have a copy.
              </div>
            </div>
            <span style={{ font: "600 10.5px/1 'JetBrains Mono'", color: "#545C6B" }}>
              {admins.length} member{admins.length === 1 ? "" : "s"}
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {admins.map((a) => {
              const lastAdmin = a.role === "admin" && adminCount <= 1;
              const canRemove = isAdmin && !lastAdmin;
              return (
                <div
                  key={a.email}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    background: "#1C2029",
                    border: "1px solid #262B36",
                    borderRadius: 12,
                    padding: "11px 13px",
                  }}
                >
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: "rgba(124,92,255,.14)",
                      border: "1px solid rgba(124,92,255,.4)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      font: "700 12px/1 'Space Grotesk'",
                      color: "#B4A3FF",
                      flex: "none",
                    }}
                  >
                    {a.email[0].toUpperCase()}
                  </span>
                  <span
                    style={{
                      font: "500 13.5px/1.3 'Space Grotesk'",
                      color: "#F2F4F8",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {a.email}
                    {me?.email === a.email && <span style={{ color: "#545C6B" }}> (you)</span>}
                  </span>
                  <RoleChip role={a.role} />
                  <button
                    onClick={() => removeAdmin(a.email)}
                    disabled={adminBusy || !canRemove}
                    title={lastAdmin ? "You can't remove the last admin" : !isAdmin ? "View-only access" : "Remove"}
                    style={{
                      cursor: canRemove ? "pointer" : "not-allowed",
                      border: "1px solid rgba(255,82,82,.35)",
                      borderRadius: 9,
                      padding: "7px 12px",
                      font: "600 11.5px/1 'Space Grotesk'",
                      background: "transparent",
                      color: canRemove ? "#FF7B7B" : "#545C6B",
                      opacity: canRemove ? 1 : 0.5,
                      transition: "all .18s ease",
                      flex: "none",
                    }}
                  >
                    Remove
                  </button>
                </div>
              );
            })}
            {!admins.length && <div style={{ ...sectionSub, padding: "6px 2px" }}>Loading members…</div>}
          </div>

          <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
            <input
              type="email"
              value={newEmail}
              onInput={(e) => setNewEmail((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => e.key === "Enter" && addAdmin()}
              placeholder="teammate@gmail.com"
              disabled={!isAdmin}
              style={{ ...inputStyle, flex: 1, minWidth: 180, opacity: isAdmin ? 1 : 0.6 }}
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as "admin" | "viewer")}
              disabled={!isAdmin}
              style={{
                background: "#1C2029",
                border: "1px solid #262B36",
                borderRadius: 12,
                padding: "0 12px",
                color: "#F2F4F8",
                font: "600 12.5px/1 'Space Grotesk'",
                outline: "none",
                cursor: isAdmin ? "pointer" : "not-allowed",
                opacity: isAdmin ? 1 : 0.6,
              }}
            >
              <option value="admin">Admin</option>
              <option value="viewer">View only</option>
            </select>
            <button
              onClick={addAdmin}
              disabled={adminBusy || !newEmail.trim() || !isAdmin}
              style={{
                cursor: newEmail.trim() && isAdmin ? "pointer" : "not-allowed",
                border: "none",
                borderRadius: 12,
                padding: "12px 20px",
                font: "700 13px/1 'Space Grotesk'",
                background: newEmail.trim() && isAdmin ? "#7C5CFF" : "#20242E",
                color: newEmail.trim() && isAdmin ? "#fff" : "#545C6B",
                transition: "all .2s ease",
                whiteSpace: "nowrap",
              }}
            >
              Add member
            </button>
          </div>
          {adminError && (
            <div style={{ font: "500 12px/1.4 'Space Grotesk'", color: "#FF7B7B" }}>{adminError}</div>
          )}
          <div style={{ ...sectionSub, borderTop: "1px solid #20242E", paddingTop: 12 }}>
            Enforced at three layers: login middleware, the server-side dashboard gate, and Postgres RLS on
            every table. Someone who isn&apos;t listed here sees an &quot;access denied&quot; screen even if
            they somehow authenticate.
          </div>
        </section>

        {/* Moderation — what reaches the overlay without you */}
        <section style={card}>
          <div>
            <div style={sectionTitle}>Moderation</div>
            <div style={sectionSub}>
              What happens when a payment lands. Held Super Chats wait in Live feed until you approve
              them; nothing is ever refunded automatically.
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(
              [
                ["auto", "Auto-show", "Every paid Super Chat goes straight to the overlay"],
                ["approve", "Approve first", "Everything waits for you in Live feed"],
                ["hold_below", "Hold small ones", "Below the amount waits for you; at or above it shows at once"],
              ] as [ModerationMode, string, string][]
            ).map(([mode, title, desc]) => {
              const sel = modMode === mode;
              return (
                <button
                  key={mode}
                  onClick={() => isAdmin && setModMode(mode)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    textAlign: "left",
                    cursor: isAdmin ? "pointer" : "not-allowed",
                    background: sel ? "rgba(124,92,255,.08)" : "#1C2029",
                    border: `1px solid ${sel ? "rgba(124,92,255,.5)" : "#262B36"}`,
                    borderRadius: 12,
                    padding: "11px 13px",
                    opacity: isAdmin ? 1 : 0.6,
                    transition: "all .15s ease",
                  }}
                >
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      border: `2px solid ${sel ? "#7C5CFF" : "#3A414D"}`,
                      background: sel ? "#7C5CFF" : "transparent",
                      flex: "none",
                      boxShadow: sel ? "inset 0 0 0 2px #1C2029" : "none",
                    }}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", font: "600 13px/1.3 'Space Grotesk'", color: "#F2F4F8" }}>{title}</span>
                    <span style={{ display: "block", font: "400 11.5px/1.4 'Space Grotesk'", color: "#6B7385" }}>{desc}</span>
                  </span>
                  {mode === "hold_below" && (
                    <span style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
                      <span style={{ font: "700 13px/1 'JetBrains Mono'", color: "#6B7385" }}>₹</span>
                      <input
                        type="number"
                        value={holdBelow}
                        min={1}
                        max={500000}
                        disabled={!isAdmin}
                        aria-label="Hold Super Chats below this amount"
                        onClick={(e) => e.stopPropagation()}
                        onInput={(e) => setHoldBelow(Number((e.target as HTMLInputElement).value))}
                        style={{ ...inputStyle, width: 100, textAlign: "right", font: "600 13px/1 'JetBrains Mono'" }}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <span style={{ font: "500 12px/1.4 'Space Grotesk'", color: modError ? "#FF7B7B" : "#545C6B" }}>
              {modError ||
                (modMode === "hold_below"
                  ? `₹${formatINR(holdBelow || 0)} and up shows immediately`
                  : "")}
            </span>
            <button
              onClick={saveModeration}
              disabled={modState === "saving" || !isAdmin || !profile}
              style={{
                cursor: isAdmin ? "pointer" : "not-allowed",
                border: "none",
                borderRadius: 12,
                padding: "12px 22px",
                font: "700 13px/1 'Space Grotesk'",
                background: modState === "saved" ? "#00C853" : "#7C5CFF",
                color: "#fff",
                boxShadow: "0 0 24px rgba(124,92,255,.35)",
                transition: "all .2s ease",
                opacity: modState === "saving" || !isAdmin ? 0.6 : 1,
              }}
            >
              {modState === "saving" ? "Saving…" : modState === "saved" ? "Saved ✓" : modState === "error" ? "Retry save" : "Save moderation"}
            </button>
          </div>
        </section>

        {/* Data retention */}
        <section style={card}>
          <div>
            <div style={sectionTitle}>Data retention</div>
            <div style={sectionSub}>
              How much paid Super Chat history to keep. Failed and abandoned (unpaid) payments
              don&apos;t count toward it and are removed within 24 hours regardless. Cleanup runs
              automatically as new tips arrive.
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(
              [
                ["unlimited", "Keep everything", "Never delete paid Super Chats"],
                ["count", "Keep last N Super Chats", "Delete the oldest once the count is exceeded"],
                ["days", "Keep last N days", "Delete anything older than the window"],
              ] as [RetentionMode, string, string][]
            ).map(([mode, title, desc]) => {
              const sel = retentionMode === mode;
              return (
                <button
                  key={mode}
                  onClick={() => isAdmin && setRetentionMode(mode)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    textAlign: "left",
                    cursor: isAdmin ? "pointer" : "not-allowed",
                    background: sel ? "rgba(124,92,255,.08)" : "#1C2029",
                    border: `1px solid ${sel ? "rgba(124,92,255,.5)" : "#262B36"}`,
                    borderRadius: 12,
                    padding: "11px 13px",
                    opacity: isAdmin ? 1 : 0.6,
                    transition: "all .15s ease",
                  }}
                >
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      border: `2px solid ${sel ? "#7C5CFF" : "#3A414D"}`,
                      background: sel ? "#7C5CFF" : "transparent",
                      flex: "none",
                      boxShadow: sel ? "inset 0 0 0 2px #1C2029" : "none",
                    }}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", font: "600 13px/1.3 'Space Grotesk'", color: "#F2F4F8" }}>{title}</span>
                    <span style={{ display: "block", font: "400 11.5px/1.4 'Space Grotesk'", color: "#6B7385" }}>{desc}</span>
                  </span>
                  {mode === "count" && (
                    <input
                      type="number"
                      value={retentionCount}
                      min={10}
                      max={1000000}
                      disabled={!isAdmin}
                      onClick={(e) => e.stopPropagation()}
                      onInput={(e) => setRetentionCount(Number((e.target as HTMLInputElement).value))}
                      style={{ ...inputStyle, width: 110, flex: "none", textAlign: "right", font: "600 13px/1 'JetBrains Mono'" }}
                    />
                  )}
                  {mode === "days" && (
                    <input
                      type="number"
                      value={retentionDays}
                      min={1}
                      max={3650}
                      disabled={!isAdmin}
                      onClick={(e) => e.stopPropagation()}
                      onInput={(e) => setRetentionDays(Number((e.target as HTMLInputElement).value))}
                      style={{ ...inputStyle, width: 90, flex: "none", textAlign: "right", font: "600 13px/1 'JetBrains Mono'" }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              onClick={saveRetention}
              disabled={retState === "saving" || !isAdmin}
              style={{
                cursor: isAdmin ? "pointer" : "not-allowed",
                border: "none",
                borderRadius: 12,
                padding: "12px 22px",
                font: "700 13px/1 'Space Grotesk'",
                background: retState === "saved" ? "#00C853" : "#7C5CFF",
                color: "#fff",
                boxShadow: "0 0 24px rgba(124,92,255,.35)",
                transition: "all .2s ease",
                opacity: retState === "saving" || !isAdmin ? 0.6 : 1,
              }}
            >
              {retState === "saving" ? "Saving…" : retState === "saved" ? "Saved ✓" : retState === "error" ? "Retry save" : "Save retention"}
            </button>
          </div>
        </section>

        {/* Razorpay / connections: the server's own keys, so only for the creator they belong to */}
        {accepting && (
        <section style={card}>
          <div>
            <div style={sectionTitle}>Connections</div>
            <div style={sectionSub}>Key Secret stays in .env — only status is shown here.</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "#1C2029", border: "1px solid #262B36", borderRadius: 12, padding: "11px 13px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ font: "600 13px/1.3 'Space Grotesk'", color: "#F2F4F8" }}>Razorpay</div>
                <div style={{ font: "400 11px/1.4 'JetBrains Mono'", color: "#6B7385", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {health?.razorpayKeyId ?? "—"}
                </div>
              </div>
              {health?.razorpay !== undefined && (
                <Pill
                  ok={health.razorpay}
                  yes={health.razorpayMode ? `CONNECTED · ${health.razorpayMode.toUpperCase()}` : "CONNECTED"}
                  no="NOT CONFIGURED"
                />
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "#1C2029", border: "1px solid #262B36", borderRadius: 12, padding: "11px 13px" }}>
              <div>
                <div style={{ font: "600 13px/1.3 'Space Grotesk'", color: "#F2F4F8" }}>Webhook</div>
                <div style={{ font: "400 11px/1.4 'JetBrains Mono'", color: "#6B7385" }}>payment.captured → /api/webhook</div>
              </div>
              {health?.webhookSecret !== undefined && (
                <Pill ok={health.webhookSecret} yes="SECRET SET" no="NOT CREATED YET" />
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "#1C2029", border: "1px solid #262B36", borderRadius: 12, padding: "11px 13px" }}>
              <div>
                <div style={{ font: "600 13px/1.3 'Space Grotesk'", color: "#F2F4F8" }}>Supabase</div>
                <div style={{ font: "400 11px/1.4 'JetBrains Mono'", color: "#6B7385" }}>Postgres via session pooler · Auth enabled</div>
              </div>
              {health && <Pill ok={health.db} yes="CONNECTED" no="UNREACHABLE" />}
            </div>
          </div>
        </section>
        )}
      </div>
    </div>
  );
}
