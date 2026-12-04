import { createHmac, timingSafeEqual } from "node:crypto";

export function paystackSignatureMatches(rawBody: string, signature: string, secret: string): boolean {
  if (secret === "" || signature === "") return false;
  const digest = createHmac("sha512", secret).update(rawBody).digest("hex");
  const left = Buffer.from(digest, "utf8");
  const right = Buffer.from(signature, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function signPaystackBody(rawBody: string, secret: string): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}
