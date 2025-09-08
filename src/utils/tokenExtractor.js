/**
 * @typedef {import('http').IncomingMessage} IncomingMessage
 */

// Shared token extractor for HTTP and Socket
// Normalizes how we read tokens from Authorization header, cookies, and query/auth payloads

// Lightweight cookie parser (to avoid bringing another dependency here)
function parseCookieHeader(cookieHeader = "") {
  const map = {};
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

export function extractHttpToken(req) {
  // 1) Authorization: Bearer <token>
  const authHeader = req.headers?.authorization;
  if (
    authHeader &&
    typeof authHeader === "string" &&
    authHeader.startsWith("Bearer ")
  ) {
    return { token: authHeader.substring(7), source: "header" };
  }

  // 2) Cookies (prefer accessToken) with legacy fallbacks
  const cookieToken =
    req.cookies?.accessToken ||
    req.cookies?.access_token ||
    req.cookies?.authToken ||
    req.cookies?.auth_token ||
    req.cookies?.token;
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }

  // 3) Query parameter token is disabled in production to avoid leakage via logs/history
  const queryToken = req.query?.token;
  const allowQueryToken =
    process.env.NODE_ENV !== "production" &&
    typeof queryToken === "string" &&
    queryToken.length > 0;
  if (allowQueryToken) {
    return { token: queryToken, source: "query" };
  }

  return { token: null, source: null };
}

export function extractSocketToken(socket) {
  // 1) Prefer token provided in handshake auth
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === "string" && authToken.length > 0) {
    return { token: authToken, source: "socket:auth" };
  }

  // 2) Try cookies from handshake headers
  const cookieHeader = socket.handshake?.headers?.cookie || "";
  const cookies = parseCookieHeader(cookieHeader);
  const possibleNames = [
    "accessToken",
    "access_token",
    "authToken",
    "auth_token",
    "token",
  ];
  for (const name of possibleNames) {
    if (cookies[name]) {
      return { token: cookies[name], source: `socket:cookie:${name}` };
    }
  }

  // 3) Fallback to query param (disabled in production)
  const queryToken = socket.handshake?.query?.token;
  const allowQueryToken =
    process.env.NODE_ENV !== "production" &&
    typeof queryToken === "string" &&
    queryToken.length > 0;
  if (allowQueryToken) {
    return { token: queryToken, source: "socket:query" };
  }

  return { token: null, source: null };
}
