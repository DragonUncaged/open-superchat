import Link from "next/link";

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        padding: 24,
        textAlign: "center",
        background: "#0B0D12",
      }}
    >
      <div style={{ font: "700 12px/1 'JetBrains Mono'", letterSpacing: ".14em", color: "#7C5CFF" }}>
        OPENSUPERCHAT
      </div>
      <h1 style={{ font: "700 24px/1.3 'Space Grotesk'", color: "#F2F4F8", margin: 0 }}>
        There&apos;s nothing at this address
      </h1>
      <p style={{ font: "400 14px/1.6 'Space Grotesk'", color: "#9AA3B2", margin: 0, maxWidth: 360 }}>
        Check the link for typos. If a creator shared it, they may have changed their username.
      </p>
      <Link href="/" style={{ font: "600 14px/1 'Space Grotesk'", color: "#A48FFF", marginTop: 8 }}>
        Go to the home page
      </Link>
    </main>
  );
}
