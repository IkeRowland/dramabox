# Error Handling Strategy

### Error Flow

```mermaid
sequenceDiagram
    participant UI
    participant API as Next.js
    participant DB as Postgres
    UI->>API: Action
    alt validation or gate
        API-->>UI: 4xx ApiError
        UI->>UI: Show message and leave the row
    else worker failure
        API->>DB: Job failed or recoverable
        UI->>API: Poll jobs
        API-->>UI: Row with failureReason
    end
```

### Error Response Format

```typescript
interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    timestamp: string;
    requestId: string;
  };
}
```

### Frontend Error Handling

```typescript
export function messageFor(error: ApiError): string {
  return error.error.message;
}
```

`recoverable` shows Recover. `balance_insufficient` shows the pack link to the owner and a plain refusal to a member. `direction_blocked` stays on the shot row after the toast is gone.

### Backend Error Handling

```typescript
export function jsonError(code: string, message: string, status: number) {
  return Response.json(
    { error: { code, message, timestamp: new Date().toISOString(), requestId: crypto.randomUUID() } },
    { status },
  );
}
```

Unhandled exceptions become `internal` with no vendor body in the message. The vendor body is stored on the job, not returned wholesale.
