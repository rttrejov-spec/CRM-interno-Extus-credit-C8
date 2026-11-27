const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { ...cors, "Cache-Control": "no-store" },
});
const privileged = {
  apikey: service, Authorization: "Bearer " + service,
  "Content-Type": "application/json",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return reply({}, 405);
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ")) return reply({ message: "Inicia sesión." }, 401);
    const access = await fetch(url + "/rest/v1/rpc/c8_role", {
      method: "POST",
      headers: { apikey: anon, Authorization: authorization, "x-client-info": request.headers.get("x-client-info") ?? "", "Content-Type": "application/json" },
      body: "{}",
    });
    if (access.status === 401) return reply({ message: "Inicia sesión nuevamente." }, 401);
    if (!access.ok || await access.json() !== "admin") {
      return reply({ message: "Esta acción requiere el perfil Administrador." }, 403);
    }

    const input = await request.json();
    const username = String(input.username ?? "").trim().toLowerCase();
    const email = String(input.email ?? "").trim();
    const { role, password } = input;
    if (
      !/^[a-z0-9]{1,40}$/.test(username) ||
      !["agent", "supervisor", "consultant", "admin"].includes(role) ||
      typeof password !== "string" || password.length < 12 ||
      new TextEncoder().encode(password).length > 72 ||
      (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
    ) return reply({ message: "Revisa el usuario, perfil, correo y contraseña temporal." }, 400);

    const query = new URLSearchParams({ username: "eq." + username, select: "user_id" });
    const profiles = url + "/rest/v1/c8_profiles";
    const existing = await fetch(profiles + "?" + query, { headers: privileged });
    if (!existing.ok) return reply({ message: "No se pudo comprobar el nombre de usuario." }, 503);
    if ((await existing.json()).length) return reply({ message: "El usuario ya existe." }, 409);

    const users = url + "/auth/v1/admin/users";
    const created = await fetch(users, {
      method: "POST",
      headers: privileged,
      body: JSON.stringify({
        email: email || username + "@cuentas-c8.example",
        password,
        email_confirm: true,
      }),
    });
    if (!created.ok) {
      return reply({ message: "Supabase rechazó el alta. Revisa si el correo ya existe y si la contraseña cumple la política." }, 400);
    }
    const result = await created.json();
    const id = result.user?.id ?? result.id;
    const profile = await fetch(profiles, {
      method: "POST", headers: privileged,
      body: JSON.stringify({ user_id: id, username, role, must_change_password: true }),
    });
    if (!profile.ok) {
      // Elimina únicamente la cuenta recién creada si PostgREST confirmó que el perfil fue rechazado.
      if (profile.status >= 400 && profile.status < 500) {
        const removed = await fetch(users + "/" + encodeURIComponent(id), {
          method: "DELETE", headers: privileged,
        });
        if (removed.ok) return reply({ message: "No se pudo asignar el perfil. El alta se revirtió." }, 409);
      }
      return reply({ message: "Verifica Authentication → Users antes de repetir el alta." }, 503);
    }
    return reply({ username, role }, 201);
  } catch {
    return reply({ message: "No se pudo confirmar el alta. Revisa Authentication → Users antes de repetirla." }, 503);
  }
});
