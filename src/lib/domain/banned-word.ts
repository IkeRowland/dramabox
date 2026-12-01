export interface BannedWord {
  id: string;
  organizationId: string;
  word: string;
  replacement: string | null;
}
