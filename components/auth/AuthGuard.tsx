"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { auth } from "@/lib/auth";

function subscribeToSession(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

const readSession = () => auth.isAuthenticated();
const serverSession = () => null;

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  // The sign-in session lives in localStorage. Match the server's
  // initial output, then read the session after hydration.
  const signedIn = useSyncExternalStore<boolean | null>(subscribeToSession, readSession, serverSession);

  useEffect(() => {
    if (signedIn === false) {
      router.replace("/login");
    }
  }, [router, signedIn]);

  return signedIn ? <>{children}</> : null;
}
