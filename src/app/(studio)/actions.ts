"use server";

import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase/server";

export type SignOutState = {
  message: string;
} | null;

export async function signOut(
  _previous: SignOutState,
  formData: FormData,
): Promise<SignOutState> {
  if (formData.get("intent") !== "sign-out") {
    return { message: "Sign-out failed. The form included a field that is not allowed." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    return { message: `Sign-out failed. ${error.message}` };
  }
  redirect("/sign-in");
}
