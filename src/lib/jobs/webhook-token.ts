export function webhookTokenAccepted(pathToken: string, configuredToken: string): boolean {
  if (configuredToken === "" || pathToken === "") return false;
  return pathToken === configuredToken;
}
