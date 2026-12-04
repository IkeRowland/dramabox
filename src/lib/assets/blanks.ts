export const openFactsRefusal = "Decide the open facts first.";

export const characterBlankFields = ["age impression", "hair", "build"] as const;

export type CharacterBlankField = (typeof characterBlankFields)[number];

const statedField: Record<CharacterBlankField, RegExp> = {
  "age impression":
    /\bage impression\b|\byears old\b|\byoung\b|\belderly\b|\bmiddle-aged\b|\bteenage\b|\bteen\b|\baged\b|\bold\b|\b\d{1,3}\b/i,
  hair: /\bhair\b/i,
  build: /\bbuild\b|\bphysique\b/i,
};

export function missingCharacterFields(appearance: string): CharacterBlankField[] {
  const text = appearance.trim();
  return characterBlankFields.filter((field) => !statedField[field].test(text));
}

export function siteMaterialsMissing(materials: string): boolean {
  return materials.trim() === "";
}

export function appearanceWithDecision(appearance: string, decision: string): string {
  const line = decision.trim();
  if (line === "") return appearance.trim();
  const base = appearance.trim();
  if (base.includes(line)) return base;
  if (base === "") return line;
  return `${base}\n${line}`;
}

export function openFactsMessage(fields: readonly string[]): string {
  const names = fields.map((field) => field.trim()).filter((field) => field !== "");
  if (names.length === 0) return openFactsRefusal;
  return `${openFactsRefusal} ${names.join(", ")}`;
}
