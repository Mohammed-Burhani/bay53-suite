import { createClient } from "@supabase/supabase-js";
import { auth } from "@/lib/auth";
import { preparePOSSession } from "@/lib/pos/session";

// Tenant POS tables live in the POS project's pos schema.
const posSupabaseUrl = process.env.NEXT_PUBLIC_POS_SUPABASE_URL;
const posSupabaseKey = process.env.NEXT_PUBLIC_POS_SUPABASE_KEY;

export const createPOSClient = () => {
  if (!posSupabaseUrl || !posSupabaseKey) {
    throw new Error("POS Supabase credentials not configured");
  }

  return createClient(posSupabaseUrl, posSupabaseKey, {
    db: { schema: "pos" },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.origin !== new URL(posSupabaseUrl).origin || !url.pathname.startsWith("/rest/v1/")) {
          throw new Error("Unsupported POS endpoint");
        }
        const erpSession = auth.getSession();
        const session = await preparePOSSession(erpSession);
        if (erpSession?.user.currentSessionId !== auth.getSessionId()) throw new Error("POS session changed");
        request.headers.set("x-pos-session", session.token);
        return fetch(request, { cache: "no-store" });
      },
    },
  });
};

// Singleton instance
let posClientInstance: ReturnType<typeof createPOSClient> | null = null;

export const getPOSClient = () => {
  if (!posClientInstance) {
    posClientInstance = createPOSClient();
  }
  return posClientInstance;
};
