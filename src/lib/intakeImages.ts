import { supabase } from "@/integrations/supabase/client";

const BUCKET = "initiative-intake";
const SIGNED_URL_TTL = 60 * 60;

export const ACCEPTED_INTAKE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export function extensionFor(file: File): string | null {
  if (file.type === "image/png") return "png";
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/webp") return "webp";
  return null;
}

/** Uploads one intake image and returns its storage path. */
export async function uploadIntakeFile(userId: string, file: File): Promise<string> {
  const extension = extensionFor(file);
  if (!extension) throw new Error("Only PNG, JPG or WebP images can be uploaded.");
  const path = `intake/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw error;
  return path;
}

export async function signedIntakeUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL);
  if (error || !data) {
    console.error("Failed to sign intake image URL", error);
    return null;
  }
  return data.signedUrl;
}

export async function deleteIntakeFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) console.error("Failed to remove intake files", error);
}
