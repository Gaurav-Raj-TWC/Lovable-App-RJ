import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { INTAKE_PROMPT, parseIntakeResponse } from "@/lib/initiative-intake-prompt";

const bodySchema = z.object({
  /** Storage paths inside the private initiative-intake bucket. */
  imagePaths: z.array(z.string().trim().min(1).max(2048)).min(1).max(6),
  /** Optional follow-up instruction, e.g. "re-read the Methods column". */
  hint: z.string().trim().max(500).optional(),
});

const BUCKET = "initiative-intake";
const PATH_RE = /^[A-Za-z0-9._/-]+\.(png|jpg|jpeg|webp)$/;

/** Per-user in-process throttle: these AI calls are metered. */
const lastCall = new Map<string, number>();
const MIN_INTERVAL_MS = 4_000;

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

export const Route = createFileRoute("/api/initiative-intake/extract")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env.LOVABLE_API_KEY;
        const supabaseUrl = process.env.SUPABASE_URL;
        const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
        if (!key || !supabaseUrl || !publishableKey) {
          console.error("[initiative-intake/extract] missing server configuration");
          return new Response("Service unavailable", { status: 500 });
        }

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

        // Admin-only: this page creates next year's initiatives.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: adminRole, error: roleError } = await supabaseAdmin
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .eq("role", "admin")
          .maybeSingle();
        if (roleError) {
          console.error("[initiative-intake/extract] role lookup failed", roleError);
          return new Response("Service unavailable", { status: 500 });
        }
        if (!adminRole) return new Response("Forbidden", { status: 403 });

        const now = Date.now();
        const previous = lastCall.get(userId) ?? 0;
        if (now - previous < MIN_INTERVAL_MS) {
          return new Response("Too many requests", { status: 429 });
        }
        lastCall.set(userId, now);

        let parsedBody: z.infer<typeof bodySchema>;
        try {
          parsedBody = bodySchema.parse(await request.json());
        } catch {
          return new Response("Invalid request body", { status: 400 });
        }

        // SSRF guard: only files inside our own private bucket may be sent upstream.
        const paths: string[] = [];
        for (const raw of parsedBody.imagePaths) {
          const path = toStoragePath(raw);
          if (!path) return new Response("Invalid image reference", { status: 400 });
          paths.push(path);
        }

        const signedUrls: string[] = [];
        for (const path of paths) {
          const { data: signed, error: signError } = await supabaseAdmin.storage
            .from(BUCKET)
            .createSignedUrl(path, 300);
          if (signError || !signed?.signedUrl) {
            console.error("[initiative-intake/extract] sign failed", signError);
            return new Response("Image not found", { status: 404 });
          }
          signedUrls.push(signed.signedUrl);
        }

        const promptText = parsedBody.hint
          ? `${INTAKE_PROMPT}\n\nAdditional instruction from the reviewer: ${parsedBody.hint}`
          : INTAKE_PROMPT;

        const upstream = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "google/gemini-3.1-pro-preview",
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: promptText },
                  ...signedUrls.map((url) => ({
                    type: "image_url" as const,
                    image_url: { url },
                  })),
                ],
              },
            ],
          }),
        });

        if (!upstream.ok) {
          const text = await upstream.text().catch(() => "");
          console.error(
            "[initiative-intake/extract] upstream error",
            upstream.status,
            text.slice(0, 500),
          );
          const message =
            upstream.status === 429
              ? "AI service is rate limited. Try again shortly."
              : upstream.status === 402
                ? "AI credits exhausted."
                : "Could not read these images. Try a clearer photo.";
          return new Response(message, { status: upstream.status });
        }

        const payload = (await upstream.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const content = payload.choices?.[0]?.message?.content ?? "";
        const result = parseIntakeResponse(content);
        if (!result) {
          console.error(
            "[initiative-intake/extract] unparseable model output",
            content.slice(0, 500),
          );
          return new Response("The AI response could not be read. Try again.", { status: 502 });
        }

        return Response.json(result);
      },
    },
  },
});
