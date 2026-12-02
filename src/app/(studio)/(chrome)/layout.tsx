import { Suspense, type ReactNode } from "react";
import { GlobalHeader } from "../../../components/studio/GlobalHeader";
import { hasPlatformAdminGrant } from "../../../lib/auth/require-platform-admin";
import { readMemberTheme } from "../../../lib/settings/member-theme";
import { SignOutForm } from "../sign-out-form";
import { setMemberTheme } from "./settings/actions";

async function HeaderSlot() {
  const [theme, showAdmin] = await Promise.all([readMemberTheme(), hasPlatformAdminGrant()]);
  return (
    <GlobalHeader theme={theme} setTheme={setMemberTheme} showAdmin={showAdmin}>
      <SignOutForm />
    </GlobalHeader>
  );
}

export default function ChromeLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<div className="h-14 shrink-0 border-b border-border" />}>
        <HeaderSlot />
      </Suspense>
      {children}
    </>
  );
}
