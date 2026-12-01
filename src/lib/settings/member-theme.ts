import type { ThemeChoice } from "../domain/organization";
import { createClient } from "../supabase/server";
import { isThemeChoice } from "./theme";

export async function readMemberTheme(): Promise<ThemeChoice | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;

  const { data: membershipRows, error } = await supabase
    .from("memberships")
    .select("theme")
    .eq("user_id", data.user.id);

  if (error) return null;
  const memberships = (membershipRows ?? []) as Array<{ theme: string }>;
  if (memberships.length !== 1) return null;
  if (!isThemeChoice(memberships[0].theme)) return null;
  return memberships[0].theme;
}
