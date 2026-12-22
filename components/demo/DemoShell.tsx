"use client";

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DashboardContext } from "@/components/dashboard/api";
import { demoApi, resetDemo } from "./store";

const BAR = 48;

const side = (on: boolean): CSSProperties => ({
  font: "600 12.5px/1 'Space Grotesk'",
  padding: "9px 12px",
  borderRadius: 8,
  textDecoration: "none",
  whiteSpace: "nowrap",
  background: on ? "#7C5CFF" : "transparent",
  color: on ? "#fff" : "#C6CCD8",
});

// The bar on every demo page: says it's a demo, and switches between the two
// halves of the product (what a viewer sees, what the creator sees).
export default function DemoShell({ children }: { children: ReactNode }) {
  const viewer = usePathname() === "/demo/tip";
  return (
    <DashboardContext.Provider value={demoApi}>
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          height: BAR,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "0 14px",
          background: "#1A1533",
          borderBottom: "1px solid #3A2F6B",
        }}
      >
        <span style={{ font: "500 12.5px/1.3 'Space Grotesk'", color: "#C6CCD8", whiteSpace: "nowrap" }}>
          <strong style={{ color: "#F2F4F8" }}>Demo</strong>
          <span className="demo-note"> with made-up data. No real money, nothing is saved online.</span>
        </span>
        <nav aria-label="Demo" style={{ display: "flex", gap: 2 }}>
          <Link href="/demo/tip" aria-current={viewer ? "page" : undefined} style={side(viewer)}>Viewer page</Link>
          <Link href="/demo" aria-current={viewer ? undefined : "page"} style={side(!viewer)}>Dashboard</Link>
        </nav>
        <button
          onClick={() => {
            resetDemo();
            window.location.reload();
          }}
          style={{ ...side(false), border: "none", cursor: "pointer" }}
        >
          Start over
        </button>
      </div>
      <div style={{ "--demo-bar": `${BAR}px` } as CSSProperties}>{children}</div>
    </DashboardContext.Provider>
  );
}
