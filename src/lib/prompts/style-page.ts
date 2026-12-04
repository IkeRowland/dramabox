export const unreadReferencePage = "The link could not be read.";

export async function readReferencePage(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return unreadReferencePage;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return unreadReferencePage;

  try {
    const response = await fetchImpl(parsed, {
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: { accept: "text/html,text/plain;q=0.9" },
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || type.toLowerCase().startsWith("video/")) {
      await response.body?.cancel().catch(() => undefined);
      return unreadReferencePage;
    }
    const html = (await response.text()).slice(0, 100_000);
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);
    const page = [title, text].filter((part) => part !== "").join(" ").trim();
    return page === "" ? unreadReferencePage : page;
  } catch {
    return unreadReferencePage;
  }
}
