const encoder = new TextEncoder();

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

export async function requireUser(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return { error: new Response("Authentication required", { status: 401 }) };

  const domain = (env.AUTH0_DOMAIN || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const audience = env.AUTH0_AUDIENCE;
  if (!domain || !audience) return { error: new Response("Authentication API is not configured", { status: 503 }) };

  try {
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Invalid token");
    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const jwtHeader = decodeJsonPart(encodedHeader);
    const claims = decodeJsonPart(encodedPayload);
    if (jwtHeader.alg !== "RS256" || !jwtHeader.kid) throw new Error("Unsupported token");

    const jwksResponse = await fetch("https://" + domain + "/.well-known/jwks.json", {
      cf: { cacheTtl: 3600, cacheEverything: true }
    });
    if (!jwksResponse.ok) throw new Error("Unable to load signing keys");
    const jwks = await jwksResponse.json();
    const jwk = jwks.keys.find((key) => key.kid === jwtHeader.kid && key.kty === "RSA");
    if (!jwk) throw new Error("Signing key not found");

    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decodeBase64Url(encodedSignature),
      encoder.encode(encodedHeader + "." + encodedPayload)
    );
    const now = Math.floor(Date.now() / 1000);
    const issuer = "https://" + domain + "/";
    if (!valid || claims.iss !== issuer || claims.aud !== audience && !(Array.isArray(claims.aud) && claims.aud.includes(audience)) ||
        !claims.sub || !claims.exp || claims.exp <= now || claims.iat > now + 60) {
      throw new Error("Token validation failed");
    }
    const claimName = env.AUTH0_ROLES_CLAIM || "https://arpit-communication.app/roles";
    const roles = claims[claimName];
    return { user: { sub: claims.sub, email: claims.email || "", name: claims.name || "", roles: Array.isArray(roles) ? roles : [] } };
  } catch (_) {
    return { error: new Response("Invalid or expired access token", { status: 401 }) };
  }
}

export function isAdmin(user) {
  return user.roles.includes("admin");
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
