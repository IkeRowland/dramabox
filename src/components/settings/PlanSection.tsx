import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { annualAmountMinor, formatMinor, formatPeriodEnd } from "../../lib/billing/period";
import { grantPlanLabel } from "../../lib/billing/plan-grant";
import type { OpenPlanGrant } from "../../lib/billing/plan-grant";
import type { OwnSubscription } from "../../lib/billing/subscription";

export function PlanSection({
  monthlyAmountMinor,
  currency,
  isOwner,
  subscription,
  grant,
  notice,
  loadFailed,
}: {
  monthlyAmountMinor: number | null;
  currency: string | null;
  isOwner: boolean;
  subscription: OwnSubscription | null;
  grant: OpenPlanGrant | null;
  notice: string | null;
  loadFailed: boolean;
}) {
  const priced =
    monthlyAmountMinor !== null && currency !== null
      ? { monthlyAmountMinor, currency, annualAmountMinor: annualAmountMinor(monthlyAmountMinor) }
      : null;
  const periodEnd = subscription?.currentPeriodEnd ? formatPeriodEnd(subscription.currentPeriodEnd) : null;

  return (
    <div className="flex flex-col gap-3">
      {notice ? (
        <p role="status" className="text-sm text-text">
          {notice}
        </p>
      ) : null}
      {loadFailed ? (
        <p role="alert" className="text-sm text-text">
          The plan could not be loaded.
        </p>
      ) : null}
      {priced ? (
        <>
          <p className="text-sm text-text">Monthly {formatMinor(priced.monthlyAmountMinor, priced.currency)}.</p>
          <p className="text-sm text-text">
            Annual {formatMinor(priced.annualAmountMinor, priced.currency)}. 2 months off. The annual plan is two
            months off.
          </p>
        </>
      ) : (
        <p className="text-sm text-text">The monthly price is not set yet.</p>
      )}
      {subscription ? (
        <p className="text-sm text-text">
          {subscription.interval === "annual" ? "Annual" : "Monthly"} plan is {subscription.status}
          {periodEnd ? ` until ${periodEnd}` : ""}.
        </p>
      ) : (
        <p className="text-sm text-text-muted">No subscription yet.</p>
      )}
      {grant ? (
        <p className="text-sm text-text">
          A {grantPlanLabel(grant.planInterval).toLowerCase()} plan is granted
          {grant.endsAt ? ` until ${formatPeriodEnd(grant.endsAt)}` : " with no end date"}.
        </p>
      ) : null}
      {subscription?.status === "past_due" ? (
        <p className="text-sm text-text">The last renewal did not go through. You can still read the studio.</p>
      ) : null}
      {subscription?.status === "cancelled" && periodEnd ? (
        <p className="text-sm text-text">The next charge is off. Access lasts until {periodEnd}.</p>
      ) : null}
      {priced && isOwner && subscription?.status !== "active" ? (
        <div className="flex flex-wrap gap-2">
          <form action="/api/billing/checkout" method="post">
            <input type="hidden" name="interval" value="monthly" />
            <PrimaryButton type="submit">Pay monthly</PrimaryButton>
          </form>
          <form action="/api/billing/checkout" method="post">
            <input type="hidden" name="interval" value="annual" />
            <PrimaryButton type="submit">Pay annual</PrimaryButton>
          </form>
        </div>
      ) : null}
      {!isOwner ? <p className="text-sm text-text-muted">Only the owner can start checkout.</p> : null}
      {isOwner && subscription && subscription.status !== "cancelled" && subscription.status !== "incomplete" ? (
        <form action="/api/billing/cancel" method="post">
          <SecondaryButton type="submit">Cancel the next charge</SecondaryButton>
        </form>
      ) : null}
    </div>
  );
}
