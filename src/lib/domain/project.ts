export type AspectRatio = "16:9" | "9:16";

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  genre: string | null;
  logline: string | null;
  coverPath: string | null;
  aspectRatio: AspectRatio;
  visualStyleId: string;
  promptPackId: string | null;
}

export interface VisualStyle {
  id: string;
  organizationId: string;
  name: string;
  promptFragment: string;
  position: number | null;
  retiredAt: string | null;
}
