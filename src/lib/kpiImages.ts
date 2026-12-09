import { supabase } from "@/integrations/supabase/client";
import { referencedPaths } from "@/lib/kpi-image-override";

export interface KpiImageRow {
  initiative_slug: string;
  kpi_id: string;
  original_url: string;
  stylized_url: string | null;
  selected: "original" | "stylized";
}

const BUCKET = "kpi-images";

function extractStoragePath(publicUrl: string): string | null {
  const marker = `/object/public/${BUCKET}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return publicUrl.slice(idx + marker.length);
}

/** Signed URL TTL for private KPI files (seconds). */
const SIGNED_URL_TTL = 60 * 60;

/**
 * Resolves a stored KPI file reference to a short-lived signed URL.
 * Non-storage URLs are returned unchanged.
 */
export async function signedKpiUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  const path = url.startsWith("http") ? extractStoragePath(url) : url;
  if (!path) return url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL);
  if (error || !data) {
    console.error("Failed to sign KPI image URL", error);
    return null;
  }
  return data.signedUrl;
}

export async function fetchKpiImage(slug: string, kpiId: string): Promise<KpiImageRow | null> {
  const { data, error } = await supabase
    .from("initiative_kpi_images")
    .select("*")
    .eq("initiative_slug", slug)
    .eq("kpi_id", kpiId)
    .maybeSingle();
  if (error) throw error;
  return (data as KpiImageRow | null) ?? null;
}

export async function fetchAllKpiImages(): Promise<KpiImageRow[]> {
  const { data, error } = await supabase.from("initiative_kpi_images").select("*");
  if (error) throw error;
  return (data ?? []) as KpiImageRow[];
}

export async function uploadKpiFile(
  slug: string,
  kpiId: string,
  kind: "original" | "stylized",
  file: Blob,
  extension: string,
): Promise<string> {
  const path = `${slug}/${kpiId}/${kind}-${Date.now()}.${extension}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type || undefined });
  if (error) throw error;
  return path;
}

export async function upsertKpiImage(row: KpiImageRow): Promise<KpiImageRow> {
  const { data, error } = await supabase
    .from("initiative_kpi_images")
    .upsert(row, { onConflict: "initiative_slug,kpi_id" })
    .select()
    .maybeSingle();
  if (error) throw error;
  return data as KpiImageRow;
}

/** Chart files referenced by any locked quarter; deleting them would break that quarter. */
async function fetchLockedKpiPaths(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("quarter_locks")
    .select("kpiImages:snapshot->kpiImages");
  if (error) throw error;
  return referencedPaths((data ?? []).map((r) => (r as { kpiImages: unknown }).kpiImages));
}

export async function deleteKpiImage(slug: string, kpiId: string, urls: string[]): Promise<void> {
  const candidates = urls
    .map((u) => (u.startsWith("http") ? extractStoragePath(u) : u))
    .filter((p): p is string => !!p);
  if (candidates.length > 0) {
    // If the check fails, keep the files rather than risk breaking a past quarter.
    const locked = await fetchLockedKpiPaths().catch(() => null);
    const paths = locked ? candidates.filter((p) => !locked.has(p)) : [];
    if (paths.length > 0) await supabase.storage.from(BUCKET).remove(paths);
  }
  const { error } = await supabase
    .from("initiative_kpi_images")
    .delete()
    .eq("initiative_slug", slug)
    .eq("kpi_id", kpiId);
  if (error) throw error;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(",");
  const mime = /data:(.*?);base64/.exec(meta)?.[1] ?? "image/png";
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
