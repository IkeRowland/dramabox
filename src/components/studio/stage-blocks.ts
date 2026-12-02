export type StageBlock = {
  reason: string;
  linkLabel: string;
  path: "/raw" | "/script" | "/assets" | "/shots";
};

export const stageBlocks = {
  rewrite: {
    reason: "Raw content is empty. Rewrite stays closed until raw content exists.",
    linkLabel: "Back to raw content",
    path: "/raw",
  },
  assets: {
    reason: "The script is not locked. Extraction comes after a locked script.",
    linkLabel: "Back to AI rewrite",
    path: "/script",
  },
  video: {
    reason: "Video production stays closed until asset production is done.",
    linkLabel: "Back to asset production",
    path: "/assets",
  },
  storyboard: {
    reason: "The script is not locked. Storyboard breakdown comes after a locked script.",
    linkLabel: "Back to AI rewrite",
    path: "/script",
  },
  merge: {
    reason: "Merge stays closed until video production is done.",
    linkLabel: "Back to video production",
    path: "/shots",
  },
} as const satisfies Record<string, StageBlock>;

export type StudioStagePath = "/raw" | "/script" | "/assets" | "/shots" | "/merge";
