export const accessActionCopy = {
  suspendUser:
    "Suspending this account keeps their sign-in valid and closes the studio. New jobs are refused. Jobs already queued or running are not cancelled.",
  restoreUser:
    "Restoring this account keeps their sign-in and opens the studio. They can start new jobs when the organization is open.",
  suspendOrganization:
    "Suspending this organization does not sign anyone out. New jobs and checkout are refused. Jobs already queued or running are not cancelled.",
  restoreOrganization:
    "Restoring this organization does not change sign-in. New jobs and checkout are accepted again.",
  makeOwner:
    "Changing this membership to owner keeps their sign-in and the same membership row. It does not start or cancel jobs.",
  makeMember:
    "Changing this membership to member keeps their sign-in and the same membership row. It does not start or cancel jobs. The change is refused when it would leave the organization with no owner.",
} as const;
