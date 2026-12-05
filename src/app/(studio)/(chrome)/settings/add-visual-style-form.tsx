"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { reviewReferenceSelection } from "../../../../lib/styles/reference-limits";
import { addVisualStyle } from "./actions";
import { StyleReferenceFields } from "./style-reference-fields";
import { uploadStyleReferences } from "./upload-style-references";

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function AddVisualStyleForm() {
  const router = useRouter();
  const [showReference, setShowReference] = useState(false);
  const [pending, setPending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = data
      .getAll("referenceFile")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);
    const sourceUrl = String(data.get("sourceUrl") ?? "");
    if (showReference) {
      const message = reviewReferenceSelection({
        required: false,
        imageCount: 0,
        clipCount: 0,
        sourceUrl,
        files,
      });
      if (message) {
        setLocalError(message);
        return;
      }
    }

    setPending(true);
    const createData = new FormData();
    createData.set("name", String(data.get("name") ?? ""));
    createData.set("brief", String(data.get("brief") ?? ""));
    const created = await addVisualStyle(null, createData);
    if (!created || !("styleId" in created)) {
      setPending(false);
      setLocalError(created?.message ?? "That action could not be completed.");
      return;
    }

    if (showReference && (files.length > 0 || sourceUrl.trim() !== "")) {
      const uploaded = await uploadStyleReferences({
        styleId: created.styleId,
        imageCount: 0,
        clipCount: 0,
        role: String(data.get("referenceRole") ?? ""),
        takeNote: String(data.get("takeNote") ?? ""),
        leaveNote: String(data.get("leaveNote") ?? ""),
        rightsConfirmed: data.get("rightsConfirmed") === "yes",
        sourceUrl,
        files,
      });
      if (uploaded) {
        setPending(false);
        setLocalError(uploaded);
        router.refresh();
        return;
      }
    }

    setPending(false);
    setLocalError(null);
    form.reset();
    setShowReference(false);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-4">
      <fieldset className="flex flex-col gap-4" disabled={pending}>
        <label htmlFor="visual-style-name" className="flex flex-col gap-1 text-sm font-medium">
          Name
          <input id="visual-style-name" name="name" type="text" className={fieldClass} />
        </label>
        <label htmlFor="visual-style-brief" className="flex flex-col gap-1 text-sm font-medium">
          Brief
          <span className="font-normal text-text-muted">What this look should be. Develop reads this.</span>
          <textarea id="visual-style-brief" name="brief" rows={3} className={fieldClass} />
        </label>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setShowReference((open) => !open)}
            className="w-fit rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium"
            aria-expanded={showReference}
          >
            {showReference ? "Remove references" : "Add references"}
          </button>
          {showReference ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="text-sm font-medium">References</legend>
              <StyleReferenceFields idPrefix="visual-style" imageCount={0} clipCount={0} />
            </fieldset>
          ) : null}
        </div>
      </fieldset>
      {localError ? (
        <p role="alert" className="text-sm">
          {localError}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60"
      >
        {pending ? "Adding visual style…" : "Add visual style"}
      </button>
    </form>
  );
}
