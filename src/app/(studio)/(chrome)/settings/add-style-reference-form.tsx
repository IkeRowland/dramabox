"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { reviewReferenceSelection } from "../../../../lib/styles/reference-limits";
import { StyleReferenceFields } from "./style-reference-fields";
import { uploadStyleReferences } from "./upload-style-references";

export function AddStyleReferenceForm({
  styleId,
  imageCount,
  clipCount,
}: {
  styleId: string;
  imageCount: number;
  clipCount: number;
}) {
  const router = useRouter();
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
    const message = reviewReferenceSelection({
      required: true,
      imageCount,
      clipCount,
      sourceUrl,
      files,
    });
    if (message) {
      setLocalError(message);
      return;
    }

    setPending(true);
    const uploaded = await uploadStyleReferences({
      styleId,
      imageCount,
      clipCount,
      role: String(data.get("referenceRole") ?? ""),
      takeNote: String(data.get("takeNote") ?? ""),
      leaveNote: String(data.get("leaveNote") ?? ""),
      rightsConfirmed: data.get("rightsConfirmed") === "yes",
      sourceUrl,
      files,
    });
    setPending(false);
    if (uploaded) {
      setLocalError(uploaded);
      router.refresh();
      return;
    }
    setLocalError(null);
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-3">
      <input type="hidden" name="styleId" value={styleId} />
      <fieldset className="flex flex-col gap-3" disabled={pending}>
        <legend className="text-sm font-medium">References</legend>
        <StyleReferenceFields idPrefix={`reference-${styleId}`} imageCount={imageCount} clipCount={clipCount} />
      </fieldset>
      {localError ? (
        <p role="alert" className="text-sm">
          {localError}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Adding references…" : "Add references"}
      </button>
    </form>
  );
}
