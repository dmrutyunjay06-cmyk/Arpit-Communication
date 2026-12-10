import { requireUser, isAdmin, json } from "../../_lib/auth.js";
export async function onRequestGet({ request, env }) {
 const auth=await requireUser(request,env); if(auth.error)return auth.error;
 if(!isAdmin(auth.user))return json({error:"Admin access required."},403);
 const orderId=new URL(request.url).searchParams.get("orderId");
 if(!orderId)return json({error:"Order ID required."},400);
 const rows=await env.DB.prepare("SELECT id,original_name AS name,content_type,size_bytes FROM documents WHERE order_id=?1 ORDER BY created_at").bind(orderId).all();
 return json({documents:rows.results||[]});
}
