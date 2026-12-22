import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DemoShell from "@/components/demo/DemoShell";
import { platformMode } from "@/lib/mode";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Demo · OpenSuperChat",
  description: "Try OpenSuperChat as a viewer and as a creator, with made-up data and no account.",
};

// Public on purpose: it never touches the database or an API route. Only the
// platform has one; a creator's own site shows that creator, not a sample.
export default function DemoLayout({ children }: { children: React.ReactNode }) {
  if (!platformMode()) notFound();
  return <DemoShell>{children}</DemoShell>;
}
