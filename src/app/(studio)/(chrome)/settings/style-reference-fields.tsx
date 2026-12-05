"use client";

import { useState } from "react";
import {
  maxReferenceClips,
  maxReferenceImages,
  referenceFileAccept,
  referenceUploadHint,
} from "../../../../lib/styles/reference-limits";
import { reviewReferenceSelection } from "../../../../lib/styles/reference-limits";

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function StyleReferenceFields({
  idPrefix,
  imageCount,
  clipCount,
}: {
  idPrefix: string;
  imageCount: number;
  clipCount: number;
}) {
  const [selectionNote, setSelectionNote] = useState<string | null>(null);

  return (
    <>
      <p className="text-sm font-normal text-text-muted">{referenceUploadHint()}</p>
      <p className="text-sm font-normal text-text-muted">
        This style has {imageCount} of {maxReferenceImages} images and {clipCount} of {maxReferenceClips} clips.
      </p>
      <label htmlFor={`${idPrefix}-role`} className="flex flex-col gap-1 text-sm font-medium">
        Use them for
        <select id={`${idPrefix}-role`} name="referenceRole" className={fieldClass} defaultValue="style">
          <option value="style">Style</option>
          <option value="light">Light</option>
          <option value="camera">Camera</option>
        </select>
      </label>
      <label htmlFor={`${idPrefix}-take`} className="flex flex-col gap-1 text-sm font-medium">
        Take
        <span className="font-normal text-text-muted">What to keep from them.</span>
        <input id={`${idPrefix}-take`} name="takeNote" type="text" className={fieldClass} />
      </label>
      <label htmlFor={`${idPrefix}-leave`} className="flex flex-col gap-1 text-sm font-medium">
        Leave
        <span className="font-normal text-text-muted">What to leave out.</span>
        <input id={`${idPrefix}-leave`} name="leaveNote" type="text" className={fieldClass} />
      </label>
      <label htmlFor={`${idPrefix}-url`} className="flex flex-col gap-1 text-sm font-medium">
        Link
        <input id={`${idPrefix}-url`} name="sourceUrl" type="url" className={fieldClass} />
      </label>
      <label htmlFor={`${idPrefix}-file`} className="flex flex-col gap-1 text-sm font-medium">
        Images or clips
        <input
          id={`${idPrefix}-file`}
          name="referenceFile"
          type="file"
          accept={referenceFileAccept}
          multiple
          className={fieldClass}
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            setSelectionNote(
              reviewReferenceSelection({
                required: false,
                imageCount,
                clipCount,
                sourceUrl: "",
                files,
              }),
            );
          }}
        />
      </label>
      {selectionNote ? (
        <p role="alert" className="text-sm">
          {selectionNote}
        </p>
      ) : null}
      <label className="flex items-center gap-2 text-sm font-medium">
        <input name="rightsConfirmed" type="checkbox" value="yes" />
        I may use these.
      </label>
    </>
  );
}
