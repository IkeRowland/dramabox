"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { copyFavorite } from "../../app/(studio)/(chrome)/projects/favorite-actions";
import { api } from "../../lib/api";
import type { FavoriteChoice } from "../../lib/assets/favorites";
import type { AspectRatio } from "../../lib/domain/project";
import {
  buildCreateProjectBody,
  canCreateProject,
  launcherCopy,
  type StylePreset,
} from "../../lib/projects/launcher";
import { maxProjectSourceCharacters, noTextMessage, tooLongMessage } from "../../lib/projects/source-text";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { PlusIcon } from "./icons";

const controlClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

function messageFor(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "error" in error &&
    typeof error.error === "object" &&
    error.error !== null &&
    "message" in error.error &&
    typeof error.error.message === "string" &&
    error.error.message.trim() !== ""
  ) {
    return error.error.message;
  }
  return "That project could not be created.";
}

export function NewProjectDialog({
  open,
  styles,
  favorites,
  onClose,
}: {
  open: boolean;
  styles: StylePreset[];
  favorites: FavoriteChoice[];
  onClose: () => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const subtitleId = useId();
  const styleHelpId = useId();
  const aspectHelpId = useId();
  const favoriteHelpId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef(false);
  const confirmingRef = useRef(false);
  const [name, setName] = useState("");
  const [styleId, setStyleId] = useState(styles[0]?.id ?? "");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [source, setSource] = useState("");
  const [savedPaste, setSavedPaste] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [favoriteId, setFavoriteId] = useState("");
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCreatedId(null);
      setConfirming(false);
    }
  }

  const selected = styles.find((style) => style.id === styleId) ?? styles[0] ?? null;
  const canSubmit = canCreateProject(name, selected, source) && !pending && !extracting;
  const tooLong = source.length > maxProjectSourceCharacters;

  useEffect(() => {
    if (!open) confirmingRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement;
    const frame = window.requestAnimationFrame(() => {
      nameRef.current?.focus();
    });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), textarea:not(:disabled), select:not(:disabled), a[href]',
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
  }, [open, onClose]);

  if (!open) return null;

  function onSourceChange(value: string) {
    setSource(value);
    if (fileName === null) setSavedPaste(value);
    confirmingRef.current = false;
    setConfirming(false);
  }

  function clearFile() {
    setSource(savedPaste);
    setFileName(null);
    confirmingRef.current = false;
    setConfirming(false);
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setExtracting(true);
    setMessage(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/projects/source", { method: "POST", body });
      const json = (await response.json()) as { text?: unknown; error?: { message?: unknown } };
      if (!response.ok || typeof json.text !== "string") {
        const reason = json.error?.message;
        setMessage(typeof reason === "string" && reason.trim() !== "" ? reason : noTextMessage);
        return;
      }
      if (fileName === null) setSavedPaste(source);
      setSource(json.text);
      setFileName(file.name);
      confirmingRef.current = false;
      setConfirming(false);
    } catch {
      setMessage(noTextMessage);
    } finally {
      setExtracting(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRef.current || !selected || !canCreateProject(name, selected, source)) return;
    if (!confirmingRef.current) {
      confirmingRef.current = true;
      setConfirming(true);
      return;
    }
    pendingRef.current = true;
    setMessage(null);
    setPending(true);
    try {
      const created = await api<{ id: string }>("/api/projects", {
        method: "POST",
        body: JSON.stringify(
          buildCreateProjectBody({
            name,
            style: selected,
            aspectRatio,
            sourceText: source,
          }),
        ),
      });
      if (favoriteId !== "") {
        const copied = await copyFavorite({ projectId: created.id, favoriteId });
        if (copied.error) {
          pendingRef.current = false;
          setCreatedId(created.id);
          setMessage(`The project was created. ${copied.error}`);
          setPending(false);
          return;
        }
      }
      router.push(`/projects/${created.id}`);
    } catch (error) {
      pendingRef.current = false;
      setMessage(messageFor(error));
      setPending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
      onMouseDown={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-small bg-accent/15 text-accent">
            <PlusIcon />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
              {launcherCopy.dialogTitle}
            </h2>
            <p id={subtitleId} className="text-[13px] text-text-muted">
              {launcherCopy.dialogSubtitle}
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <label htmlFor="project-name" className="flex flex-col gap-2 text-sm font-medium text-text">
            <span>
              {launcherCopy.projectName}{" "}
              <span className="text-danger" aria-hidden="true">
                *
              </span>
            </span>
            <input
              ref={nameRef}
              id="project-name"
              name="name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={launcherCopy.projectNamePlaceholder}
              autoComplete="off"
              aria-required="true"
              className={controlClass}
            />
          </label>

          <label htmlFor="visual-style" className="flex flex-col gap-2 text-sm font-medium text-text">
            {launcherCopy.visualStyle}
            <select
              id="visual-style"
              name="visualStyle"
              value={selected?.id ?? ""}
              onChange={(event) => setStyleId(event.target.value)}
              aria-describedby={styleHelpId}
              disabled={styles.length === 0}
              className={controlClass}
            >
              {styles.length === 0 ? <option value="">No visual styles</option> : null}
              {styles.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.name}
                </option>
              ))}
            </select>
            <span id={styleHelpId} className="flex flex-col gap-2 text-xs font-normal break-words text-text-muted">
              {selected ? (
                <>
                  {selected.lookLine.trim() !== "" ? <span>{selected.lookLine}</span> : null}
                  <span>
                    {selected.description.trim() === ""
                      ? "Description not ready."
                      : selected.description}
                  </span>
                  {selected.pictures.length === 0 ? (
                    <span>Pictures not ready.</span>
                  ) : (
                    <span className="flex gap-2">
                      {selected.pictures.map((picture) => (
                        <img
                          key={picture.role}
                          src={picture.src}
                          alt={picture.role === "style" ? "Style" : picture.role === "light" ? "Light" : "Camera"}
                          className="h-16 w-16 rounded-small bg-canvas object-cover"
                        />
                      ))}
                    </span>
                  )}
                  <span>
                    Prompt {selected.promptFragment}
                  </span>
                </>
              ) : (
                launcherCopy.noStyles
              )}
            </span>
          </label>

          <label htmlFor="aspect-ratio" className="flex flex-col gap-2 text-sm font-medium text-text">
            {launcherCopy.aspectRatio}
            <select
              id="aspect-ratio"
              name="aspectRatio"
              value={aspectRatio}
              onChange={(event) => setAspectRatio(event.target.value as AspectRatio)}
              aria-describedby={aspectHelpId}
              className={controlClass}
            >
              <option value="16:9">{launcherCopy.aspectLandscape}</option>
              <option value="9:16">{launcherCopy.aspectPortrait}</option>
            </select>
            <span id={aspectHelpId} className="text-xs font-normal text-text-muted">
              {launcherCopy.aspectHelp}
            </span>
          </label>

          <label htmlFor="project-source" className="flex flex-col gap-2 text-sm font-medium text-text">
            {launcherCopy.sourceLabel}
            <textarea
              id="project-source"
              name="source"
              value={source}
              onChange={(event) => onSourceChange(event.target.value)}
              rows={8}
              disabled={pending}
              className="w-full rounded-control border border-border bg-raised px-3 py-2 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <SecondaryButton
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={pending || extracting}
            >
              {extracting ? "Reading…" : launcherCopy.uploadNovel}
            </SecondaryButton>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.docx,.pdf"
              aria-label={launcherCopy.uploadNovel}
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => void onFile(event)}
            />
            {fileName ? (
              <span className="flex items-center gap-2 text-xs font-normal text-text-muted">
                <span>{fileName}</span>
                <button type="button" className="text-text underline" onClick={clearFile} disabled={pending}>
                  {launcherCopy.clearFile}
                </button>
              </span>
            ) : null}
          </div>

          <label htmlFor="project-favorite" className="flex flex-col gap-2 text-sm font-medium text-text">
            Favorite
            <select
              id="project-favorite"
              name="favorite"
              value={favoriteId}
              onChange={(event) => setFavoriteId(event.target.value)}
              aria-describedby={favoriteHelpId}
              disabled={pending || createdId !== null}
              className={controlClass}
            >
              <option value="">None</option>
              {favorites.map((favorite) => (
                <option key={favorite.id} value={favorite.id}>
                  {favorite.label}
                </option>
              ))}
            </select>
            <span id={favoriteHelpId} className="text-xs font-normal text-text-muted">
              Optional. A copy is added to this project. The original stays where it is.
            </span>
          </label>

          {tooLong ? (
            <p role="alert" className="text-sm text-danger">
              {tooLongMessage}
            </p>
          ) : null}
          {message ? (
            <p role="alert" className="text-sm text-danger">
              {message}
            </p>
          ) : null}
          {confirming ? <p className="text-sm text-text">{launcherCopy.sourceConfirm}</p> : null}

          <div className="flex justify-end gap-3 pt-1">
            <SecondaryButton type="button" onClick={onClose} disabled={pending}>
              {launcherCopy.cancel}
            </SecondaryButton>
            {createdId ? (
              <PrimaryButton type="button" onClick={() => router.push(`/projects/${createdId}`)}>
                Open project
              </PrimaryButton>
            ) : (
              <PrimaryButton type="submit" disabled={!canSubmit}>
                <PlusIcon />
                {pending ? "Creating project…" : launcherCopy.create}
              </PrimaryButton>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
