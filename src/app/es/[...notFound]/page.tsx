import { notFound } from "next/navigation";

/**
 * Catches every address under /es that no Spanish page matches and answers "not found" (404),
 * so the visitor gets the Spanish message in ../not-found.tsx instead of the English one.
 * Real pages always win over this catch-all.
 */
export default function SpanishNotFound() {
  notFound();
}
