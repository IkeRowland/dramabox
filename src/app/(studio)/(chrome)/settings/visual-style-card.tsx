"use client";

import { useState } from "react";
import type { StyleRole } from "../../../../lib/projects/launcher";
import { AddStyleReferenceForm } from "./add-style-reference-form";
import { DeleteVisualStyleForm } from "./delete-visual-style-form";
import { DevelopVisualStyleForm } from "./develop-visual-style-form";
import { EditVisualStyleForm } from "./edit-visual-style-form";
import { MoveVisualStyleForm } from "./move-visual-style-form";

type StyleReference = {
  id: string;
  kind: string;
  role: string;
  rightsConfirmed: boolean;
};

type StylePicture = {
  role: StyleRole;
  src: string;
};

const roleLabel: Record<string, string> = {
  style: "Style",
  light: "Light",
  camera: "Camera",
};

const kindLabel: Record<string, string> = {
  image: "Image",
  clip: "Clip",
  url: "Link",
};

function pictureAlt(role: StyleRole): string {
  if (role === "style") return "Style";
  if (role === "light") return "Light";
  return "Camera";
}

export function VisualStyleCard({
  styleId,
  name,
  brief,
  lookLine,
  description,
  promptFragment,
  references,
  pictures,
  busy,
  isOwner,
}: {
  styleId: string;
  name: string;
  brief: string;
  lookLine: string;
  description: string;
  promptFragment: string;
  references: StyleReference[];
  pictures: StylePicture[];
  busy: boolean;
  isOwner: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [addingReference, setAddingReference] = useState(false);
  const developed =
    lookLine.trim() !== "" ||
    description.trim() !== "" ||
    promptFragment.trim() !== "" ||
    pictures.length > 0;

  return (
    <li className="flex flex-col gap-3 border-b border-border pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-medium text-text">{name}</p>
          <p className="text-sm text-text">
            {lookLine.trim() === "" ? "Look not written yet." : lookLine}
          </p>
          {brief.trim() === "" ? null : (
            <p className="text-sm text-text-muted">Brief: {brief}</p>
          )}
        </div>
        {isOwner ? (
          <div className="flex flex-wrap gap-2">
            <MoveVisualStyleForm styleId={styleId} direction="up" />
            <MoveVisualStyleForm styleId={styleId} direction="down" />
          </div>
        ) : null}
      </div>

      {developed ? (
        <p className="text-sm text-text-muted">
          {description.trim() === "" ? "Description not ready." : description}
        </p>
      ) : (
        <p className="text-sm text-text-muted">
          Not developed yet. Develop writes the look, the description, three pictures, and the prompt.
        </p>
      )}

      {pictures.length === 0 ? null : (
        <div className="flex gap-2">
          {pictures.map((picture) => (
            <img
              key={picture.role}
              src={picture.src}
              alt={pictureAlt(picture.role)}
              className="h-24 w-24 rounded-small bg-canvas object-cover"
            />
          ))}
        </div>
      )}

      {references.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {references.map((reference) => (
            <li key={reference.id} className="text-sm text-text">
              {roleLabel[reference.role] ?? reference.role} · {kindLabel[reference.kind] ?? reference.kind} ·{" "}
              {reference.rightsConfirmed ? "I may use this." : "Not confirmed, so Develop skips it."}
            </li>
          ))}
        </ul>
      )}

      {isOwner ? (
        <div className="flex flex-col gap-3">
          <DevelopVisualStyleForm styleId={styleId} busy={busy} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEditing((open) => !open)}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium"
              aria-expanded={editing}
            >
              {editing ? "Close edit" : "Edit"}
            </button>
            <button
              type="button"
              onClick={() => setAddingReference((open) => !open)}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium"
              aria-expanded={addingReference}
            >
              {addingReference ? "Close references" : "Add references"}
            </button>
            <DeleteVisualStyleForm styleId={styleId} />
          </div>
          {editing ? (
            <EditVisualStyleForm
              styleId={styleId}
              name={name}
              lookLine={lookLine}
              description={description}
              promptFragment={promptFragment}
            />
          ) : null}
          {addingReference ? (
            <AddStyleReferenceForm
              styleId={styleId}
              imageCount={references.filter((reference) => reference.kind === "image").length}
              clipCount={references.filter((reference) => reference.kind === "clip").length}
            />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
