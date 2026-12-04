import type { Fact } from "../domain/fact";
import { shootingScriptFromRewrite, type AppliedFakeRewrite } from "../jobs/muapi-result";
import { sortFacts } from "./rewrite-prompt";
import { spanCoversScene } from "./span";

export type FactContradiction = {
  subject: string;
  statement: string;
};

export function rewriteFactContradiction(
  candidateScript: string,
  facts: readonly Fact[],
  sceneNumber?: string | null,
): FactContradiction | null {
  const covering = sortFacts(facts.filter((fact) => spanCoversScene(fact, sceneNumber)));
  for (const fact of covering) {
    if (!candidateScript.includes(fact.statement)) {
      return { subject: fact.subject, statement: fact.statement };
    }
  }
  return null;
}

export function factContradictionMessage(fact: FactContradiction): string {
  const last = fact.statement.slice(-1);
  const closed = last === "." || last === "!" || last === "?";
  if (closed) {
    return `This rewrite contradicts ${fact.subject}: ${fact.statement} The fact was not changed.`;
  }
  return `This rewrite contradicts ${fact.subject}: ${fact.statement}. The fact was not changed.`;
}

export function rewriteStoryRuleContradiction(
  candidateScript: string,
  worldRules?: string | null,
): FactContradiction | null {
  const rules = typeof worldRules === "string" ? worldRules.trim() : "";
  if (rules === "") return null;
  if (candidateScript.includes(rules)) return null;
  return { subject: "Story rules", statement: rules };
}

export function gateRewriteScript(
  applied: AppliedFakeRewrite,
  facts: readonly Fact[],
  sceneNumber?: string | null,
  worldRules?: string | null,
): { script: string | null; contradiction: FactContradiction | null } {
  const script = shootingScriptFromRewrite(applied);
  if (script === null) return { script: null, contradiction: null };
  const contradiction =
    rewriteFactContradiction(script, facts, sceneNumber) ??
    rewriteStoryRuleContradiction(script, worldRules);
  if (contradiction) return { script: null, contradiction };
  return { script, contradiction: null };
}
