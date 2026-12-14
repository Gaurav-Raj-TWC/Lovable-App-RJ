import process from "node:process";
import { adminApp } from "./admin.server";
import type { SessionRole } from "./session.server";

// Microsoft SSO: the browser signs in with Firebase Auth (Microsoft provider) and sends
// the Firebase ID token here. We verify it with firebase-admin, check the e-mail domain,
// and the caller then mints the app's own session token (see signInWithSso).
//
// The Firebase project is shared with other apps, so a valid ID token is NOT proof that
// the user belongs to this app: we also require the Microsoft provider and an approved
// e-mail domain.

const DEFAULT_ALLOWED_DOMAINS = [
  "wonderful.com",
  "wonderful.com.mx",
  "wonderful.company",
  "wonderful.net",
];

/** Splits a list env var on ';', ',' or whitespace; lower-cases and drops empties. */
function envList(name: string): string[] {
  return (process.env[name] ?? "")
    .split(/[;,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** SSO_ALLOWED_DOMAINS overrides the default list (domains without the '@'). */
export function allowedDomains(): string[] {
  const configured = envList("SSO_ALLOWED_DOMAINS").map((d) => d.replace(/^@/, ""));
  return configured.length ? configured : DEFAULT_ALLOWED_DOMAINS;
}

export function isAllowedEmail(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  return allowedDomains().includes(email.slice(at + 1).toLowerCase());
}

/** SSO users are members unless their e-mail is listed in SSO_ADMIN_EMAILS. */
export function roleForSsoEmail(email: string): SessionRole {
  return envList("SSO_ADMIN_EMAILS").includes(email.toLowerCase()) ? "admin" : "member";
}

export class SsoError extends Error {}

export interface SsoIdentity {
  email: string;
  name: string;
  role: SessionRole;
}

/** Verifies a Firebase ID token from the Microsoft provider and applies the access rules. */
export async function verifySsoToken(idToken: string): Promise<SsoIdentity> {
  const { getAuth } = await import("firebase-admin/auth");
  let decoded;
  try {
    decoded = await getAuth(await adminApp()).verifyIdToken(idToken);
  } catch {
    throw new SsoError("Your Microsoft sign-in expired or was invalid. Please try again.");
  }

  if (decoded.firebase?.sign_in_provider !== "microsoft.com") {
    throw new SsoError("Please sign in with your Microsoft work account.");
  }
  const email = (decoded.email ?? "").trim().toLowerCase();
  if (!email || !isAllowedEmail(email)) {
    throw new SsoError("Access denied. Your account is not authorized for this app.");
  }
  const displayName = typeof decoded.name === "string" ? decoded.name.trim() : "";
  return { email, name: displayName || email, role: roleForSsoEmail(email) };
}
