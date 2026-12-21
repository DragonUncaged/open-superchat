import { notFound, redirect } from "next/navigation";
import { handleProblem, normalizeHandle } from "@/lib/handle";
import { platformMode } from "@/lib/mode";

export const dynamic = "force-dynamic";

// /priya → /priya/tip, which does the lookup (and the 404).
export default async function CreatorHome({ params }: { params: Promise<{ handle: string }> }) {
  if (!platformMode()) notFound();
  let handle = "";
  try {
    handle = normalizeHandle(decodeURIComponent((await params).handle));
  } catch {}
  if (handleProblem(handle)) notFound();
  redirect(`/${handle}/tip`);
}
