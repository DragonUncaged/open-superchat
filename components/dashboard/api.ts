"use client";

import { createContext, useContext } from "react";

// Where the dashboard screens get their data and point their links. The default
// is the real thing; /demo provides one that answers from the visitor's browser
// (components/demo), so both run the same screens.
export type DashboardApi = {
  demo: boolean;
  base: string; // path the tabs live under
  tipHref: string;
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
};

export const DashboardContext = createContext<DashboardApi>({
  demo: false,
  base: "/dashboard",
  tipHref: "/tip",
  fetch: (path, init) => fetch(path, init),
});
export const useDashboard = () => useContext(DashboardContext);
