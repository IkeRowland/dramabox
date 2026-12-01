import { webhookTokenAccepted } from "../../../../../lib/jobs/webhook-token";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;
  const configured = process.env.MUAPI_WEBHOOK_TOKEN ?? "";
  if (!webhookTokenAccepted(token, configured)) {
    return new Response(null, { status: 404 });
  }

  await request.text();
  return new Response(null, { status: 200 });
}
