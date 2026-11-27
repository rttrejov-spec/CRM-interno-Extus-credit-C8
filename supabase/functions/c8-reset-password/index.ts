const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (message: string, status: number) => Response.json({ message }, { status, headers: cors });
const privileged = {
  apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return reply("Método no permitido.", 405);
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ")) return reply("Inicia sesión.", 401);
    const headers = {
      apikey: anon, Authorization: authorization,
      "x-client-info": request.headers.get("x-client-info") ?? "", "Content-Type": "application/json",
    };
    const access = await fetch(url + "/rest/v1/rpc/c8_role", { method: "POST", headers, body: "{}" });
    if (!access.ok || await access.json() !== "admin") return reply("Se requiere el perfil Administrador.", 403);
    const { userId, password } = await request.json();
    if (typeof userId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId) ||
        typeof password !== "string" || password.length < 12 || new TextEncoder().encode(password).length > 72) {
      return reply("Revisa la cuenta y usa una contraseña de 12 caracteres a 72 bytes.", 400);
    }

    const identity = await fetch(url + "/auth/v1/user", { headers });
    if (!identity.ok) return reply("Inicia sesión nuevamente.", 401);
    if ((await identity.json()).id === userId) {
      return reply("Otro administrador debe restablecer tu contraseña.", 400);
    }

    const profileUrl = url + "/rest/v1/c8_profiles?" + new URLSearchParams({
      user_id: "eq." + userId, select: "user_id,must_change_password",
    });
    const profile = await fetch(profileUrl, { headers: privileged });
    if (!profile.ok || !(await profile.json()).length) return reply("No se encontró el perfil.", 404);

    const changed = await fetch(url + "/auth/v1/admin/users/" + userId, {
      method: "PUT", headers: privileged, body: JSON.stringify({ password }),
    });
    if (!changed.ok) return reply("Supabase rechazó la nueva contraseña.", 400);
    const activated = await fetch(profileUrl, {
      method: "PATCH", headers: { ...privileged, Prefer: "return=representation" },
      body: JSON.stringify({ must_change_password: false, password_changed_at: new Date().toISOString() }),
    });
    if (!activated.ok || !(await activated.json()).length) {
      return reply("La contraseña cambió, pero no se pudo confirmar el cierre de acceso previo al CRM. Repite el restablecimiento.", 503);
    }
    return reply("Contraseña actualizada.", 200);
  } catch {
    return reply("No se pudo confirmar el restablecimiento. Vuelve a intentarlo.", 503);
  }
});
