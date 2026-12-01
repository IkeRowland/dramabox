export type MemberRole = "owner" | "member";

export interface Organization {
  id: string;
  name: string;
  concurrencyCap: number;
}

export interface Membership {
  organizationId: string;
  userId: string;
  role: MemberRole;
}
