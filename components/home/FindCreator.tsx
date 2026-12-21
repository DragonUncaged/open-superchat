"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { HANDLE_MAX, handleProblem, normalizeHandle } from "@/lib/handle";

// "Where do I tip?": username → that creator's page.
export default function FindCreator() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function go(e: FormEvent) {
    e.preventDefault();
    const handle = normalizeHandle(value);
    // Someone typing here isn't choosing a name, so skip the "reserved" wording.
    if (handleProblem(handle)) {
      setError("That doesn't look like a username. Try the one in the creator's link.");
      return;
    }
    router.push(`/${handle}/tip`);
  }

  return (
    <form onSubmit={go} style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 460 }}>
      <label htmlFor="creator" style={{ font: "600 13px/1.3 'Space Grotesk'", color: "#C6CCD8" }}>
        Send a Super Chat to a creator
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <div
          className="home-field"
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            background: "#1C2029",
            border: `1px solid ${error ? "rgba(255,82,82,.6)" : "#2F3542"}`,
            borderRadius: 12,
            paddingLeft: 14,
          }}
        >
          <span aria-hidden style={{ font: "500 15px/1 'JetBrains Mono'", color: "#6B7385" }}>@</span>
          <input
            id="creator"
            name="creator"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
            }}
            maxLength={HANDLE_MAX + 1}
            placeholder="username"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "creator-error" : undefined}
            style={{
              flex: 1,
              minWidth: 0,
              background: "transparent",
              border: "none",
              outline: "none",
              color: "#F2F4F8",
              padding: "14px 12px 14px 6px",
              font: "500 16px/1.2 'Space Grotesk'",
            }}
          />
        </div>
        <button
          type="submit"
          style={{
            cursor: "pointer",
            border: "none",
            borderRadius: 12,
            padding: "0 20px",
            font: "700 14px/1 'Space Grotesk'",
            background: "#7C5CFF",
            color: "#fff",
          }}
        >
          Go
        </button>
      </div>
      {error && (
        <div id="creator-error" role="alert" style={{ font: "500 13px/1.5 'Space Grotesk'", color: "#FF7B7B" }}>
          {error}
        </div>
      )}
    </form>
  );
}
