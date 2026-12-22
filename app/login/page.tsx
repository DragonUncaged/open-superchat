import { Suspense } from "react";
import LoginClient from "@/components/auth/LoginClient";
import { platformMode } from "@/lib/mode";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginClient demo={platformMode()} />
    </Suspense>
  );
}
