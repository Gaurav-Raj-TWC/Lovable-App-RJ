import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PILLAR_SUMMARY_PROMPT, parsePillarSummary } from "@/lib/pillar-summary-prompt";

const initiativeSchema = z.object({
  id: z.string().trim().min(1).max(64),
  code: z.string().max(32).default(""),
  title: z.string().max(300).default(""),
  subgroup: z.string().max(120).default(""),
  leader: z.string().max(120).default(""),
  status: z.enum(["on_track", "complete", "at_risk", "stopped"]),
  goal: z.string().max(1000).default(""),
  background: z.string().max(1000).default(""),
  currentResults: z.string().max(2000).default(""),
  flaggedRows: z.array(z.string().max(300)).max(10).default([]),
  nextActions: z.array(z.string().max(300)).max(10).default([]),
});

const bodySchema = z.object({
  pillar: z.string().trim().min(1).max(120),
  quarter: z.string().trim().max(40).default(""),
  initiatives: z.array(initiativeSchema).min(1).max(40),
});

/** Simple per-user in-process throttle: AI calls are metered. */
const lastCall = new Map<string, number>();
const MIN_INTERVAL_MS = 1_500;

export const Route = createFileRoute("/api/pillar-summary")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env.LOVABLE_API_KEY;
        const supabaseUrl = process.env.SUPABASE_URL;
        const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
        if (!key || !supabaseUrl || !publishableKey) {
          console.error("[pillar-summary] missing server configuration");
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

        const now = Date.now();
        if (now - (lastCall.get(userId) ?? 0) < MIN_INTERVAL_MS) {
          return new Response("Too many requests", { status: 429 });
        }
        lastCall.set(userId, now);

        let parsed: z.infer<typeof bodySchema>;
        try {
          parsed = bodySchema.parse(await request.json());
        } catch {
          return new Response("Invalid request body", { status: 400 });
        }

        const upstream = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "google/gemini-3.7-flash",
            messages: [
              { role: "system", content: PILLAR_SUMMARY_PROMPT },
              { role: "user", content: JSON.stringify(parsed) },
            ],
          }),
        });

        if (!upstream.ok) {
          const text = await upstream.text().catch(() => "");
          console.error("[pillar-summary] upstream error", upstream.status, text.slice(0, 500));
          const message =
            upstream.status === 429
              ? "AI service is rate limited. Try again shortly."
              : upstream.status === 402
                ? "AI credits exhausted."
                : "Could not generate the pillar summary.";
          return new Response(message, { status: upstream.status });
        }

        const payload = (await upstream.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const content = payload.choices?.[0]?.message?.content ?? "";
        try {
          const summary = parsePillarSummary(
            content,
            parsed.initiatives.map((i) => i.id),
          );
          return Response.json(summary);
        } catch (error) {
          console.error("[pillar-summary] parse failed", error);
          return new Response("Could not generate the pillar summary.", { status: 502 });
        }
      },
    },
  },
});
