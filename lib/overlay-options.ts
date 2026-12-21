// Overlay URL options: one parser for the page, one builder for the dashboard.
// Pure and import-free (unit-tested).
//
//   mode=alert (default)   one big card at a time, with sound
//        position=top|center|bottom   sound=0   min=<₹> smaller ones don't alert
//   mode=ticker            slim strip of pinned chats; position=bottom|top
//   mode=wall              column of pinned chats;     position=right|left
//        solo=1            there is no alert overlay, so take chats off the queue
//   debug=1                show connection problems on screen

export type OverlayMode = "alert" | "ticker" | "wall";
export const OVERLAY_MODES: OverlayMode[] = ["alert", "ticker", "wall"];
// First entry is the default.
export const POSITIONS = {
  alert: ["top", "center", "bottom"],
  ticker: ["bottom", "top"],
  wall: ["right", "left"],
} as const;
export type OverlayPosition = "top" | "center" | "bottom" | "left" | "right";
export type OverlayOptions = {
  mode: OverlayMode;
  position: OverlayPosition;
  sound: boolean;
  min: number; // ₹
  solo: boolean;
  debug: boolean;
};

export function parseOverlayOptions(get: (key: string) => string | null | undefined): OverlayOptions {
  const mode = OVERLAY_MODES.find((m) => m === get("mode")) ?? "alert";
  const allowed: readonly OverlayPosition[] = POSITIONS[mode];
  const min = Number(get("min"));
  return {
    mode,
    position: allowed.find((p) => p === get("position")) ?? allowed[0],
    sound: get("sound") !== "0",
    min: mode === "alert" && Number.isFinite(min) && min > 0 ? Math.floor(min) : 0,
    solo: mode !== "alert" && get("solo") === "1",
    debug: get("debug") === "1",
  };
}

// Only non-default options, so the usual URL stays short.
export function overlayQuery(o: OverlayOptions): string {
  let q = "";
  if (o.mode !== "alert") q += `&mode=${o.mode}`;
  if (o.position !== POSITIONS[o.mode][0]) q += `&position=${o.position}`;
  if (o.mode === "alert" && !o.sound) q += "&sound=0";
  if (o.mode === "alert" && o.min > 0) q += `&min=${o.min}`;
  if (o.mode !== "alert" && o.solo) q += "&solo=1";
  if (o.debug) q += "&debug=1";
  return q;
}
