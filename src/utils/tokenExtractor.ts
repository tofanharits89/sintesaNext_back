// Shared token extractor for HTTP and Socket
// Normalizes how we read tokens from Authorization header, cookies, and query/auth payloads

type TokenExtraction = { token: string | null; source: string | null };

function parseCookieHeader(cookieHeader: string = ""): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  cookieHeader.split(";").forEach((pair) => {
    const idx = pair.indexOf("=");
    if (idx === -1) return;
    const key = decodeURIComponent(pair.slice(0, idx).trim());
    const val = decodeURIComponent(pair.slice(idx + 1).trim());
    if (key) map[key] = val;
  });
  return map;
}

export function extractHttpToken(req: any): TokenExtraction {
  const authHeader = req.headers?.authorization;
  if (authHeader && typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return { token: authHeader.substring(7), source: "header" };
  }

  const cookieToken =
    req.cookies?.accessToken ||
    req.cookies?.access_token ||
    req.cookies?.authToken ||
    req.cookies?.auth_token ||
    req.cookies?.token;
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }

  const queryToken = req.query?.token;
  const allowQueryToken = process.env.NODE_ENV !== "production" && typeof queryToken === "string" && queryToken.length > 0;
  if (allowQueryToken) {
    return { token: queryToken, source: "query" };
  }

  return { token: null, source: null };
}

export function extractSocketToken(socket: any): TokenExtraction {
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === "string" && authToken.length > 0) {
    return { token: authToken, source: "socket:auth" };
  }

  const cookieHeader = socket.handshake?.headers?.cookie || "";
  const cookies = parseCookieHeader(cookieHeader);
  const possibleNames = ["accessToken", "access_token", "authToken", "auth_token", "token"];
  for (const name of possibleNames) {
    if (cookies[name]) {
      return { token: cookies[name], source: `socket:cookie:${name}` };
    }
  }

  const queryToken = socket.handshake?.query?.token;
  const allowQueryToken = process.env.NODE_ENV !== "production" && typeof queryToken === "string" && queryToken.length > 0;
  if (allowQueryToken) {
    return { token: queryToken, source: "socket:query" };
  }

  return { token: null, source: null };
}

