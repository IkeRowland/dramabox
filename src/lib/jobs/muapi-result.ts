export type FakeMuapiResult = {
  status: "completed" | "failed";
  amountUsd: number | null;
  refunded: boolean;
  billed: boolean;
  outputText: string | null;
  failureReason: string | null;
  requestId: string | null;
};

export type AppliedFakeRewrite = {
  status: "succeeded" | "failed" | "recoverable";
  amountUsd: number | null;
  providerBilled: boolean;
  failureCode: string | null;
  failureReason: string | null;
  outputText: string | null;
  requestId: string | null;
  voidDebit: boolean;
};

const unbilledReason = "MuAPI did not charge this rewrite.";
const belowCostReason = "The rewrite price does not clear the provider cost.";

function hasOutput(text: string | null): boolean {
  return text !== null && text.trim() !== "";
}

function priceClears(creditCharge: number, amountUsd: number | null): amountUsd is number {
  return amountUsd !== null && Number.isFinite(amountUsd) && Number.isFinite(creditCharge) && creditCharge > amountUsd;
}

function keptReason(reason: string | null): string {
  if (reason !== null && reason.trim() !== "") return reason;
  return unbilledReason;
}

export function applyFakeMuapiResult(creditCharge: number, result: FakeMuapiResult): AppliedFakeRewrite {
  if (result.refunded || !result.billed) {
    return {
      status: "failed",
      amountUsd: result.amountUsd,
      providerBilled: false,
      failureCode: null,
      failureReason: keptReason(result.failureReason),
      outputText: result.outputText,
      requestId: result.requestId,
      voidDebit: true,
    };
  }

  if (!priceClears(creditCharge, result.amountUsd)) {
    return {
      status: "failed",
      amountUsd: result.amountUsd,
      providerBilled: true,
      failureCode: "below_cost",
      failureReason: belowCostReason,
      outputText: result.outputText,
      requestId: result.requestId,
      voidDebit: true,
    };
  }

  if (result.status === "completed" && hasOutput(result.outputText)) {
    return {
      status: "succeeded",
      amountUsd: result.amountUsd,
      providerBilled: true,
      failureCode: null,
      failureReason: null,
      outputText: result.outputText,
      requestId: result.requestId,
      voidDebit: false,
    };
  }

  return {
    status: "recoverable",
    amountUsd: result.amountUsd,
    providerBilled: true,
    failureCode: null,
    failureReason: result.failureReason,
    outputText: result.outputText,
    requestId: result.requestId,
    voidDebit: false,
  };
}

export function shootingScriptFromRewrite(applied: AppliedFakeRewrite): string | null {
  if (applied.status !== "succeeded") return null;
  const text = applied.outputText;
  if (text === null || text.trim() === "") return null;
  return text;
}

export function recoverCreatesDebit(): boolean {
  return false;
}

export function rewriteObjectKey(
  organizationId: string,
  projectId: string,
  episodeId: string,
  jobId: string,
): string {
  return `${organizationId}/${projectId}/${episodeId}/${jobId}/script.txt`;
}
