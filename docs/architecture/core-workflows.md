# Core Workflows

```mermaid
sequenceDiagram
    participant UI
    participant API as Next.js
    participant DB as Postgres
    UI->>API: Save direction on shot B
    API->>DB: Load shot A and shot B performers
    alt both look the same way and no third look target
        API->>DB: status blocked, reason stored
        API-->>UI: Blocked row, no video route
    else directions oppose or override stored
        API->>DB: status ready
        API-->>UI: Still action enabled
    end
```

```mermaid
sequenceDiagram
    participant Owner
    participant API as Next.js
    participant PS as Paystack
    participant DB as Postgres
    Owner->>API: Buy pack
    API->>PS: Initialize transaction
    PS-->>Owner: Checkout
    PS->>API: charge.success
    API->>API: Verify HMAC and amount
    API->>DB: Insert purchase if reference is new
    API-->>PS: 200
    PS->>API: Retry the same event
    API->>DB: Reference exists
    API-->>PS: 200 and no second insert
```

Recover path: if MuAPI status is `completed` and Storage has no object, the job becomes `recoverable` and the pending debit stays. `POST /recover` spawns ingest only. A new submit exists on a different route and creates a new job and a new debit after confirm.

Policy path: a refused prompt inserts no video job. If MuAPI later fails a job it already accepted, store the reason. Void the debit only when `cost.refunded` is true or the result says the task was not billed.
