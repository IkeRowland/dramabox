"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { rawAutosaveDelayMs } from "../../lib/script/column";
import {
  cameraSideLabel,
  emptyField,
  lookTargetLabel,
  shotLengthHelp,
  shotLengthLabel,
  soundNoteHelp,
  soundNoteLabel,
  videoPromptLabel,
  type ProductionPerformer,
} from "../../lib/shots/production";
import { TextField } from "../ui/TextField";

type TextFieldName = "description" | "atmosphere" | "video_prompt";
type CameraSideDraft = "" | "a" | "b";
type ScreenDirectionDraft = "" | "left" | "right" | "camera";

type DirectionPerformerDraft = {
  assetId: string;
  name: string;
  screenDirection: ScreenDirectionDraft;
  lookTarget: string;
};

type DirectionDraft = {
  cameraSide: CameraSideDraft;
  soundCue: string;
  performers: DirectionPerformerDraft[];
};

type EditorState = {
  description: string;
  atmosphere: string;
  videoPrompt: string;
  duration: string;
  message: string;
  direction: DirectionDraft;
  setDescription: (value: string) => void;
  setAtmosphere: (value: string) => void;
  setVideoPrompt: (value: string) => void;
  setDuration: (value: string) => void;
  setCameraSide: (value: CameraSideDraft) => void;
  setSoundCue: (value: string) => void;
  setPerformerDirection: (assetId: string, screenDirection: ScreenDirectionDraft) => void;
  setPerformerLookTarget: (assetId: string, lookTarget: string) => void;
};

function directionFrom(
  cameraSide: "a" | "b" | null,
  soundCue: string,
  performers: readonly ProductionPerformer[],
): DirectionDraft {
  return {
    cameraSide: cameraSide ?? "",
    soundCue,
    performers: performers.map((performer) => ({
      assetId: performer.assetId,
      name: performer.name,
      screenDirection: performer.screenDirection ?? "",
      lookTarget: performer.lookTarget ?? "",
    })),
  };
}

function directionPayload(draft: DirectionDraft): {
  cameraSide: "a" | "b";
  performers: { assetId: string; screenDirection: "left" | "right" | "camera"; lookTarget: string }[];
  soundCue: string;
} | null {
  if (draft.cameraSide !== "a" && draft.cameraSide !== "b") return null;
  const performers: { assetId: string; screenDirection: "left" | "right" | "camera"; lookTarget: string }[] = [];
  for (const performer of draft.performers) {
    if (
      performer.screenDirection !== "left" &&
      performer.screenDirection !== "right" &&
      performer.screenDirection !== "camera"
    ) {
      return null;
    }
    const lookTarget = performer.lookTarget.trim();
    if (lookTarget === "") return null;
    performers.push({
      assetId: performer.assetId,
      screenDirection: performer.screenDirection,
      lookTarget,
    });
  }
  return { cameraSide: draft.cameraSide, performers, soundCue: draft.soundCue };
}

