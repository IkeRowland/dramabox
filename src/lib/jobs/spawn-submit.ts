import { grokKeyRequiredMessage } from "./generation-gate";
import { assertGenerationAllowed } from "./generation-allowed";
import {
  isPostedGrokStage,
  loadGrokJob,
  noteRewritePhase,
  recordAssetStill,
  recordCharacterSheet,
  recordGrokJob,
  recordStylePicture,
  saveStyleText,
  styleTextSaved,
  type GrokJob,
} from "./grok-context";
import {
  grokImage,
  grokImageModel,
  grokImageModeratedMessage,
  grokText,
  grokTextStream,
  grokTextModel,
  scriptGrokTimeoutMs,
  grokVideo,
  grokVideoModel,
  grokRequestFailedMessage,
  patchFromGrok,
  referenceSheetPrompt,
  type GrokJobPatch,
} from "../grok/client";
import { openOrganizationGrokKey } from "../organizations/grok-key";
import { shotClipAsksForAudio, stylePictureJobs, type StyleDevelopText, type StyleRole } from "../prompts/build";

export type SpawnDependencies = {
  assertAllowed?: typeof assertGenerationAllowed;
  openKey?: (organizationId: string) => Promise<{ ok: true; secret: string } | { ok: false }>;
  fetchImpl?: typeof fetch;
  loadJob?: (jobId: string, organizationId: string) => Promise<GrokJob | null>;
  record?: (job: GrokJob, patch: GrokJobPatch) => Promise<void>;
  notePhase?: (jobId: string, phase: "thinking" | "writing") => Promise<void>;
  recordPicture?: (job: GrokJob, part: StyleRole, patch: GrokJobPatch) => Promise<void>;
  recordSheet?: (job: GrokJob, patch: GrokJobPatch) => Promise<boolean | void>;
  recordStill?: (job: GrokJob, patch: GrokJobPatch) => Promise<boolean | void>;
  saveStyleText?: (job: GrokJob, parsed: StyleDevelopText) => Promise<void>;
};

function modelFor(job: GrokJob): string {
  if (job.stage === "motion" || job.stage === "video") return grokVideoModel;
  if (job.stage === "sheet" || job.stage === "still") return grokImageModel;
  if (job.stage === "style" && job.stylePart && job.stylePart !== "text") return grokImageModel;
  return grokTextModel;
}

async function openKey(organizationId: string): Promise<{ ok: true; secret: string } | { ok: false }> {
  const opened = await openOrganizationGrokKey(organizationId);
  if (!opened.ok) return { ok: false };
  return { ok: true, secret: opened.secret };
}

async function postOne(
  call: () => Promise<GrokJobPatch>,
  record: (patch: GrokJobPatch) => Promise<void>,
): Promise<GrokJobPatch> {
  const patch = await call();
  await record(patch);
  return patch;
}

async function runGrokJob(job: GrokJob, organizationId: string, deps: SpawnDependencies): Promise<void> {
  const record = deps.record ?? recordGrokJob;
  const opened = await (deps.openKey ?? openKey)(organizationId);
  if (!opened.ok) {
    await record(job, {
      model_id: modelFor(job),
      usage: null,
      status: "failed",
      failure_reason: grokKeyRequiredMessage,
      output_text: null,
    });
    return;
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  if (job.prompt.trim() === "") {
    await record(job, {
      model_id: modelFor(job),
      usage: null,
      status: "failed",
      failure_reason: grokRequestFailedMessage,
      output_text: null,
    });
    return;
  }

  if (job.stage === "motion" || job.stage === "video") {
    const audio = shotClipAsksForAudio(job.prompt);
    await postOne(
      async () => patchFromGrok(await grokVideo(opened.secret, job.prompt, fetchImpl, { audio })),
      (patch) => record(job, patch),
    );
    return;
  }

  if (job.stage === "sheet" || job.stage === "still") {
    let patch = await postOne(
      async () => patchFromGrok(await grokImage(opened.secret, job.prompt, fetchImpl)),
      (next) => record(job, next),
    );
    if (job.stage === "sheet" && patch.failure_reason === grokImageModeratedMessage) {
      patch = await postOne(
        async () => patchFromGrok(await grokImage(opened.secret, referenceSheetPrompt(job.prompt), fetchImpl)),
        (next) => record(job, next),
      );
    }
    if (patch.status === "succeeded" && patch.output_text) {
      const stored =
        job.stage === "still"
          ? await (deps.recordStill ?? recordAssetStill)(job, patch)
          : await (deps.recordSheet ?? recordCharacterSheet)(job, patch);
      if (stored === false) {
        await record(job, {
          ...patch,
          status: "failed",
          failure_reason: grokRequestFailedMessage,
          output_text: null,
        });
      }
    }
    return;
  }

  if (job.stage === "style" && job.stylePart && job.stylePart !== "text") {
    await postOne(async () => patchFromGrok(await grokImage(opened.secret, job.prompt, fetchImpl)), (patch) =>
      record(job, patch),
    );
    return;
  }

  if (job.stage === "style") {
    const text = await grokText(opened.secret, job.prompt, fetchImpl);
    const textPatch = patchFromGrok(text);
    if (!text.ok || textPatch.status !== "succeeded" || !textPatch.output_text) {
      await record(job, textPatch);
      return;
    }
    const parsed = styleTextSaved(textPatch.output_text);
    if (!parsed) {
      await record(job, {
        ...textPatch,
        status: "failed",
        failure_reason: grokRequestFailedMessage,
        output_text: null,
      });
      return;
    }
    await (deps.saveStyleText ?? saveStyleText)(job, parsed);
    await record(job, textPatch);
    const pictures = stylePictureJobs(textPatch.output_text, job.ownerImageRoles);
    const recordPicture = deps.recordPicture ?? recordStylePicture;
    for (const picture of pictures) {
      const image = await grokImage(opened.secret, picture.prompt, fetchImpl);
      const imagePatch = patchFromGrok(image);
      await recordPicture(job, picture.part, imagePatch);
      if (!image.ok || imagePatch.status !== "succeeded") return;
    }
    return;
  }

  if (job.stage === "rewrite") {
    const notePhase = deps.notePhase ?? noteRewritePhase;
    await postOne(
      async () =>
        patchFromGrok(
          await grokTextStream(opened.secret, job.prompt, fetchImpl, scriptGrokTimeoutMs, (phase) =>
            notePhase(job.id, phase),
          ),
        ),
      (patch) => record(job, patch),
    );
    return;
  }

  await postOne(
    async () => patchFromGrok(await grokText(opened.secret, job.prompt, fetchImpl)),
    (patch) => record(job, patch),
  );
}

export async function spawnSubmit(
  jobId: string,
  organizationId: string,
  deps?: SpawnDependencies,
): Promise<void> {
  if (jobId.trim() === "" || organizationId.trim() === "") return;
  const allowed = await (deps?.assertAllowed ?? assertGenerationAllowed)(organizationId);
  if (!allowed.ok) return;

  const job = await (deps?.loadJob ?? loadGrokJob)(jobId, organizationId);
  if (job && job.organizationId === organizationId && isPostedGrokStage(job.stage)) {
    await runGrokJob(job, organizationId, deps ?? {});
    return;
  }

  const tokenId = process.env.MODAL_TOKEN_ID ?? "";
  const tokenSecret = process.env.MODAL_TOKEN_SECRET ?? "";
  if (tokenId.trim() === "" || tokenSecret.trim() === "") return;
}
