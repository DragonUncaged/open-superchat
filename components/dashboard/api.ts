"use client";

import { createContext, useContext } from "react";
import { CREATOR_COOKIE } from "@/lib/cookies";

// Which dashboard this is, where its screens get their data, and where their
// links point. The default is a bare one (the /overlay page uses only `fetch`);
// app/dashboard/layout.tsx provides the signed-in member's, and /demo one that
// answers from the visitor's browser. All of them run the same screens.
export type DashboardApi = {
  demo: boolean;
  base: string; // path the tabs live under
  tipHref: string;
  creatorId: string | null;
  creators: { id: string; name: string }[]; // every dashboard this account can open
  canStart: boolean; // may make a page of their own
  accepting: boolean; // false: this creator can't be paid yet
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
};

export const DEFAULT_DASHBOARD: DashboardApi = {
  demo: false,
  base: "/dashboard",
  tipHref: "/tip",
  creatorId: null,
  creators: [],
  canStart: false,
  accepting: true,
  fetch: (path, init) => fetch(path, init),
};
export const DashboardContext = createContext<DashboardApi>(DEFAULT_DASHBOARD);
export const useDashboard = () => useContext(DashboardContext);

// Which dashboard to open next time. Only a preference: the server checks it
// against the account's memberships.
export function rememberCreator(id: string) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CREATOR_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
