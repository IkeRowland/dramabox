export async function spawnSubmit(jobId: string): Promise<void> {
  const tokenId = process.env.MODAL_TOKEN_ID ?? "";
  const tokenSecret = process.env.MODAL_TOKEN_SECRET ?? "";
  if (tokenId.trim() === "" || tokenSecret.trim() === "" || jobId.trim() === "") return;
  // A later worker posts buildChatBody from the stored input template. This story does not send it.
}
