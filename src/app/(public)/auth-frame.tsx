import type { ReactNode } from "react";
import { DramaBoxMark } from "../../components/studio/DramaBoxMark";

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-[400px] flex-col gap-6 rounded-dialog border border-border bg-raised p-6 shadow-card">
        <DramaBoxMark />
        {children}
      </div>
    </main>
  );
}
