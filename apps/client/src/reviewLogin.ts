/**
 * Sign-in for app-store reviewers (Google Play, App Store), 2026-12-30.
 *
 * Reviewers can't read our emails, so the 6-digit code can't reach them. For ONE address,
 * set as the EAS environment variable EXPO_PUBLIC_REVIEW_EMAIL, the code box takes a password
 * instead and the app signs in with it. Every other email works exactly as before. Unset or
 * empty = no reviewer sign-in at all. The password is set by the team in Supabase and is never
 * stored in the app or the repo. The server side (no email sent) is REVIEW_EMAIL in
 * src/lib/authCode.ts. No imports, so `npm run test:traveller-app` runs it directly in Node.
 */

const norm = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");

/** The reviewer address this build was made with, or "" when there is none. */
export const REVIEW_EMAIL = norm(process.env.EXPO_PUBLIC_REVIEW_EMAIL);

/** True only when a reviewer address is configured and `email` is it (case and spaces ignored). */
export const isReviewEmail = (email: unknown, reviewEmail: unknown): boolean => {
  const r = norm(reviewEmail);
  return r !== "" && norm(email) === r;
};

/** Longest password the box accepts. */
export const PASSWORD_MAX = 128;

/** What the code box keeps of what was typed: 6 digits, or for the reviewer a password. */
export const cleanCode = (typed: string, reviewer: boolean): string =>
  reviewer ? typed.slice(0, PASSWORD_MAX) : typed.replace(/\D/g, "").slice(0, 6);

/** Whether the sign-in button may be pressed. */
export const codeReady = (code: string, reviewer: boolean): boolean => (reviewer ? code.length > 0 : code.length === 6);
