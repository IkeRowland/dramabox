# Monitoring and Observability

### Monitoring Stack

- **Frontend Monitoring:** Vercel Web Analytics for page load, plus the job poll errors in the client log
- **Backend Monitoring:** Vercel runtime logs and Modal function logs, both with `job_id`
- **Error Tracking:** Failed and recoverable jobs are the product errors. A third-party tracker is not required for v1
- **Performance Monitoring:** Enqueue duration and ingest duration logged per stage

### Key Metrics

**Frontend Metrics:**

- Time from confirm to the job row appearing
- Count of recoverable rows shown
- JavaScript errors on the studio routes

**Backend Metrics:**

- Jobs by status and stage
- Continuity rejects that created no MuAPI request id
- Recoveries that did not create a second request id
- Ledger rows where `credit_charge <= amount_usd` on live debits
- Paystack references inserted more than once, which must stay at zero

A daily operator query on those four counts is the launch check. Alerting can be a later email on the same query.
