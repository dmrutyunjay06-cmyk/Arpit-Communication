import { requireUser, json } from "../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  const { user } = auth;
  await env.DB.prepare(
    "INSERT INTO customers (auth0_sub,email,name) VALUES (?1,?2,?3) ON CONFLICT(auth0_sub) DO UPDATE SET email=excluded.email,name=excluded.name,updated_at=datetime('now')"
  ).bind(user.sub, user.email, user.name).run();
  return json({ user: { email: user.email, name: user.name, isAdmin: user.roles.includes("admin") } });
}
