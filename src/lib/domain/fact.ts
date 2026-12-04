export type FactKind = "motive" | "wardrobe" | "prop" | "event";

export interface Fact {
  id: string;
  episodeId: string;
  kind: FactKind;
  subject: string;
  statement: string;
  stillTrue: boolean;
  sourceEpisodeId: string;
  fromScene: string;
  untilScene: string | null;
}