function sameDirection(left: DirectionDraft, right: DirectionDraft): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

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
  cameraSide = null,
  soundCue = "",
  performers = [],
  children,
}: {
  shotId: string;
  description: string;
  atmosphere: string;
  videoPrompt: string;
  durationSeconds: number;
  cameraSide?: "a" | "b" | null;
  soundCue?: string;
  performers?: readonly ProductionPerformer[];
  children: ReactNode;
}) {
  const router = useRouter();
  const initialDuration = String(durationSeconds);
  const initialDirection = directionFrom(cameraSide, soundCue, performers);
  const [descriptionDraft, setDescriptionDraft] = useState(description);
  const [atmosphereDraft, setAtmosphereDraft] = useState(atmosphere);
  const [promptDraft, setPromptDraft] = useState(videoPrompt);
  const [durationDraft, setDurationDraft] = useState(initialDuration);
  const [directionDraft, setDirectionDraft] = useState(initialDirection);
  const [saved, setSaved] = useState({
    description,
    atmosphere,
    videoPrompt,
    duration: initialDuration,
  });
  const [savedDirection, setSavedDirection] = useState(initialDirection);
  const [message, setMessage] = useState("");
  const [inFlight, setInFlight] = useState(false);
  const sending = useRef(false);
  const sendingDirection = useRef(false);
  const durationMessage =
    durationDraft !== saved.duration && !/^\d+$/.test(durationDraft)
      ? "Shot length is 8 to 15 seconds."
      : "";

  const saveText = useCallback(async () => {
    const snapshot = {
      description: descriptionDraft,
      atmosphere: atmosphereDraft,
      videoPrompt: promptDraft,
    };
    const field = dirtyText(snapshot, saved);
    if (!field || sending.current) return;
    const body =
      field === "description"
        ? { description: descriptionDraft }
        : field === "atmosphere"
          ? { atmosphere: atmosphereDraft }
          : { videoPrompt: promptDraft };
    sending.current = true;
    setInFlight(true);
    try {
      await api<{ shotId: string }>(`/api/shots/${shotId}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      setSaved((current) => ({
        ...current,
        description: field === "description" ? snapshot.description : current.description,
        atmosphere: field === "atmosphere" ? snapshot.atmosphere : current.atmosphere,
        videoPrompt: field === "video_prompt" ? snapshot.videoPrompt : current.videoPrompt,
      }));
      setMessage("");
      router.refresh();
    } catch (error) {
      setMessage(messageFrom(error));
    } finally {
      sending.current = false;
      setInFlight(false);
    }
  }, [atmosphereDraft, descriptionDraft, promptDraft, router, saved, shotId]);

  useEffect(() => {
    if (inFlight) return;
    if (
      descriptionDraft === saved.description &&
      atmosphereDraft === saved.atmosphere &&
      promptDraft === saved.videoPrompt
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveText();
    }, rawAutosaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [atmosphereDraft, descriptionDraft, inFlight, promptDraft, saveText, saved]);

  useEffect(() => {
    if (durationDraft === saved.duration || !/^\d+$/.test(durationDraft)) return;
    const value = durationDraft;
    let active = true;
    void (async () => {
      try {
        await api<{ shotId: string }>(`/api/shots/${shotId}`, {
          method: "PUT",
          body: JSON.stringify({ durationSeconds: Number(value) }),
        });
        if (!active) return;
        setSaved((current) => ({ ...current, duration: value }));
        setMessage("");
        router.refresh();
      } catch (error) {
        if (!active) return;
        setMessage(messageFrom(error));
      }
    })();
    return () => {
      active = false;
    };
  }, [durationDraft, router, saved.duration, shotId]);

  const saveDirection = useCallback(
    async (snapshot: DirectionDraft) => {
      const payload = directionPayload(snapshot);
      if (!payload || sendingDirection.current) return;
      sendingDirection.current = true;
      try {
        await api<{ shotId: string }>(`/api/shots/${shotId}/direction`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setSavedDirection(snapshot);
        setMessage("");
        router.refresh();
      } catch (error) {
        setMessage(messageFrom(error));
      } finally {
        sendingDirection.current = false;
      }
    },
    [router, shotId],
  );

  useEffect(() => {
    if (sameDirection(directionDraft, savedDirection)) return;
    if (!directionPayload(directionDraft)) return;
    const soundOnly =
      directionDraft.cameraSide === savedDirection.cameraSide &&
      JSON.stringify(directionDraft.performers) === JSON.stringify(savedDirection.performers);
    const snapshot = directionDraft;
    const timer = window.setTimeout(() => {
      void saveDirection(snapshot);
    }, soundOnly ? rawAutosaveDelayMs : 0);
    return () => window.clearTimeout(timer);
  }, [directionDraft, saveDirection, savedDirection]);

  return (
    <ShotEditContext.Provider
      value={{
        description: descriptionDraft,
        atmosphere: atmosphereDraft,
        videoPrompt: promptDraft,
        duration: durationDraft,
        message: durationMessage || message,
        direction: directionDraft,
        setDescription: setDescriptionDraft,
        setAtmosphere: setAtmosphereDraft,
        setVideoPrompt: setPromptDraft,
        setDuration: setDurationDraft,
        setCameraSide: (value) => setDirectionDraft((current) => ({ ...current, cameraSide: value })),
        setSoundCue: (value) => setDirectionDraft((current) => ({ ...current, soundCue: value })),
        setPerformerDirection: (assetId, screenDirection) =>
          setDirectionDraft((current) => ({
            ...current,
            performers: current.performers.map((performer) =>
              performer.assetId === assetId ? { ...performer, screenDirection } : performer,
            ),
          })),
        setPerformerLookTarget: (assetId, lookTarget) =>
          setDirectionDraft((current) => ({
            ...current,
            performers: current.performers.map((performer) =>
              performer.assetId === assetId ? { ...performer, lookTarget } : performer,
            ),
          })),
      }}
    >
      {children}
    </ShotEditContext.Provider>
  );
}

function dirtyText(
  current: { description: string; atmosphere: string; videoPrompt: string },
  baseline: { description: string; atmosphere: string; videoPrompt: string },
): TextFieldName | null {
  if (current.description !== baseline.description) return "description";
  if (current.atmosphere !== baseline.atmosphere) return "atmosphere";
  if (current.videoPrompt !== baseline.videoPrompt) return "video_prompt";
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
        id="description"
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

const directionControlClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

function lookTargetOptions(performers: readonly DirectionPerformerDraft[], assetId: string, current: string): string[] {
  const names = performers.filter((performer) => performer.assetId !== assetId).map((performer) => performer.name);
  const options = ["camera", ...names.filter((name) => name.trim() !== "")];
  if (current.trim() !== "" && !options.includes(current)) options.push(current);
  return options;
}

export function ShotDirectionFields() {
  const editor = useShotEdit();
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm text-text">
        {fieldLabel(cameraSideLabel)}
        <select
          value={editor.direction.cameraSide}
          onChange={(event) => editor.setCameraSide(event.target.value === "b" ? "b" : event.target.value === "a" ? "a" : "")}
          className={directionControlClass}
        >
          {editor.direction.cameraSide === "" ? <option value="">{emptyField}</option> : null}
          <option value="a">a</option>
          <option value="b">b</option>
        </select>
      </label>
      {editor.direction.performers.map((performer) => (
        <div key={performer.assetId} className="flex flex-col gap-2">
          <p className="text-sm text-text">{performer.name}</p>
          <label className="flex flex-col gap-2 text-sm text-text">
            {fieldLabel("Screen direction")}
            <select
              id={`screen-direction-${performer.assetId}`}
              value={performer.screenDirection}
              onChange={(event) => {
                const value = event.target.value;
                const screenDirection = value === "left" || value === "right" || value === "camera" ? value : "";
                editor.setPerformerDirection(performer.assetId, screenDirection);
              }}
              className={directionControlClass}
            >
              {performer.screenDirection === "" ? <option value="">{emptyField}</option> : null}
              <option value="left">left</option>
              <option value="right">right</option>
              <option value="camera">camera</option>
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm text-text">
            {fieldLabel(lookTargetLabel)}
            <select
              id={`look-target-${performer.assetId}`}
              value={performer.lookTarget}
              onChange={(event) => editor.setPerformerLookTarget(performer.assetId, event.target.value)}
              className={directionControlClass}
            >
              {performer.lookTarget === "" ? <option value="">{emptyField}</option> : null}
              {lookTargetOptions(editor.direction.performers, performer.assetId, performer.lookTarget).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
      ))}
      <div className="flex flex-col gap-1">
        <TextField
          id="sound-note"
          label={soundNoteLabel}
          value={editor.direction.soundCue}
          onChange={(event) => editor.setSoundCue(event.target.value)}
          aria-describedby="sound-note-help"
        />
        <p id="sound-note-help" className="text-xs text-text-muted">
          {soundNoteHelp}
        </p>
      </div>
    </div>
  );
}
