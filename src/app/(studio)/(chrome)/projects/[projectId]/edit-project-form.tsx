"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "../../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../../components/ui/SecondaryButton";
import { updateProject, type UpdateProjectResult } from "./update-project";

const controlClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

export type ProjectStyleChoice = {
  id: string;
  name: string;
};

export function EditProjectButton({
  projectId,
  name,
  visualStyleId,
  aspectLabel,
  styles,
}: {
  projectId: string;
  name: string;
  visualStyleId: string;
  aspectLabel: string;
  styles: ProjectStyleChoice[];
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [state, action, pending] = useActionState(
    async (previous: UpdateProjectResult | null, formData: FormData) => {
      const result = await updateProject(previous, formData);
      if (!("message" in result)) {
        setOpen(false);
        router.refresh();
      }
      return result;
    },
    null,
  );

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement;
    const frame = window.requestAnimationFrame(() => {
      nameRef.current?.focus();
      nameRef.current?.select();
    });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled)",
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [open]);

  const message = state && "message" in state ? state.message : null;
  const styleId = styles.some((style) => style.id === visualStyleId)
    ? visualStyleId
    : (styles[0]?.id ?? "");

  return (
    <>
      <SecondaryButton type="button" size="compact" onClick={() => setOpen(true)}>
        Edit
      </SecondaryButton>
      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
          onMouseDown={() => {
            if (!pending) setOpen(false);
          }}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
                Edit project
              </h2>
              <p className="text-[13px] text-text-muted">
                Change the name or the visual style. Aspect ratio stays {aspectLabel}.
              </p>
            </div>
            <form action={action} className="flex flex-col gap-4">
              <input type="hidden" name="projectId" value={projectId} />
              <label htmlFor={`project-name-${projectId}`} className="flex flex-col gap-2 text-sm font-medium text-text">
                Project name
                <input
                  ref={nameRef}
                  id={`project-name-${projectId}`}
                  name="name"
                  type="text"
                  defaultValue={name}
                  maxLength={120}
                  required
                  autoComplete="off"
                  className={controlClass}
                />
              </label>
              <label htmlFor={`project-style-${projectId}`} className="flex flex-col gap-2 text-sm font-medium text-text">
                Visual style
                <select
                  id={`project-style-${projectId}`}
                  name="visualStyleId"
                  defaultValue={styleId}
                  disabled={styles.length === 0 || pending}
                  className={controlClass}
                >
                  {styles.length === 0 ? <option value="">No visual styles</option> : null}
                  {styles.map((style) => (
                    <option key={style.id} value={style.id}>
                      {style.name}
                    </option>
                  ))}
                </select>
              </label>
              {message ? (
                <p role="alert" className="text-sm text-danger">
                  {message}
                </p>
              ) : null}
              <div className="flex justify-end gap-3">
                <SecondaryButton type="button" onClick={() => setOpen(false)} disabled={pending}>
                  Cancel
                </SecondaryButton>
                <PrimaryButton type="submit" disabled={pending || styles.length === 0}>
                  {pending ? "Saving…" : "Save"}
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
