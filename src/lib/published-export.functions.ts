import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { failSafely } from "@/lib/serverErrors";
import type { IntakeDraft } from "@/lib/initiativeIntake";

const BUCKET = "initiative-intake";
const SIGNED_URL_TTL = 120;

export interface PublishedSnapshotDraft {
  draft: IntakeDraft;
  sourcePaths: string[];
}

export interface PublishedExportBundle {
  targetYear: number;
  publishedAt: string;
  drafts: PublishedSnapshotDraft[];
  /** Storage path -> short-lived signed URL (null when the file is gone). */
  signedUrls: Record<string, string | null>;
}

/**
 * Latest Builder publish, readable by every member. RLS on the snapshot table
 * confirms membership before the private intake pictures are signed.
 */
export const getPublishedExportBundle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PublishedExportBundle | null> => {
    const { data, error } = await context.supabase
      .from("published_template_snapshots")
      .select("target_year, published_at, drafts")
      .order("target_year", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) failSafely("publishedExport", error);
    if (!data) return null;

    const drafts = (data.drafts ?? []) as unknown as PublishedSnapshotDraft[];
    const paths = new Set<string>();
    for (const d of drafts) {
      d.sourcePaths.forEach((p) => paths.add(p));
      if (d.draft.pillarKpiSnip?.sourcePath) paths.add(d.draft.pillarKpiSnip.sourcePath);
    }

    const signedUrls: Record<string, string | null> = {};
    if (paths.size > 0) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const list = [...paths];
      const { data: signed } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrls(list, SIGNED_URL_TTL);
      list.forEach((p) => (signedUrls[p] = null));
      for (const s of signed ?? []) {
        if (s.path && s.signedUrl && !s.error) signedUrls[s.path] = s.signedUrl;
      }
    }

    return {
      targetYear: data.target_year,
      publishedAt: data.published_at,
      drafts,
      signedUrls,
    };
  });

/** Paths frozen in any published copy; the Builder must never delete them. */
export const listPublishedSourcePaths = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<string[]> => {
    const { data, error } = await context.supabase
      .from("published_template_snapshots")
      .select("source_paths");
    if (error) failSafely("publishedExport", error);
    return [...new Set((data ?? []).flatMap((r) => r.source_paths ?? []))];
  });
