import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { currentUser, saveSession } from "@/integrations/firebase/client";
import { signIn, signInWithSso } from "@/lib/auth.functions";
import { loadSsoConfig, microsoftIdToken, SsoCancelled } from "@/integrations/firebase/ssoBrowser";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign In — TWC WW Tracker" },
      { name: "description", content: "Sign in to update TWC WW quarterly initiatives." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // The Microsoft button appears once Hosting's Firebase web config has loaded.
  const [ssoConfigured, setSsoConfigured] = useState(false);

  useEffect(() => {
    void loadSsoConfig().then((c) => setSsoConfigured(Boolean(c)));
  }, []);

  useEffect(() => {
    void currentUser().then((user) => {
      if (user) navigate({ to: "/" });
    });
  }, [navigate]);

  const handleMicrosoft = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const idToken = await microsoftIdToken();
      const res = await signInWithSso({ data: { idToken } });
      saveSession({ token: res.token, exp: res.exp, user: res.user });
      navigate({ to: "/" });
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
      saveSession({ token: res.token, exp: res.exp, user: res.user });
      navigate({ to: "/" });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-hero-gradient px-6 py-12">
      <div className="w-full max-w-md">
        <div className="flex justify-center">
          <BrandLogo variant="stacked" height={80} />
        </div>

        <div className="mt-10 rounded-xl border border-border bg-card p-8 shadow-elevated">
          <p className="kicker text-center">WW Quarterly Tracker</p>
          <h1 className="mt-2 text-center text-2xl font-black tracking-tight text-foreground">
            Sign in to continue
          </h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            {ssoConfigured
              ? "Sign in with your Microsoft work account, or use the access password you were given."
              : "Enter your name and the access password you were given."}
          </p>

          {ssoConfigured && (
            <>
              <button
                type="button"
                onClick={handleMicrosoft}
                disabled={busy}
                className="mt-8 flex w-full items-center justify-center gap-3 rounded-md border border-input bg-background px-4 py-2.5 text-sm font-bold text-foreground transition hover:bg-muted disabled:opacity-60"
              >
                <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
                  <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                  <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                  <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                  <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
                </svg>
                {busy ? "Please wait…" : "Sign in with Microsoft"}
              </button>
              <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-wider text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                or use the access password
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          <form className={ssoConfigured ? "space-y-4" : "mt-8 space-y-4"} onSubmit={handleSubmit}>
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

          <p className="mt-6 text-center text-xs text-muted-foreground">
            Need the password? Ask an administrator.
          </p>
        </div>
      </div>
    </div>
  );
}
