import { requireUser, isAdmin, json } from "../_lib/auth.js";

const MAX_FILE = 8 * 1024 * 1024;
const ALLOWED = new Set(["application/pdf","image/jpeg","image/png","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);

export async function onRequestPost({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  const form = await request.formData();
  const orderId = String(form.get("orderId") || "");
  const file = form.get("file");
  if (!orderId || !file || typeof file.arrayBuffer !== "function") return json({ error: "Order and file are required." }, 400);
  if (file.size < 1 || file.size > MAX_FILE) return json({ error: "Each file must be 8 MB or smaller." }, 413);
  const type = file.type || "application/octet-stream";
  if (!ALLOWED.has(type)) return json({ error: "File type not allowed." }, 415);
  const order = await env.DB.prepare("SELECT id FROM orders WHERE id=?1 AND auth0_sub=?2").bind(orderId, auth.user.sub).first();
  if (!order) return json({ error: "Order not found." }, 404);
  const id = crypto.randomUUID();
  const safeName = String(file.name || "document").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  const key = "private/" + orderId + "/" + id;
  await env.DOCUMENTS.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type } });
  try {
    await env.DB.prepare("INSERT INTO documents (id,order_id,auth0_sub,object_key,original_name,content_type,size_bytes) VALUES (?1,?2,?3,?4,?5,?6,?7)")
      .bind(id, orderId, auth.user.sub, key, safeName, type, file.size).run();
  } catch (error) {
    await env.DOCUMENTS.delete(key);
    throw error;
  }
  return json({ document: { id, name: safeName, size: file.size } }, 201);
}

export async function onRequestGet({ request, env }) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth.error;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return json({ error: "Document ID is required." }, 400);
  const doc = await env.DB.prepare("SELECT id,auth0_sub,object_key,original_name,content_type FROM documents WHERE id=?1").bind(id).first();
  if (!doc || (doc.auth0_sub !== auth.user.sub && !isAdmin(auth.user))) return json({ error: "Document not found." }, 404);
  const object = await env.DOCUMENTS.get(doc.object_key);
  if (!object) return json({ error: "Document not found." }, 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", doc.content_type);
  headers.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(doc.original_name));
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(object.body, { headers });
}
