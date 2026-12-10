import { requireUser, isAdmin, json } from "../_lib/auth.js";
export async function onRequestGet({ request, env }) {
 const auth=await requireUser(request,env); if(auth.error)return auth.error;
 const orderId=new URL(request.url).searchParams.get("orderId");
 if(!orderId)return json({error:"Order ID required."},400);
 const order=await env.DB.prepare("SELECT auth0_sub FROM orders WHERE id=?1").bind(orderId).first();
 if(!order || (order.auth0_sub!==auth.user.sub && !isAdmin(auth.user)))return json({error:"Order not found."},404);
 const rows=await env.DB.prepare("SELECT id,original_name AS name,content_type,size_bytes FROM documents WHERE order_id=?1 ORDER BY created_at").bind(orderId).all();
 return json({documents:rows.results||[]});
}
