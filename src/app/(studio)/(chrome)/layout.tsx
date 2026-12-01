import { Suspense, type ReactNode } from "react";
import { GlobalHeader } from "../../../components/studio/GlobalHeader";
import { readMemberTheme } from "../../../lib/settings/member-theme";
import { SignOutForm } from "../sign-out-form";
import { setMemberTheme } from "./settings/actions";

async function HeaderSlot() {
  const theme = await readMemberTheme();
  return (
    <GlobalHeader theme={theme} setTheme={setMemberTheme}>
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
