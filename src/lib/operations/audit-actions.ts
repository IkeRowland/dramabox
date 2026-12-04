export const auditActions = [
  "platform_admin.grant",
  "platform_admin.revoke",
  "provider_credential.replace",
  "provider_credential.remove",
  "model_catalog.save",
  "model_catalog.retire",
  "task_route.save",
  "user.suspend",
  "user.restore",
  "organization.suspend",
  "organization.restore",
  "membership.role",
  "credit_pack.save",
  "credit_pack.retire",
  "credit.adjust",
  "live_generation.pause",
  "live_generation.resume",
  "organization.export",
  "billing_settings.save",
  "organization_grok_key.replace",
  "organization_grok_key.remove",
  "plan_grant.grant",
  "plan_grant.withdraw",
] as const;

export type AuditAction = (typeof auditActions)[number];

export function knownAuditAction(value: string): value is AuditAction {
  return (auditActions as readonly string[]).includes(value);
}
