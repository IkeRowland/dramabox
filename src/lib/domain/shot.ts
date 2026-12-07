export type ShotCoverage = "dialogue" | "broll" | "bridge" | "transition";

export type ShotStatus =
  | "draft"
  | "blocked"
  | "ready"
  | "still_approved"
  | "motion_accepted"
  | "picture_ready";

export type Shot = {
  id: string;
  episodeId: string;
  organizationId: string;
  number: number;
  description: string;
  atmosphere: string;
  shotType: string;
  cameraAngle: string;
  cameraMovement: string;
  soundCue: string | null;
  durationMs: number;
  cameraSide: string | null;
  status: ShotStatus;
  blockReason: string | null;
  directionOverride: boolean;
  coverageOverride: boolean;
  promptOverride: string | null;
  sceneAssetId: string | null;
  coverage: ShotCoverage;
  fromShotId: string | null;
  toShotId: string | null;
  sceneNumber?: string | null;
};

export type ShotPerformer = {
  shotId: string;
  assetId: string;
  organizationId: string;
  screenDirection: string | null;
  lookTarget: string | null;
};

export type ShotProp = {
  shotId: string;
  assetId: string;
  organizationId: string;
};

export type LineDelivery = "on_camera" | "vo" | "os" | "phone";

export type SpokenLine = {
  id: string;
  shotId: string;
  organizationId: string;
  speakerAssetId: string;
  text: string;
  delivery: LineDelivery;
  pace: string;
  emotion: string;
  faceBox: unknown;
  stemPath: string | null;
};
