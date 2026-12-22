"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import OverlayStage from "./OverlayStage";
import { useDashboard } from "@/components/dashboard/api";
import { CONNECTING, startPolling, type Conn } from "./poll";
import { inkOn, rgba, type BoardItem } from "@/lib/alert";
import type { OverlayPosition } from "@/lib/overlay-options";
import { formatINR } from "@/lib/tiers";

// Ticker and wall (design.md §5): every chat still inside its tier's pin time.
// The server sends the full list each poll, so take-downs need no extra logic.

type Pinned = BoardItem & { until: number };

const SCROLL_PX_PER_S = 70;
// Line heights stay ≥ 1.5 wherever text is clipped: Devanagari marks sit above
// the Latin cap height and would be cut off.
const onTier = (color: string): CSSProperties => {
  const ink = inkOn(color);
  return { background: color, color: ink, textShadow: ink === "#fff" ? "0 1px 3px rgba(0,0,0,.55)" : "none" };
};

export default function BoardClient({
  token,
  mode,
  position,
  solo = false,
  showStatus = false,
}: {
  token: string;
  mode: "ticker" | "wall";
  position: OverlayPosition;
  solo?: boolean; // no alert overlay: release queued chats ourselves
  showStatus?: boolean;
}) {
  const { fetch } = useDashboard();
  const [items, setItems] = useState<Pinned[]>([]);
  const [conn, setConn] = useState<Conn>(CONNECTING);

  useEffect(() => {
    const stop = startPolling<{ items: BoardItem[] }>({
      fetch,
      token,
      body: () => ({ board: true, want: solo ? 1 : 0 }),
      onConn: setConn,
      onData: (d) => setItems(d.items.map((i) => ({ ...i, until: performance.now() + i.remainingMs }))),
    });
    // Pins also run out while the server is unreachable.
    const t = window.setInterval(() => {
      setItems((old) => (old.some((i) => i.until <= performance.now()) ? old.filter((i) => i.until > performance.now()) : old));
    }, 1000);
    return () => {
      stop();
      window.clearInterval(t);
    };
  }, [token, solo, fetch]);

  return (
    <OverlayStage conn={conn} showStatus={showStatus}>
      {mode === "ticker" ? <Ticker items={items} top={position === "top"} /> : <Wall items={items} left={position === "left"} />}
    </OverlayStage>
  );
}

const nameOf = (i: BoardItem) => i.sender || "Anonymous";
const amountOf = (i: BoardItem) => `₹${formatINR(i.amount / 100)}`;

function Chip({ item }: { item: BoardItem }) {
  return (
    <div
      data-board-key={item.key}
      style={{
        flex: "none",
        display: "flex",
        alignItems: "center",
        gap: 14,
        height: 60,
        padding: "0 24px 0 8px",
        marginRight: 16,
        borderRadius: 999,
        background: "rgba(16,18,25,.92)",
        border: `2px solid ${item.tierColor}`,
        color: "#fff",
        whiteSpace: "nowrap",
        animation: "feedIn .25s ease-out",
      }}
    >
      <span style={{ ...onTier(item.tierColor), borderRadius: 999, padding: "10px 16px", font: "700 22px/1 'JetBrains Mono'" }}>{amountOf(item)}</span>
      <span style={{ font: "700 24px/1.6 'Space Grotesk'", maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(item)}</span>
      {item.message && (
        <span style={{ font: "500 22px/1.6 'Space Grotesk'", color: "#DDE2EB", maxWidth: 620, overflow: "hidden", textOverflow: "ellipsis" }}>{item.message}</span>
      )}
    </div>
  );
}

// Stands still while everything fits, loops when it doesn't. The offset lives
// outside React and CSS, so a chat arriving or leaving doesn't restart it.
function Ticker({ items, top }: { items: Pinned[]; top: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const [loop, setLoop] = useState(false);

  useEffect(() => {
    const b = box.current;
    const g = group.current;
    if (!b || !g) return;
    const measure = () => setLoop(g.offsetWidth > b.offsetWidth);
    const ro = new ResizeObserver(measure);
    ro.observe(g);
    measure();
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    if (!loop) {
      el.style.transform = "";
      return;
    }
    let x = 0;
    let last = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const width = group.current?.offsetWidth || 1;
      x = (x + (Math.min(100, now - last) / 1000) * SCROLL_PX_PER_S) % width;
      last = now;
      el.style.transform = `translateX(${-x}px)`;
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [loop]);

  const group_: CSSProperties = { display: "flex", flex: "none" };
  return (
    <div ref={box} style={{ position: "absolute", left: 32, right: 32, [top ? "top" : "bottom"]: 28, height: 66, overflow: "hidden" }}>
      <div ref={track} style={{ display: "flex", width: "max-content", willChange: "transform" }}>
        <div ref={group} style={group_}>{items.map((i) => <Chip key={i.key} item={i} />)}</div>
        {loop && <div aria-hidden style={group_}>{items.map((i) => <Chip key={i.key} item={i} />)}</div>}
      </div>
    </div>
  );
}

function Wall({ items, left }: { items: Pinned[]; left: boolean }) {
  // Newest at the top; whatever doesn't fit fades out at the bottom.
  const fade = "linear-gradient(#000 88%, transparent)";
  return (
    <div
      style={{
        position: "absolute",
        top: 40,
        bottom: 40,
        [left ? "left" : "right"]: 40,
        width: 460,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        gap: 14,
        maskImage: fade,
        WebkitMaskImage: fade,
      }}
    >
      {items.map((i) => (
        <div key={i.key} data-board-key={i.key} style={{ flex: "none", borderRadius: 18, overflow: "hidden", border: `2px solid ${i.tierColor}`, background: "rgba(16,18,25,.92)", animation: "feedIn .25s ease-out" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "8px 18px", ...onTier(i.tierColor) }}>
            <span style={{ font: "700 23px/1.6 'Space Grotesk'", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(i)}</span>
            <span style={{ font: "700 23px/1 'JetBrains Mono'", flex: "none" }}>{amountOf(i)}</span>
          </div>
          {i.message && (
            <div style={{ padding: "12px 18px 14px", background: rgba(i.tierColor, 0.12), color: "#F2F4F8", font: "500 21px/1.4 'Space Grotesk'", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{i.message}</div>
          )}
        </div>
      ))}
    </div>
  );
}
