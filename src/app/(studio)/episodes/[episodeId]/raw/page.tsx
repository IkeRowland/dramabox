import { redirect } from "next/navigation";

export default async function RawPage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  redirect(`/episodes/${episodeId}/script`);
}
