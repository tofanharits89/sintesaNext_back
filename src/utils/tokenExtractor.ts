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

  // Only accept the official accessToken cookie name for HTTP auth
  const cookieToken = req.cookies?.accessToken;
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }

  // Query parameter tokens completely disabled for security
  // Prevents token leakage through logs, referrer headers, and browser history
  
  return { token: null, source: null };
}

export function extractSocketToken(socket: any): TokenExtraction {
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === "string" && authToken.length > 0) {
    return { token: authToken, source: "socket:auth" };
  }

  const cookieHeader = socket.handshake?.headers?.cookie || "";
  const cookies = parseCookieHeader(cookieHeader);
  // Only accept the official accessToken cookie for sockets as well
  if (cookies["accessToken"]) {
    return { token: cookies["accessToken"], source: "socket:cookie:accessToken" };
  }

  // Query parameter tokens completely disabled for security
  // Prevents token leakage through WebSocket connection URLs
  
  return { token: null, source: null };
}

