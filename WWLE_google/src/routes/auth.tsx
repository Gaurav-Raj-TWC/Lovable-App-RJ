import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { currentUser, saveSession } from "@/integrations/firebase/client";
import { signIn, signInWithSso } from "@/lib/auth.functions";
import { loadSsoConfig, microsoftIdToken, SsoCancelled } from "@/integrations/firebase/ssoBrowser";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign In — Wonderful Way Level Enterprise (WW LE)" },
      { name: "description", content: "Sign in to update Wonderful Way Level Enterprise (WW LE) initiatives." },
    ],
  }),
  component: AuthPage,
});

function FullScreenLoader({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-background/95 backdrop-blur-sm"
    >
      <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm font-semibold tracking-wide text-muted-foreground">{label}</p>
    </div>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // The Microsoft button appears once Hosting's Firebase web config has loaded.
  const [ssoConfigured, setSsoConfigured] = useState(false);
  // True from a successful sign-in until the home page has taken over, and while
  // an existing session is being checked, so the form never lingers on screen.
  const [redirecting, setRedirecting] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    void loadSsoConfig().then((c) => setSsoConfigured(Boolean(c)));
  }, []);

  useEffect(() => {
    void currentUser()
      .then((user) => {
        if (user) {
          setRedirecting(true);
          navigate({ to: "/" });
        }
      })
      .finally(() => setChecking(false));
  }, [navigate]);

  const finishSignIn = (res: { token: string; exp: number; user: Parameters<typeof saveSession>[0]["user"] }) => {
    saveSession({ token: res.token, exp: res.exp, user: res.user });
    setRedirecting(true);
    navigate({ to: "/" });
  };

  const handleMicrosoft = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const idToken = await microsoftIdToken();
      const res = await signInWithSso({ data: { idToken } });
      finishSignIn(res);
    } catch (err) {
      if (err instanceof SsoCancelled) return;
      toast.error(err instanceof Error && err.message ? err.message : "Microsoft sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await signIn({ data: { name, password } });
      finishSignIn(res);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  if (redirecting || checking) {
    return <FullScreenLoader label={redirecting ? "Signing you in…" : "Loading…"} />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-hero-gradient px-6 py-6">
      <div className="w-full max-w-4xl">
        <div className="grid overflow-hidden rounded-xl border border-border bg-card shadow-elevated md:grid-cols-2">
          {/* Left: brand + Microsoft */}
          <div className="flex flex-col justify-center border-b border-border p-8 md:border-b-0 md:border-r">
            <BrandLogo variant="stacked" height={30} className="self-start" />
            <p className="kicker mt-8">Wonderful Way Level Enterprise (WW LE)</p>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-foreground">
              Sign in to continue
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {ssoConfigured
                ? "Use your Microsoft work account, or the access password you were given."
                : "Enter your name and the access password you were given."}
            </p>

            {ssoConfigured && (
              <button
                type="button"
                onClick={handleMicrosoft}
                disabled={busy}
                className="mt-6 flex w-full items-center justify-center gap-3 rounded-md border border-input bg-background px-4 py-2.5 text-sm font-bold text-foreground transition hover:bg-muted disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                ) : (
                  <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
                    <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                    <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                    <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                    <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
                  </svg>
                )}
                {busy ? "Please wait…" : "Sign in with Microsoft"}
              </button>
            )}
          </div>

          {/* Right: access password */}
          <div className="flex flex-col justify-center p-8">
            {ssoConfigured && (
              <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Access password
              </p>
            )}
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Your name
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
                  placeholder="First Last"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2.5 pr-10 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-accent disabled:opacity-60"
              >
                {busy ? "Please wait…" : "Sign In"}
              </button>
            </form>
            <p className="mt-4 text-center text-xs text-muted-foreground">
              Need the password? Ask an administrator.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
