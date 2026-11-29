import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const OWNER_USER_ID = Deno.env.get("OWNER_USER_ID") ?? "";
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN") ?? "";
const SITE_URL = Deno.env.get("SITE_URL") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_USER_ID || !ALLOWED_ORIGIN || !SITE_URL) {
    return json({ error: "Admin function environment is not configured." }, 503);
  }
  if (request.headers.get("origin") !== ALLOWED_ORIGIN) {
    return json({ error: "Origin is not allowed." }, 403);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Sign-in is required." }, 401);

  const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || callerData.user?.id !== OWNER_USER_ID) {
    return json({ error: "Only the configured owner can manage accounts." }, 403);
  }

  let body: { action?: string; userId?: string; email?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (body.action === "list") {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 100 });
    if (error) return json({ error: error.message }, 400);
    const users = (data.users ?? []).map((user) => ({
      id: user.id,
      email: user.email ?? "",
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at ?? null,
      banned_until: user.banned_until ?? null,
      email_confirmed_at: user.email_confirmed_at ?? null,
    }));
    return json({ users, pageSize: 100 });
  }

  if (body.action === "invite") {
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);
    if (email === "aeroudit@gmail.com") return json({ error: "The owner account cannot be invited again." }, 400);
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: SITE_URL,
    });
    if (error) return json({ error: error.message }, 400);
    return json({ invited: true, userId: data.user?.id ?? null });
  }

  const userId = String(body.userId ?? "").trim();
  if (!userId) return json({ error: "A user ID is required." }, 400);
  if (userId === OWNER_USER_ID) return json({ error: "The owner account cannot be suspended or deleted." }, 403);

  if (body.action === "ban") {
    const { data, error } = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    if (error) return json({ error: error.message }, 400);
    return json({ updated: true, userId: data.user.id, banned: true });
  }

  if (body.action === "unban") {
    const { data, error } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
    if (error) return json({ error: error.message }, 400);
    return json({ updated: true, userId: data.user.id, banned: false });
  }

  if (body.action === "delete") {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return json({ error: error.message }, 400);
    return json({ deleted: true, userId });
  }

  return json({ error: "Unknown action." }, 400);
});
