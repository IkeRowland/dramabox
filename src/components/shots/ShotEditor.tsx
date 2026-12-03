"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { rawAutosaveDelayMs } from "../../lib/script/column";
import { emptyField, shotLengthHelp, shotLengthLabel, videoPromptLabel } from "../../lib/shots/production";
import { TextField } from "../ui/TextField";

type FieldName = "description" | "atmosphere" | "duration" | "video_prompt";

type EditorState = {
  description: string;
  atmosphere: string;
  videoPrompt: string;
  duration: string;
  message: string;
  setDescription: (value: string) => void;
  setAtmosphere: (value: string) => void;
  setVideoPrompt: (value: string) => void;
  setDuration: (value: string) => void;
};

const ShotEditContext = createContext<EditorState | null>(null);

function messageFrom(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") return body.message;
  }
  return "Check the text and try again.";
}

function useShotEdit(): EditorState {
  const value = useContext(ShotEditContext);
  if (!value) throw new Error("Shot editor is missing.");
  return value;
}

export function ShotEditor({
  shotId,
  description,
  atmosphere,
  videoPrompt,
  durationSeconds,
  children,
}: {
  shotId: string;
  description: string;
  atmosphere: string;
  videoPrompt: string;
  durationSeconds: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const initialDuration = String(durationSeconds);
  const [descriptionDraft, setDescriptionDraft] = useState(description);
  const [atmosphereDraft, setAtmosphereDraft] = useState(atmosphere);
  const [promptDraft, setPromptDraft] = useState(videoPrompt);
  const [durationDraft, setDurationDraft] = useState(initialDuration);
  const [saved, setSaved] = useState({
    description,
    atmosphere,
    videoPrompt,
    duration: initialDuration,
  });
  const [message, setMessage] = useState("");
  const [inFlight, setInFlight] = useState(false);
  const sending = useRef(false);
  const durationMessage =
    durationDraft !== saved.duration && !/^\d+$/.test(durationDraft)
      ? "Shot length is 8 to 15 seconds."
      : "";

  const save = useCallback(async () => {
    const snapshot = {
      description: descriptionDraft,
      atmosphere: atmosphereDraft,
      videoPrompt: promptDraft,
      duration: durationDraft,
    };
    const field = dirty(snapshot, saved);
    if (!field || sending.current) return;
    if (field === "duration" && !/^\d+$/.test(durationDraft)) return;
    const body =
      field === "description"
        ? { description: descriptionDraft }
        : field === "atmosphere"
          ? { atmosphere: atmosphereDraft }
          : field === "video_prompt"
            ? { videoPrompt: promptDraft }
            : { durationSeconds: Number(durationDraft) };
    sending.current = true;
    setInFlight(true);
    try {
      await api<{ shotId: string }>(`/api/shots/${shotId}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      setSaved(snapshot);
      setMessage("");
      router.refresh();
    } catch (error) {
      setMessage(messageFrom(error));
    } finally {
      sending.current = false;
      setInFlight(false);
    }
  }, [atmosphereDraft, descriptionDraft, durationDraft, promptDraft, router, saved, shotId]);

  useEffect(() => {
    if (inFlight || durationMessage !== "") return;
    if (
      descriptionDraft === saved.description &&
      atmosphereDraft === saved.atmosphere &&
      promptDraft === saved.videoPrompt &&
      durationDraft === saved.duration
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void save();
    }, rawAutosaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [
    atmosphereDraft,
    descriptionDraft,
    durationDraft,
    durationMessage,
    inFlight,
    promptDraft,
    save,
    saved,
  ]);

  return (
    <ShotEditContext.Provider
      value={{
        description: descriptionDraft,
        atmosphere: atmosphereDraft,
        videoPrompt: promptDraft,
        duration: durationDraft,
        message: durationMessage || message,
        setDescription: setDescriptionDraft,
        setAtmosphere: setAtmosphereDraft,
        setVideoPrompt: setPromptDraft,
        setDuration: setDurationDraft,
      }}
    >
      {children}
    </ShotEditContext.Provider>
  );
}

function dirty(
  current: { description: string; atmosphere: string; videoPrompt: string; duration: string },
  baseline: { description: string; atmosphere: string; videoPrompt: string; duration: string },
): FieldName | null {
  if (current.description !== baseline.description) return "description";
  if (current.atmosphere !== baseline.atmosphere) return "atmosphere";
  if (current.videoPrompt !== baseline.videoPrompt) return "video_prompt";
  if (current.duration !== baseline.duration) return "duration";
  return null;
}

function fieldLabel(label: string) {
  return <p className="text-xs text-text-muted">{label}</p>;
}

export function ShotDescriptionField() {
  const editor = useShotEdit();
  return (
    <label className="flex flex-col gap-2 text-sm text-text">
      {fieldLabel("Description")}
      <textarea
        value={editor.description}
        onChange={(event) => editor.setDescription(event.target.value)}
        rows={4}
        className="w-full rounded-card border border-border bg-soft p-3 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
    </label>
  );
}

export function ShotAtmosphereField() {
  const editor = useShotEdit();
  return (
    <label className="flex flex-col gap-2 text-sm text-text">
      {fieldLabel("Atmosphere")}
      <textarea
        value={editor.atmosphere}
        onChange={(event) => editor.setAtmosphere(event.target.value)}
        rows={3}
        className="w-full rounded-card border border-border bg-soft p-3 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
    </label>
  );
}

export function ShotVideoPromptField() {
  const editor = useShotEdit();
  return (
    <label className="flex flex-col gap-2 text-sm text-text">
      {fieldLabel(videoPromptLabel)}
      <textarea
        value={editor.videoPrompt}
        placeholder={emptyField}
        onChange={(event) => editor.setVideoPrompt(event.target.value)}
        rows={8}
        className="mt-2 min-h-40 w-full rounded-card border border-border bg-soft p-4 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
    </label>
  );
}

export function ShotDurationField() {
  const editor = useShotEdit();
  return (
    <div className="flex flex-col gap-1">
      <TextField
        id="shot-length"
        label={shotLengthLabel}
        value={editor.duration}
        onChange={(event) => editor.setDuration(event.target.value)}
        inputMode="numeric"
        aria-describedby="shot-length-help"
      />
      <p id="shot-length-help" className="text-xs text-text-muted">
        {shotLengthHelp}
      </p>
    </div>
  );
}

export function ShotEditorNotice() {
  const editor = useShotEdit();
  if (editor.message === "") return null;
  return <p className="text-sm text-danger">{editor.message}</p>;
}
