"use client";

import { useCallback, useMemo, type ReactNode } from "react";
import { DashboardContext, DEFAULT_DASHBOARD, type DashboardApi } from "./api";

type Props = Pick<DashboardApi, "tipHref" | "creators" | "canStart" | "accepting"> & {
  creatorId: string;
  children: ReactNode;
};

// Every request names the dashboard this tab is showing, so switching creator in
// another tab can't redirect a save made here.
export default function DashboardProvider({ creatorId, tipHref, creators, canStart, accepting, children }: Props) {
  const fetchFor = useCallback<DashboardApi["fetch"]>(
    (path, init) => fetch(path, { ...init, headers: { ...init?.headers, "X-Creator-Id": creatorId } }),
    [creatorId]
  );
  const value = useMemo(
    () => ({ ...DEFAULT_DASHBOARD, creatorId, tipHref, creators, canStart, accepting, fetch: fetchFor }),
    [creatorId, tipHref, creators, canStart, accepting, fetchFor]
  );
  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}
