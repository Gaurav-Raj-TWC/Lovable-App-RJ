import type { SlideTimerStyle } from "@/lib/slide-timer";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { PasswordField } from "@/components/PasswordField";
import { validatePassword } from "@/lib/passwordPolicy";
import {
  listUsers,
  createUser,
  resetUserPassword,
  setUserAdmin,
  deleteUser,
} from "@/lib/adminUsers.functions";
import { listArchivedQuarters, getArchivedQuarter } from "@/lib/archive.functions";
import { ArchiveReviewDialog } from "@/components/archive/ArchiveReviewDialog";
import type { KpiImageRow } from "@/lib/kpiImages";
import { snapshotEntriesToRows } from "@/lib/kpi-image-override";
import type { Initiative } from "@/lib/initiatives/model";
import {
  revertToQuarter,
  listQuarterDrafts,
  restoreQuarterDraft,
} from "@/lib/revertQuarter.functions";
import { RevertQuarterDialog, type RevertTarget } from "@/components/admin/RevertQuarterDialog";
import { lockAndAdvanceQuarter } from "@/lib/lockQuarter.functions";
import { exportSlidesToPdf } from "@/lib/exportSlidesPdf";
import { fetchInitiatives } from "@/lib/initiatives/service";
import { useAppState, formatQuarter, setIncludePillarScorecards, setSlideTimerSettings } from "@/lib/appState";
import { Switch } from "@/components/ui/switch";
import { cleanupKpiImageBorders, type CleanupProgress } from "@/lib/kpiImageCleanup";
import { Eraser, Loader2, Lock } from "lucide-react";


export const Route = createFileRoute("/_authenticated/admin/users")({
  head: () => ({
    meta: [{ title: "Manage Users — TWC WW Tracker" }],
  }),
  component: AdminUsersPage,
});

