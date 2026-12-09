import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { initiativeUpdateSchema } from "./schema";

/** Generic message: never surface raw database errors to the browser. */
const SAVE_FAILED = "Could not save this initiative. Please try again.";
const CONFLICT =
  "This initiative was changed by someone else. Reload the page to see the latest version before saving.";
const SUBGROUP_FORBIDDEN = "Only site admins can change the subgroup.";

export const saveInitiative = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => initiativeUpdateSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, claims, userId } = context;
    const { slug, expectedUpdatedAt, ...content } = data;

    // The subgroup drives grouping and derived codes, so only admins may move an initiative.
    const { data: existing, error: existingError } = await supabase
      .from("initiatives")
      .select("subgroup")
      .eq("slug", slug)
      .maybeSingle();
    if (existingError) {
      console.error("[saveInitiative]", existingError);
      throw new Error(SAVE_FAILED);
    }
    if (!existing) {
      throw new Error(SAVE_FAILED);
    }
    if (existing.subgroup !== content.subgroup) {
      const { data: adminRole, error: roleError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId)
        .eq("role", "admin")
        .maybeSingle();
      if (roleError) {
        console.error("[saveInitiative]", roleError);
        throw new Error(SAVE_FAILED);
      }
      if (!adminRole) throw new Error(SUBGROUP_FORBIDDEN);
    }

    const { data: rows, error } = await supabase
      .from("initiatives")
      .update({
        subgroup: content.subgroup,
        title: content.title,
        leader: content.leader,
        overall_status: content.overallStatus,
        background: content.background,
        goal: content.goal,
        current_results: content.currentResults,
        methods: content.methods,
        next_actions: content.nextActions,
        kpis: content.kpis,
        updated_by: content.updatedBy || (claims.email as string | undefined) || "unknown",
      })
      .eq("slug", slug)
      .eq("updated_at", expectedUpdatedAt)
      .select("slug, updated_at, updated_by");

    if (error) {
      console.error("[saveInitiative]", error);
      throw new Error(SAVE_FAILED);
    }
    if (!rows || rows.length === 0) {
      throw new Error(CONFLICT);
    }

    return { slug: rows[0].slug, updatedAt: rows[0].updated_at, updatedBy: rows[0].updated_by };
  });
