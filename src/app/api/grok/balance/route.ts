import { connection } from "next/server";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import { readOrganizationGrokBalance } from "../../../../lib/organizations/grok-key";

export async function GET(): Promise<Response> {
  await connection();
  try {
    const member = await requireMember();
    const balance = await readOrganizationGrokBalance(member.organizationId);
    return Response.json(balance.ok ? { usd: balance.usd } : { usd: null }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    return Response.json({ usd: null }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
