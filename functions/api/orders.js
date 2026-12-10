import { requireUser, json } from "../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  const rows = await env.DB.prepare(
    "SELECT o.id,o.service_name,o.customer_name,o.mobile,o.notes,o.status,o.created_at,o.updated_at,COUNT(d.id) AS document_count FROM orders o LEFT JOIN documents d ON d.order_id=o.id WHERE o.auth0_sub=?1 GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100"
  ).bind(auth.user.sub).all();
  return json({ orders: rows.results || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const service = String(body.serviceName || "").trim().slice(0, 140);
  const name = String(body.customerName || auth.user.name || "").trim().slice(0, 100);
  const mobile = String(body.mobile || "").replace(/\D/g, "").slice(0, 10);
  const notes = String(body.notes || "").trim().slice(0, 1000);
  if (!service || !name || !/^[0-9]{10}$/.test(mobile)) return json({ error: "Service, customer name and valid 10-digit mobile are required." }, 400);
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO orders (id,auth0_sub,service_name,customer_name,mobile,notes) VALUES (?1,?2,?3,?4,?5,?6)"
  ).bind(id, auth.user.sub, service, name, mobile, notes).run();
  return json({ order: { id, serviceName: service, status: "received" } }, 201);
}
