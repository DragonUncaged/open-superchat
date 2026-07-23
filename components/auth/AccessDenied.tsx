"use client";

import { useRouter } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/client";

// A real screen, not an error page (design.md §4.9): the account authenticated
// fine but isn't on the allowlist.
export default function AccessDenied({ email }: { email: string }) {
  const router = useRouter();

  async function signOut() {
    await createSupabaseBrowser().auth.signOut();
    router.push("/login");
    router.refresh();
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
          maxWidth: 420,
          background: "#14171F",
          border: "1px solid #262B36",
          borderRadius: 20,
          padding: 32,
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 14,
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "rgba(255,196,0,.1)",
            border: "2px solid rgba(255,196,0,.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            font: "700 24px/1 'Space Grotesk'",
            color: "#FFC400",
          }}
        >
          !
        </div>
        <div>
          <div style={{ font: "700 20px/1.3 'Space Grotesk'", marginBottom: 6 }}>
            This account isn&apos;t authorized
          </div>
          <div style={{ font: "400 13px/1.6 'Space Grotesk'", color: "#9AA3B2" }}>
            <span style={{ color: "#F2F4F8" }}>{email}</span> signed in fine, but it&apos;s not on the
            dashboard allowlist. Ask the owner to add you in Settings → Dashboard access.
          </div>
        </div>
        <button
          onClick={signOut}
          style={{
            cursor: "pointer",
            border: "1px solid #2A303C",
            borderRadius: 12,
            padding: "12px 22px",
            font: "600 13px/1 'Space Grotesk'",
            background: "transparent",
            color: "#9AA3B2",
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
