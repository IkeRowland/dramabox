import { suspendedAccountCopy } from "../../lib/auth/require-member";

export function SuspendedAccount() {
  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-3 px-6 py-16">
      <h1 className="text-sm font-medium text-text">Account suspended</h1>
      <p className="text-sm text-text">{suspendedAccountCopy}</p>
    </main>
  );
}

export function AccountStatusUnavailable() {
  return (
    <p role="alert" className="px-6 py-16 text-sm text-text">
      Your account status could not be checked.
    </p>
  );
}
