import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { failSafely } from "@/lib/serverErrors";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { validatePassword } from "@/lib/passwordPolicy";
import { z } from "zod";

const emailSchema = z.string().trim().toLowerCase().email().max(254);
const passwordSchema = z.string().min(8).max(200);
const userIdSchema = z.string().uuid();

const EMAIL_DOMAIN_RE = /@wonderful\.com$/i;

async function assertAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) failSafely("adminUsers", error);
  if (!data) throw new Error("Forbidden: admin role required.");
}

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 200 });
    if (error) failSafely("adminUsers", error);
    const { data: roles, error: rolesErr } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role")
      .eq("role", "admin");
    if (rolesErr) failSafely("adminUsers", rolesErr);
    const adminIds = new Set((roles ?? []).map((r) => r.user_id));
    return data.users
      .map((u) => ({
        id: u.id,
        email: u.email ?? "",
        createdAt: u.created_at,
        isAdmin: adminIds.has(u.id),
      }))
      .sort((a, b) => a.email.localeCompare(b.email));
  });

export const createUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ email: emailSchema, password: passwordSchema, makeAdmin: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const email = data.email.trim().toLowerCase();
    if (!EMAIL_DOMAIN_RE.test(email)) {
      throw new Error("Email must be a @wonderful.com address.");
    }
    const pwErr = validatePassword(data.password);
    if (pwErr) throw new Error(`Password requirement not met: ${pwErr}.`);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
    });
    if (error) failSafely("adminUsers", error);
    const newId = created.user?.id;
    if (!newId) throw new Error("User was not created.");
    const { error: roleErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: newId, role: data.makeAdmin ? "admin" : "user" });
    if (roleErr) failSafely("adminUsers", roleErr);
    return { id: newId, email };
  });

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ userId: userIdSchema, newPassword: passwordSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const pwErr = validatePassword(data.newPassword);
    if (pwErr) throw new Error(`Password requirement not met: ${pwErr}.`);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      password: data.newPassword,
    });
    if (error) failSafely("adminUsers", error);
    return { ok: true };
  });

export const setUserAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ userId: userIdSchema, isAdmin: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.isAdmin) {
      const { error } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: data.userId, role: "admin" }, { onConflict: "user_id,role" });
      if (error) failSafely("adminUsers", error);
    } else {
      const { data: admins, error: countErr } = await supabaseAdmin
        .from("user_roles")
        .select("user_id")
        .eq("role", "admin");
      if (countErr) failSafely("adminUsers", countErr);
      if ((admins ?? []).length <= 1 && (admins ?? []).some((a) => a.user_id === data.userId)) {
        throw new Error("Cannot remove the last admin.");
      }
      const { error } = await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", data.userId)
        .eq("role", "admin");
      if (error) failSafely("adminUsers", error);
    }
    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: userIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.userId === context.userId) {
      throw new Error("You cannot delete your own account.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: admins, error: countErr } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin");
    if (countErr) failSafely("adminUsers", countErr);
    if ((admins ?? []).length <= 1 && (admins ?? []).some((a) => a.user_id === data.userId)) {
      throw new Error("Cannot delete the last admin.");
    }
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) failSafely("adminUsers", error);
    return { ok: true };
  });
