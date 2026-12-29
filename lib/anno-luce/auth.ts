import { createClient } from "@/lib/supabase/server";

export type AnnoLuceUser = {
  id: string;
  email: string | null;
};

/** Verified user from the Auth server. Never trust the cookie alone. */
export async function getAnnoLuceUser(): Promise<AnnoLuceUser | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return {
      id: data.user.id,
      email: data.user.email ?? null,
    };
  } catch {
    return null;
  }
}
