// Microsoft SSO in the browser: Firebase Auth popup (Microsoft provider) -> Firebase ID
// token. The token is only used once, to ask our server for the app's own session
// (see signInWithSso in src/lib/auth.functions.ts); we do not keep the Firebase session.
//
// Needs the public Firebase web config at build time (VITE_FIREBASE_*). The Firebase SDK
// is loaded on demand so it is not part of the normal page load.

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** True when the Firebase web config was provided at build time. */
export const ssoConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);

/** Thrown when the user closes the popup; not an error worth showing. */
export class SsoCancelled extends Error {}

/** Opens the Microsoft sign-in popup and resolves to a Firebase ID token. */
export async function microsoftIdToken(): Promise<string> {
  if (!ssoConfigured) throw new Error("Microsoft sign-in is not configured.");

  const [{ getApp, getApps, initializeApp }, { getAuth, OAuthProvider, signInWithPopup }] =
    await Promise.all([import("firebase/app"), import("firebase/auth")]);

  // Own app name: never collides with another Firebase app instance in the page.
  const app = getApps().find((a) => a.name === "wwle-sso")
    ? getApp("wwle-sso")
    : initializeApp(config, "wwle-sso");
  const auth = getAuth(app);

  const provider = new OAuthProvider("microsoft.com");
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const result = await signInWithPopup(auth, provider);
    return await result.user.getIdToken();
  } catch (e) {
    const code = (e as { code?: string })?.code ?? "";
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      throw new SsoCancelled();
    }
    if (code === "auth/popup-blocked") {
      throw new Error("The sign-in popup was blocked. Allow popups for this site and try again.");
    }
    if (code === "auth/unauthorized-domain") {
      throw new Error("This site is not yet authorized for Microsoft sign-in. Ask an administrator.");
    }
    throw new Error("Microsoft sign-in failed. Please try again.");
  } finally {
    // We only needed the token; do not leave a second login state in the browser.
    await auth.signOut().catch(() => undefined);
  }
}
