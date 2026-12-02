import { Suspense, type ReactNode } from "react";
import type { ThemeChoice } from "../../lib/domain/organization";
import { DramaBoxMark } from "./DramaBoxMark";
import { HeaderNav, NavLinks } from "./HeaderNav";
import { ThemeControl } from "./ThemeControl";

type ThemeActionState = { message: string } | null;

type SetTheme = (previous: ThemeActionState, formData: FormData) => Promise<ThemeActionState>;

export function GlobalHeader({
  theme,
  setTheme,
  showAdmin = false,
  children,
}: {
  theme: ThemeChoice | null;
  setTheme: SetTheme;
  showAdmin?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 flex h-14 w-full shrink-0 items-center justify-between gap-4 border-b border-border bg-[color-mix(in_srgb,var(--base)_75%,transparent)] px-4">
      <div className="flex min-w-0 items-center gap-3">
        <DramaBoxMark />
        <Suspense
          fallback={
            <NavLinks projectsActive={false} settingsActive={false} showAdmin={showAdmin} />
          }
        >
          <HeaderNav showAdmin={showAdmin} />
        </Suspense>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {children}
        <ThemeControl key={theme ?? "unset"} theme={theme} setTheme={setTheme} />
        <span aria-label="English" className="px-2 text-sm font-medium text-text">
          EN
        </span>
      </div>
    </header>
  );
}