function AdminUsersPage() {
  const { user, isAdmin, loading } = useCurrentUser();
  const qc = useQueryClient();
  const listFn = useServerFn(listUsers);
  const createFn = useServerFn(createUser);
  const resetFn = useServerFn(resetUserPassword);
  const roleFn = useServerFn(setUserAdmin);
  const deleteFn = useServerFn(deleteUser);
  const archiveListFn = useServerFn(listArchivedQuarters);
  const revertFn = useServerFn(revertToQuarter);
  const draftsListFn = useServerFn(listQuarterDrafts);
  const draftRestoreFn = useServerFn(restoreQuarterDraft);
  const lockFn = useServerFn(lockAndAdvanceQuarter);
  const { data: appState } = useAppState();
  const [lockProgress, setLockProgress] = useState<{ current: number; total: number } | null>(null);
  const [locking, setLocking] = useState(false);
  const [cleaningImages, setCleaningImages] = useState(false);
  const [cleanProgress, setCleanProgress] = useState<CleanupProgress | null>(null);

  const nextQuarterNum = appState
    ? appState.currentQuarter === 4
      ? 1
      : appState.currentQuarter + 1
    : null;
  const nextYearNum = appState
    ? appState.currentQuarter === 4
      ? appState.currentYear + 1
      : appState.currentYear
    : null;

  const handleLockAndAdvance = async () => {
    if (!appState || locking) return;
    const currentLabel = `Q${appState.currentQuarter} ${appState.currentYear}`;
    const confirmed = window.confirm(
      `This will export ${currentLabel} as a PDF for the archive, then advance the app to Q${nextQuarterNum} ${nextYearNum}. Continue?`,
    );
    if (!confirmed) return;
    setLocking(true);
    setLockProgress({ current: 0, total: 0 });
    try {
      // Lock first: if the server rejects it, abort before producing a PDF that
      // would imply the quarter advanced.
      const initiatives = await fetchInitiatives();
      const result = await lockFn({ data: { initiatives } });
      await exportSlidesToPdf({
        quarter: appState.currentQuarter,
        year: appState.currentYear,
        initiatives,
        onProgress: (p) => setLockProgress(p),
      });
      await qc.invalidateQueries({ queryKey: ["app_state"] });
      await qc.invalidateQueries({ queryKey: ["archived_quarters"] });
      toast.success(`Quarter locked. Now on Q${result.currentQuarter} ${result.currentYear}.`);
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to lock quarter");
    } finally {
      setLockProgress(null);
      setLocking(false);
    }
  };

  const archiveQuery = useQuery({
    queryKey: ["archived_quarters"],
    queryFn: () => archiveListFn(),
    enabled: isAdmin,
  });

  const draftsQuery = useQuery({
    queryKey: ["quarter_drafts"],
    queryFn: () => draftsListFn(),
    enabled: isAdmin,
  });

  const [revertTarget, setRevertTarget] = useState<RevertTarget | null>(null);

  // Reading a prior year's saved data, in the same slides the presenter view uses.
  const archiveGetFn = useServerFn(getArchivedQuarter);
  const [archiveViewId, setArchiveViewId] = useState<string | null>(null);
  const [archiveReview, setArchiveReview] = useState<{
    quarter: number;
    year: number;
    initiatives: Initiative[];
    kpiImages: KpiImageRow[] | null;
  } | null>(null);

  const openArchiveReview = async (id: string, quarter: number, year: number) => {
    setArchiveViewId(id);
    try {
      const result = await archiveGetFn({ data: { id } });
      const snap = result.snapshot as { initiatives?: unknown; kpiImages?: unknown } | null;
      const initiatives = (snap?.initiatives ?? []) as Initiative[];
      if (!Array.isArray(initiatives) || initiatives.length === 0) {
        toast.error("No saved data available for this quarter.");
        return;
      }
      setArchiveReview({ quarter, year, initiatives, kpiImages: snapshotEntriesToRows(snap?.kpiImages) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load the archived quarter");
    } finally {
      setArchiveViewId(null);
    }
  };

  const invalidateQuarterData = () => {
    qc.invalidateQueries({ queryKey: ["app_state"] });
    qc.invalidateQueries({ queryKey: ["archived_quarters"] });
    qc.invalidateQueries({ queryKey: ["quarter_drafts"] });
    qc.invalidateQueries({ queryKey: ["initiatives"] });
    qc.invalidateQueries({ queryKey: ["kpi_images"] });
  };

  const revertMut = useMutation({
    mutationFn: (v: { target: RevertTarget; confirmQuarterLabel: string }) =>
      v.target.source === "archive"
        ? revertFn({
            data: {
              id: v.target.id,
              confirm: true as const,
              confirmQuarterLabel: v.confirmQuarterLabel,
            },
          })
        : draftRestoreFn({
            data: {
              id: v.target.id,
              confirm: true as const,
              confirmQuarterLabel: v.confirmQuarterLabel,
            },
          }),
    onSuccess: (res) => {
      setRevertTarget(null);
      toast.success(
        `Restored Q${res.currentQuarter} ${res.currentYear} — ${res.restoredCount} initiatives rewritten, ${res.removedCount} removed.`,
      );
      invalidateQuarterData();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to revert quarter"),
  });

  const usersQuery = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => listFn(),
    enabled: isAdmin,
  });

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [makeAdmin, setMakeAdmin] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin", "users"] });

  const createMut = useMutation({
    mutationFn: (v: { email: string; password: string; makeAdmin: boolean }) =>
      createFn({ data: v }),
    onSuccess: () => {
      toast.success("User created. Share the password with them directly.");
      setEmail("");
      setPassword("");
      setMakeAdmin(false);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to create user"),
  });

  const resetMut = useMutation({
    mutationFn: (v: { userId: string; newPassword: string }) => resetFn({ data: v }),
    onSuccess: () => toast.success("Password reset. Share it with the user directly."),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to reset password"),
  });

  const roleMut = useMutation({
    mutationFn: (v: { userId: string; isAdmin: boolean }) => roleFn({ data: v }),
    onSuccess: () => {
      toast.success("Role updated.");
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to update role"),
  });

  const deleteMut = useMutation({
    mutationFn: (v: { userId: string }) => deleteFn({ data: v }),
    onSuccess: () => {
      toast.success("User deleted.");
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to delete user"),
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
        <p className="mx-auto max-w-[1000px] px-6 py-12 text-muted-foreground">Loading…</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
        <div className="mx-auto max-w-[1000px] px-6 py-12">
          <h1 className="text-2xl font-black tracking-tight">Forbidden</h1>
          <p className="mt-2 text-muted-foreground">
            You need administrator access to manage users.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <div className="mx-auto max-w-[1000px] px-6 py-10">
        <p className="kicker">Admin</p>
        <h1 className="mt-1 text-3xl font-black tracking-tight">Manage Users</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Only administrators can create accounts. Passwords are set here and shared with users
          directly — no emails are sent.
        </p>

        <section className="mt-8 rounded-xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-lg font-bold">Create user</h2>
          <form
            className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_auto_auto] md:items-start"
            onSubmit={(e) => {
              e.preventDefault();
              const pwErr = validatePassword(password);
              if (pwErr) {
                toast.error(`Password requirement not met: ${pwErr}.`);
                return;
              }
              createMut.mutate({ email, password, makeAdmin });
            }}
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@wonderful.com"
              className="rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
            />
            <PasswordField
              value={password}
              onChange={setPassword}
              placeholder="Initial password"
              required
            />
            <label className="flex items-center gap-2 pt-2 text-sm font-semibold text-muted-foreground">
              <input
                type="checkbox"
                checked={makeAdmin}
                onChange={(e) => setMakeAdmin(e.target.checked)}
              />
              Admin
            </label>
            <button
              type="submit"
              disabled={createMut.isPending}
              className="h-fit rounded-md bg-primary px-4 py-2 text-sm font-bold text-primary-foreground transition hover:bg-accent disabled:opacity-60"
            >
              {createMut.isPending ? "Creating…" : "Create"}
            </button>
          </form>
        </section>

        <PresentationSettingsCard
          include={appState?.includePillarScorecards ?? true}
          timerEnabled={appState?.slideTimerEnabled ?? false}
          timerStyle={appState?.slideTimerStyle ?? "timer"}
          onChanged={() => qc.invalidateQueries({ queryKey: ["app_state"] })}
        />



        <section className="mt-8 rounded-xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div>
              <h2 className="text-lg font-bold">Quarter management</h2>
              <p className="text-xs text-muted-foreground">
                Current quarter:{" "}
                <span className="font-semibold text-foreground">
                  {formatQuarter(appState) || "—"}
                </span>
              </p>
            </div>
            {nextQuarterNum && (
              <button
                type="button"
                onClick={handleLockAndAdvance}
                disabled={locking}
                title="Export the current quarter and advance to the next"
                className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-bold text-primary-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                {locking ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    {lockProgress && lockProgress.total > 0
                      ? `Exporting ${lockProgress.current}/${lockProgress.total}…`
                      : "Preparing…"}
                  </>
                ) : (
                  <>
                    <Lock size={14} />
                    Lock &amp; Advance to Q{nextQuarterNum} {nextYearNum}
                  </>
                )}
              </button>
            )}
          </div>
          {archiveQuery.isLoading ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Loading archive…</p>
          ) : archiveQuery.error ? (
            <p className="px-6 py-6 text-sm text-destructive">
              {(archiveQuery.error as Error).message}
            </p>
          ) : (archiveQuery.data?.length ?? 0) === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">
              No previous quarters have been locked yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {archiveQuery.data?.map((row) => {
                const isCurrentOrNewer =
                  !!appState &&
                  (row.year > appState.currentYear ||
                    (row.year === appState.currentYear && row.quarter >= appState.currentQuarter));
                return (
                  <li key={row.id} className="flex items-center justify-between px-6 py-4">
                    <div>
                      <div className="font-semibold">
                        Q{row.quarter} {row.year}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Locked {new Date(row.lockedAt).toLocaleDateString()}{" "}
                        {new Date(row.lockedAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!row.hasSnapshot || archiveViewId === row.id}
                        onClick={() => void openArchiveReview(row.id, row.quarter, row.year)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {archiveViewId === row.id && <Loader2 size={12} className="animate-spin" />}
                        View all data
                      </button>
                      <button
                        type="button"
                        disabled={isCurrentOrNewer || revertMut.isPending}
                        onClick={() =>
                          setRevertTarget({
                            id: row.id,
                            quarter: row.quarter,
                            year: row.year,
                            source: "archive",
                          })
                        }
                        className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Revert to this quarter
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="mt-8 rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-4">
            <h2 className="text-lg font-bold">Saved states (undo a revert)</h2>
            <p className="text-xs text-muted-foreground">
              Each revert first saves everything that was live at that moment. Restore one to get
              those edits back.
            </p>
          </div>
          {draftsQuery.isLoading ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Loading saved states…</p>
          ) : (draftsQuery.data?.length ?? 0) === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">No saved states yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {draftsQuery.data?.map((d) => (
                <li key={d.id} className="flex items-center justify-between px-6 py-4">
                  <div>
                    <div className="font-semibold">
                      Q{d.quarter} {d.year}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Saved {new Date(d.createdAt).toLocaleString()} · {d.initiativesCount}{" "}
                      initiatives
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={revertMut.isPending}
                    onClick={() =>
                      setRevertTarget({
                        id: d.id,
                        quarter: d.quarter,
                        year: d.year,
                        source: "draft",
                        initiativesCount: d.initiativesCount,
                        hasImages: d.hasImages,
                      })
                    }
                    className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Restore this state
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <RevertQuarterDialog
          target={revertTarget}
          currentLabel={formatQuarter(appState) || "the current quarter"}
          pending={revertMut.isPending}
          onCancel={() => setRevertTarget(null)}
          onConfirm={(target, confirmQuarterLabel) =>
            revertMut.mutate({ target, confirmQuarterLabel })
          }
        />

        {archiveReview && (
          <ArchiveReviewDialog
            open
            onOpenChange={(open) => !open && setArchiveReview(null)}
            quarter={archiveReview.quarter}
            year={archiveReview.year}
            initiatives={archiveReview.initiatives}
            kpiImages={archiveReview.kpiImages}
          />
        )}



        <section className="mt-8 rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-4">
            <h2 className="text-lg font-bold">Clean up KPI chart borders</h2>
            <p className="text-xs text-muted-foreground">
              Trims white padding and leftover chart frame lines from every uploaded KPI image, so
              slides no longer show a chopped-up border. Images that need no change are left alone.
            </p>
          </div>
          <div className="flex items-center gap-3 px-6 py-4">
            <button
              type="button"
              disabled={cleaningImages}
              onClick={() => {
                if (
                  !window.confirm(
                    "This rewrites the stored KPI chart images for every initiative. Continue?",
                  )
                )
                  return;
                setCleaningImages(true);
                setCleanProgress(null);
                void cleanupKpiImageBorders((p) => setCleanProgress(p))
                  .then((r) => {
                    toast.success(
                      `Cleaned ${r.cleaned} of ${r.scanned} chart images${r.failed ? ` · ${r.failed} failed` : ""}.`,
                    );
                  })
                  .catch((e: unknown) => {
                    toast.error(e instanceof Error ? e.message : "Cleanup failed");
                  })
                  .finally(() => {
                    setCleaningImages(false);
                    setCleanProgress(null);
                  });
              }}
              className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cleaningImages ? <Loader2 className="animate-spin" size={12} /> : <Eraser size={12} />}
              {cleaningImages ? "Cleaning…" : "Clean chart borders"}
            </button>
            {cleanProgress && (
              <span className="text-xs text-muted-foreground">
                {cleanProgress.current} / {cleanProgress.total}
              </span>
            )}
          </div>
        </section>

        <section className="mt-8 rounded-xl border border-border bg-card shadow-sm">

          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <h2 className="text-lg font-bold">All users</h2>
            <span className="text-xs text-muted-foreground">
              {usersQuery.data?.length ?? 0} total
            </span>
          </div>
          {usersQuery.isLoading ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Loading users…</p>
          ) : usersQuery.error ? (
            <p className="px-6 py-6 text-sm text-destructive">
              {(usersQuery.error as Error).message}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {usersQuery.data?.map((u) => (
                <UserRow
                  key={u.id}
                  user={u}
                  isSelf={u.id === user?.id}
                  onResetPassword={(newPassword) => resetMut.mutate({ userId: u.id, newPassword })}
                  onToggleAdmin={() => roleMut.mutate({ userId: u.id, isAdmin: !u.isAdmin })}
                  onDelete={() => {
                    if (confirm(`Delete ${u.email}? This cannot be undone.`)) {
                      deleteMut.mutate({ userId: u.id });
                    }
                  }}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function UserRow({
  user,
  isSelf,
  onResetPassword,
  onToggleAdmin,
  onDelete,
}: {
  user: { id: string; email: string; createdAt: string; isAdmin: boolean };
  isSelf: boolean;
  onResetPassword: (newPassword: string) => void;
  onToggleAdmin: () => void;
  onDelete: () => void;
}) {
  const [resetting, setResetting] = useState(false);
  const [pw, setPw] = useState("");

  return (
    <li className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-center md:justify-between">
      <div>
        <div className="flex items-center gap-2">
          <span className="font-semibold">{user.email}</span>
          {user.isAdmin && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
              Admin
            </span>
          )}
          {isSelf && (
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
              You
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Created {new Date(user.createdAt).toLocaleDateString()}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {resetting ? (
          <form
            className="flex items-start gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const pwErr = validatePassword(pw);
              if (pwErr) {
                toast.error(`Password requirement not met: ${pwErr}.`);
                return;
              }
              onResetPassword(pw);
              setPw("");
              setResetting(false);
            }}
          >
            <PasswordField
              value={pw}
              onChange={setPw}
              placeholder="New password"
              autoFocus
              className="w-64"
            />
            <button
              type="submit"
              className="rounded-md bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setResetting(false);
                setPw("");
              }}
              className="rounded-md border border-border px-3 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setResetting(true)}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
            >
              Reset password
            </button>
            <button
              type="button"
              onClick={onToggleAdmin}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
            >
              {user.isAdmin ? "Remove admin" : "Make admin"}
            </button>
            {!isSelf && (
              <button
                type="button"
                onClick={onDelete}
                className="rounded-md border border-destructive/40 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
              >
                Delete
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function PresentationSettingsCard({
  include,
  timerEnabled,
  timerStyle,
  onChanged,
}: {
  include: boolean;
  timerEnabled: boolean;
  timerStyle: SlideTimerStyle;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const saveTimer = async (settings: { enabled?: boolean; style?: SlideTimerStyle }) => {
    setSaving(true);
    try {
      await setSlideTimerSettings(settings);
      onChanged();
      toast.success("Slide timer setting saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the setting");
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (next: boolean) => {
    setSaving(true);
    try {
      await setIncludePillarScorecards(next);
      onChanged();
      toast.success(next ? "Pillar Scorecard slides turned on" : "Pillar Scorecard slides skipped");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the setting");
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="mt-8 rounded-xl border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-4 px-6 py-4">
        <div>
          <h2 className="text-lg font-bold">Presentation settings</h2>
          <p className="text-xs text-muted-foreground">
            Include the Pillar Scorecard slide after each pillar divider in Present mode and the PDF export.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          Include Pillar Scorecards
          <Switch checked={include} disabled={saving} onCheckedChange={(v) => void toggle(v)} />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border px-6 py-4">
        <p className="text-xs text-muted-foreground">
          Show a timer at the bottom right of each slide in Present mode: green under 2 minutes,
          orange in the third minute, red from 3 minutes.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {timerEnabled && (
            <div className="flex overflow-hidden rounded-md border border-border text-xs font-semibold">
              {(["timer", "light"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={saving}
                  onClick={() => void saveTimer({ style: opt })}
                  className={`px-3 py-1.5 transition ${
                    timerStyle === opt
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  {opt === "timer" ? "Timer" : "Light"}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm font-semibold">
            Show slide timer
            <Switch
              checked={timerEnabled}
              disabled={saving}
              onCheckedChange={(v) => void saveTimer({ enabled: v })}
            />
          </label>
        </div>
      </div>
    </section>
  );
}
