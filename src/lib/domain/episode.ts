export interface Season {
  id: string;
  projectId: string;
  organizationId: string;
  position: number;
  boundary: string;
}

export interface Episode {
  id: string;
  seasonId: string;
  organizationId: string;
  position: number;
  title: string;
  resolution: string;
  rawText: string;
  script: string;
  scriptLockedAt: string | null;
  status: "draft" | "locked" | "done";
}
