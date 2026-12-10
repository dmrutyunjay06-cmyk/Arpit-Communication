import { requireUser, isAdmin, json } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  if (!isAdmin(auth.user)) return json({ error: "Admin access required." }, 403);
  const rows = await env.DB.prepare(
    "SELECT o.id,o.auth0_sub,o.service_name,o.customer_name,o.mobile,o.notes,o.status,o.created_at,o.updated_at, (SELECT COUNT(*) FROM documents d WHERE d.order_id=o.id) AS document_count FROM orders o ORDER BY o.created_at DESC LIMIT 300"
  ).all();
  return json({ orders: rows.results || [] });
}

export async function onRequestPatch({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  if (!isAdmin(auth.user)) return json({ error: "Admin access required." }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const allowed = ["received","reviewing","documents_required","in_progress","completed","rejected"];
  if (!body.id || !allowed.includes(body.status)) return json({ error: "Valid order ID and status required." }, 400);
  const result = await env.DB.prepare("UPDATE orders SET status=?1,updated_at=datetime('now') WHERE id=?2")
    .bind(body.status, String(body.id)).run();
  if (!result.meta.changes) return json({ error: "Order not found." }, 404);
  return json({ ok: true });
}
