# Epic 8 Paystack credit packs

Sandbox credits carried the build. This epic lets an owner buy a real pack and keeps every live job above provider cost. This epic delivers the commercial loop.

### Story 8.1 Buy a credit pack with Paystack

As an organization owner,
I want to buy a credit pack,
so that the studio can spend real generations against a balance I paid for.

#### Acceptance Criteria

1. Settings lists at least one credit pack with its price and credit amount.
2. Checkout uses Paystack. The owner returns to DramaBox after payment.
3. The member never sees the Paystack secret key.
4. Until this story is live, generation keeps using labeled sandbox credits.
5. Pack sizes may change before launch. The story is done when one test pack can be purchased in Paystack test mode.

### Story 8.2 Credit the ledger once from the webhook

As an organization owner,
I want the balance to increase exactly once for a successful payment,
so that a retried webhook cannot mint credits.

#### Acceptance Criteria

1. A verified Paystack success webhook adds one ledger entry and increases the balance by the pack amount.
2. Replaying the same event does not add a second entry. An automated test covers the replay.
3. A failed or unverified event does not change the balance.
4. The top bar shows the purchased balance separately from any remaining sandbox balance.

### Story 8.3 Refuse a job that would sell at or below cost

As an organization owner,
I want a live job blocked when its credit price does not clear the provider cost,
so that a model price change cannot sell at a loss.

#### Acceptance Criteria

1. On a live balance, the credit charge for a job must be greater than the job's MuAPI `amount_usd` before the job starts. When the cost is only known after the call, the quoted charge uses the latest stored invoice for that model and the ledger records the actual invoice beside it.
2. If the actual invoice is greater than or equal to the credit charge, the job is flagged for the owner and that model is removed from the live tier list until the price changes.
3. Sandbox jobs may run on an unpriced model and stay labeled sandbox.
4. The owner can open a history of purchases and jobs with provider cost and credit charge on each job.

### Story 8.4 Tune the concurrency cap from real batches

As an organization owner,
I want the cap to reflect the batches we actually run,
so that the limit is tight enough to matter and loose enough to finish an episode.

#### Acceptance Criteria

1. The owner can set the concurrency cap in Settings within a range the product defines.
2. The settings page shows the largest batch size recorded for the organization.
3. Lowering the cap does not cancel jobs already running. New jobs wait or refuse, and the member is told which.
4. The default cap remains in force until the owner changes it.
