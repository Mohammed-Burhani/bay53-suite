"use client";

import { useSessionChecker } from "@/lib/hooks/useSessionChecker";

/** Validates the session while the authenticated ERP layout is mounted. */
export default function SessionChecker() {
  useSessionChecker();
  return null;
}
