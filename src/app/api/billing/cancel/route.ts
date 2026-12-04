import { NextResponse } from "next/server";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import { cancelPlan } from "../../../../lib/billing/checkout";
import { paystackGatewayFromEnv } from "../../../../lib/billing/paystack-api";
import { createSubscriptionStore } from "../../../../lib/billing/subscription-db";

function redirectSettings(request: Request, code: string): Response {
  const url = new URL("/settings", request.url);
  url.searchParams.set("plan", code);
  return NextResponse.redirect(url, 303);
}

export async function POST(request: Request): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      return NextResponse.redirect(new URL("/sign-in", request.url), 303);
    }
    return redirectSettings(request, "forbidden");
  }

  if (member.role !== "owner") return redirectSettings(request, "not_owner");

  let store: ReturnType<typeof createSubscriptionStore>;
  try {
    store = createSubscriptionStore();
  } catch {
    return redirectSettings(request, "cancel_failed");
  }

  const record = await store.getByOrganization(member.organizationId).catch(() => null);
  const gateway = paystackGatewayFromEnv();
  if (record?.paystackSubscriptionCode && !gateway) {
    return redirectSettings(request, "paystack_not_configured");
  }

  const cancelled = await cancelPlan({
    role: member.role,
    record,
    gateway: gateway ?? {
      async startSubscription() {
        throw new Error("paystack_refused");
      },
      async disableSubscription() {
        throw new Error("paystack_refused");
      },
    },
    cancel: (organizationId) => store.cancel(organizationId),
  });
  if (!cancelled.ok) return redirectSettings(request, cancelled.code);
  return redirectSettings(request, "cancelled");
}
