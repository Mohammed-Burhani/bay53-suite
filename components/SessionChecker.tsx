"use client";

import { useSessionChecker } from "@/lib/hooks/useSessionChecker";

/** Validates the shared session while the authenticated ERP or POS layout is mounted. */
export default function SessionChecker() {
  useSessionChecker();
  return null;
}
