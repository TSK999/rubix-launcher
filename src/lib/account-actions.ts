import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { clearStoredSteamId } from "./steam-auth";

export async function signOutHere() {
  try {
    const {error}=await supabase.auth.signOut({scope:"local"});
    if(error) throw error;
    clearStoredSteamId();
    return true;
  } catch {
    toast.error("Sign-out failed. Check your connection and try again.");
    return false;
  }
}
