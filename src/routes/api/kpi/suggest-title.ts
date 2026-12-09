import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { KPI_TITLE_PROMPT, normalizeSuggestedTitle } from "@/lib/kpi-title-prompt";

const bodySchema = z.object({
  /** Storage path inside the private kpi-images bucket, or a legacy public URL to it. */
  imageUrl: z.string().trim().min(1).max(2048),
});

const BUCKET = "kpi-images";
const PATH_RE = /^[A-Za-z0-9._/-]+\.(png|jpg|jpeg|webp)$/;

/** Simple per-user in-process throttle: AI calls are metered. */
const lastCall = new Map<string, number>();
const MIN_INTERVAL_MS = 3_000;

function toStoragePath(input: string): string | null {
  let candidate = input;
  if (input.startsWith("http")) {
    const marker = `/object/public/${BUCKET}/`;
    const signedMarker = `/object/sign/${BUCKET}/`;
    const idx = input.indexOf(marker);
    const sidx = input.indexOf(signedMarker);
    if (idx !== -1) candidate = input.slice(idx + marker.length);
    else if (sidx !== -1) candidate = input.slice(sidx + signedMarker.length).split("?")[0];
    else return null;
  }
  candidate = decodeURIComponent(candidate);
  if (candidate.includes("..") || candidate.startsWith("/")) return null;
  return PATH_RE.test(candidate) ? candidate : null;
}

/** Extracts the title from the model's text output, tolerating fenced or prose-wrapped JSON. */
function parseTitle(content: string): string | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed: unknown = JSON.parse(match[0]);
      if (parsed && typeof parsed === "object" && "title" in parsed) {
        return normalizeSuggestedTitle((parsed as { title: unknown }).title);
      }
    } catch {
      // fall through to the raw-text path below
    }
  }
  return normalizeSuggestedTitle(content);
}

export const Route = createFileRoute("/api/kpi/suggest-title")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env.LOVABLE_API_KEY;
        const supabaseUrl = process.env.SUPABASE_URL;
        const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
        if (!key || !supabaseUrl || !publishableKey) {
          console.error("[kpi/suggest-title] missing server configuration");
          return new Response("Service unavailable", { status: 500 });
        }

        // Authenticate the caller — this endpoint spends AI credits.
        const authHeader = request.headers.get("authorization") ?? "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
        if (!token || token.split(".").length !== 3) {
          return new Response("Unauthorized", { status: 401 });
        }
        const { createClient } = await import("@supabase/supabase-js");
        const authClient = createClient(supabaseUrl, publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
        });
        const { data: claimsData, error: claimsError } = await authClient.auth.getClaims(token);
        const userId = claimsData?.claims?.sub;
        if (claimsError || !userId) {
          return new Response("Unauthorized", { status: 401 });
        }

        const now = Date.now();
        const previous = lastCall.get(userId) ?? 0;
        if (now - previous < MIN_INTERVAL_MS) {
          return new Response("Too many requests", { status: 429 });
        }
        lastCall.set(userId, now);

        let parsed: z.infer<typeof bodySchema>;
        try {
          parsed = bodySchema.parse(await request.json());
        } catch {
          return new Response("Invalid request body", { status: 400 });
        }

        // SSRF guard: only files inside our own private bucket may be sent upstream.
        const path = toStoragePath(parsed.imageUrl);
        if (!path) return new Response("Invalid image reference", { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: signed, error: signError } = await supabaseAdmin.storage
          .from(BUCKET)
          .createSignedUrl(path, 300);
        if (signError || !signed?.signedUrl) {
          console.error("[kpi/suggest-title] sign failed", signError);
          return new Response("Image not found", { status: 404 });
        }

        const upstream = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "google/gemini-3.7-flash",
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: KPI_TITLE_PROMPT },
                  { type: "image_url", image_url: { url: signed.signedUrl } },
                ],
              },
            ],
          }),
        });

        if (!upstream.ok) {
          const text = await upstream.text().catch(() => "");
          console.error("[kpi/suggest-title] upstream error", upstream.status, text.slice(0, 500));
          const message =
            upstream.status === 429
              ? "AI service is rate limited. Try again shortly."
              : upstream.status === 402
                ? "AI credits exhausted."
                : "Could not read a title from this chart.";
          return new Response(message, { status: upstream.status });
        }

        const payload = (await upstream.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const content = payload.choices?.[0]?.message?.content ?? "";
        const title = parseTitle(content);

        return Response.json({ title });
      },
    },
  },
});
