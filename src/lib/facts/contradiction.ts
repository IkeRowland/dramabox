import type { Fact } from "../domain/fact";
import { shootingScriptFromRewrite, type AppliedFakeRewrite } from "../jobs/muapi-result";
import { sortFacts } from "./rewrite-prompt";

export type FactContradiction = {
  subject: string;
  statement: string;
};

export function rewriteFactContradiction(
  candidateScript: string,
  facts: readonly Fact[],
): FactContradiction | null {
  const stillTrue = sortFacts(facts.filter((fact) => fact.stillTrue));
  for (const fact of stillTrue) {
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

export function gateRewriteScript(
  applied: AppliedFakeRewrite,
  facts: readonly Fact[],
): { script: string | null; contradiction: FactContradiction | null } {
  const script = shootingScriptFromRewrite(applied);
  if (script === null) return { script: null, contradiction: null };
  const contradiction = rewriteFactContradiction(script, facts);
  if (contradiction) return { script: null, contradiction };
  return { script, contradiction: null };
}
