import { NextResponse } from "next/server";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import { startCheckout } from "../../../../lib/billing/checkout";
import { paystackGatewayFromEnv } from "../../../../lib/billing/paystack-api";
import { readBillingSettings, readOwnSubscription } from "../../../../lib/billing/store";
import { createClient } from "../../../../lib/supabase/server";

function redirectSettings(request: Request, code: string): Response {
  const url = new URL("/settings", request.url);
  url.searchParams.set("plan", code);
  return NextResponse.redirect(url, 303);
}

function gateCode(message: string): string {
  if (message.includes("account_suspended")) return "account_suspended";
  if (message.includes("organization_suspended")) return "organization_suspended";
  if (message.includes("not_authenticated")) return "unauthenticated";
  return "forbidden";
}

export async function POST(request: Request): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      return NextResponse.redirect(new URL("/sign-in", request.url), 303);
    }
    if (error instanceof ApiError && error.code === "suspended") {
      return redirectSettings(request, "account_suspended");
    }
    return redirectSettings(request, "forbidden");
  }

  if (member.role !== "owner") return redirectSettings(request, "not_owner");

  const supabase = await createClient();
  const gate = await supabase.rpc("start_checkout");
  if (gate.error) return redirectSettings(request, gateCode(gate.error.message));

  const user = await supabase.auth.getUser();
  const email = user.data.user?.email ?? "";
  let interval: unknown = "";
  try {
    const form = await request.formData();
    interval = form.get("interval");
  } catch {
    return redirectSettings(request, "invalid_interval");
  }

  let settings: Awaited<ReturnType<typeof readBillingSettings>> = null;
  let subscription: Awaited<ReturnType<typeof readOwnSubscription>> = null;
  try {
    settings = await readBillingSettings();
    subscription = await readOwnSubscription(member.organizationId);
  } catch {
    return redirectSettings(request, "paystack");
  }

  const gateway = paystackGatewayFromEnv();
  if (!gateway) return redirectSettings(request, "paystack_not_configured");

  const started = await startCheckout({
    role: member.role,
    organizationId: member.organizationId,
    email,
    interval: typeof interval === "string" ? interval : "",
    monthlyAmountMinor: settings?.monthlyAmountMinor ?? null,
    currency: settings?.currency ?? null,
    subscriptionStatus: subscription?.status ?? null,
    origin: new URL(request.url).origin,
    gateway,
  });
  if (!started.ok) return redirectSettings(request, started.code);
  return NextResponse.redirect(started.url, 303);
}
