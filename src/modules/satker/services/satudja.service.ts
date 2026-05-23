/**
 * SatuDJA Service
 * Handles authentication, data fetching, HTML parsing, and proxying for satudja.kemenkeu.go.id
 */

import logger from "../../../config/logger.js";
import https from "https";
import http from "http";
import zlib from "zlib";
import { URL } from "url";

const SATUDJA_BASE_URL = process.env.SATUDJA_BASE_URL || "https://satudja.kemenkeu.go.id";
const SATUDJA_USER = process.env.SATUDJA_USER || "ditpa";
const SATUDJA_PASSWORD = process.env.SATUDJA_PASSWORD || "123";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export interface SatudjaSession {
  cookies: Map<string, string>;
  expiresAt: number;
}

const cachedSessions = new Map<string, SatudjaSession>();
const SESSION_TTL_MS = 28 * 60 * 1000;

export function isSessionValid(s: SatudjaSession | null | undefined): boolean {
  return s !== null && s !== undefined && Date.now() < s.expiresAt;
}

// ── Low-level HTTP helper ─────────────────────────────────────────────────────
interface HttpResult {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: string;
  rawBody: Buffer;
  location?: string;
}

function rawRequest(
  urlStr: string,
  options: {
    method: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const reqHeaders: Record<string, string> = {
      "User-Agent": USER_AGENT,
      Host: parsed.host,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
      "Accept-Encoding": "identity",
      Connection: "keep-alive",
      ...(options.headers ?? {}),
    };

    if (options.body) {
      reqHeaders["Content-Type"] = reqHeaders["Content-Type"] || "application/x-www-form-urlencoded";
      reqHeaders["Content-Length"] = Buffer.byteLength(options.body).toString();
    }

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: options.method,
        headers: reqHeaders,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        const encoding = (res.headers["content-encoding"] ?? "").toLowerCase();

        const stream: NodeJS.ReadableStream =
          encoding === "gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "deflate"
            ? res.pipe(zlib.createInflate())
            : res;

        stream.on("data", (chunk: Buffer) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        stream.on("end", () => {
          const rawBody = Buffer.concat(chunks);
          const body = rawBody.toString("utf-8");
          const headers: Record<string, string | string[]> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) headers[k.toLowerCase()] = v as string | string[];
          }
          resolve({
            statusCode: res.statusCode ?? 0,
            headers,
            body,
            rawBody,
            location: (res.headers["location"] as string) ?? undefined,
          });
        });
        stream.on("error", reject);
      },
    );

    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

// ── Cookie helpers ────────────────────────────────────────────────────────────
function parseCookieHeaders(headers: Record<string, string | string[]>): Map<string, string> {
  const map = new Map<string, string>();
  const setCookie = headers["set-cookie"];
  if (!setCookie) return map;

  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const cookie of list) {
    const firstPart = cookie.split(";")[0]?.trim() ?? "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx === -1) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const value = firstPart.slice(eqIdx + 1).trim();
    if (name) map.set(name, value);
  }
  return map;
}

export function buildCookieString(cookies: Map<string, string>): string {
  return Array.from(cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

// ── Login ─────────────────────────────────────────────────────────────────────
export async function loginSatudja(thang: string = "2026"): Promise<SatudjaSession> {
  (logger as any).info(`[satudja] === Starting login to SatuDJA for year ${thang} ===`);

  // Step 1: GET root to trigger redirect and get initial cookies
  const rootResp = await rawRequest(SATUDJA_BASE_URL, { method: "GET" });
  const cookies = parseCookieHeaders(rootResp.headers);
  (logger as any).debug("[satudja] Step 1 cookies:", Array.from(cookies.keys()));

  if (!rootResp.location) {
    throw new Error("SatuDJA root did not redirect to login page");
  }

  const loginUrl = rootResp.location.startsWith("http")
    ? rootResp.location
    : `${SATUDJA_BASE_URL}${rootResp.location}`;

  // Step 2: GET login page to load CSRF / session variables
  const loginPageResp = await rawRequest(loginUrl, {
    method: "GET",
    headers: { Cookie: buildCookieString(cookies) },
  });
  const pageCookies = parseCookieHeaders(loginPageResp.headers);
  for (const [k, v] of pageCookies) cookies.set(k, v);
  (logger as any).debug("[satudja] Step 2 cookies:", Array.from(cookies.keys()));

  // Extract the AJAX login POST URL from HTML (looks like: url: 'https://.../login?q=faf9b')
  const ajaxUrlMatch = loginPageResp.body.match(/url:\s*['"]([^'"]*login[^'"]*)['"]/i);
  const ajaxPath = ajaxUrlMatch ? ajaxUrlMatch[1] : "/login?q=faf9b";
  const ajaxUrl = ajaxPath.startsWith("http") ? ajaxPath : `${SATUDJA_BASE_URL}${ajaxPath}`;

  // Step 3: POST credentials to the AJAX endpoint
  // Using 'iduser' instead of 'username' and adding 'thang' (Tahun Anggaran)
  const postBody = `iduser=${encodeURIComponent(SATUDJA_USER)}&password=${encodeURIComponent(SATUDJA_PASSWORD)}&thang=${thang}`;

  (logger as any).info("[satudja] Posting login credentials to", ajaxUrl);

  const ajaxResp = await rawRequest(ajaxUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: buildCookieString(cookies),
      Referer: loginUrl,
      Origin: SATUDJA_BASE_URL,
      "X-Requested-With": "XMLHttpRequest",
    },
    body: postBody,
  });

  const postCookies = parseCookieHeaders(ajaxResp.headers);
  for (const [k, v] of postCookies) cookies.set(k, v);

  (logger as any).info("[satudja] AJAX login response status:", ajaxResp.statusCode, "body:", ajaxResp.body.trim());

  if (ajaxResp.body.trim() !== "1") {
    throw new Error(
      `SatuDJA login failed: invalid credentials or server rejected request. Response body: "${ajaxResp.body.trim()}"`
    );
  }

  // Step 4: GET home/dashboard to complete session variables on server side
  const homeUrl = `${SATUDJA_BASE_URL}/home`;
  const homeResp = await rawRequest(homeUrl, {
    method: "GET",
    headers: {
      Cookie: buildCookieString(cookies),
      Referer: loginUrl,
    },
  });

  const homeCookies = parseCookieHeaders(homeResp.headers);
  for (const [k, v] of homeCookies) cookies.set(k, v);

  (logger as any).info("[satudja] GET /home status:", homeResp.statusCode, "body length:", homeResp.body.length);

  const session: SatudjaSession = {
    cookies,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  cachedSessions.set(thang, session);

  (logger as any).info("[satudja] Login SUCCESS. Final cookies:", Array.from(cookies.keys()));
  return session;
}

// ── Get (or refresh) session ──────────────────────────────────────────────────
export async function getSatudjaSession(thang: string = "2026"): Promise<SatudjaSession> {
  const cached = cachedSessions.get(thang);
  if (isSessionValid(cached)) {
    return cached!;
  }
  return loginSatudja(thang);
}

// ── Fetch revision list HTML via GET ─────────────────────────────────────────
export async function fetchDipaRevisionsHtml(
  kddept: string,
  kdunit: string,
  kdsatker: string,
  thang: string = "2026",
): Promise<string> {
  const session = await getSatudjaSession(thang);
  const kddepuni = `${kddept}.${kdunit}.00.00.00.00`;

  const url = `${SATUDJA_BASE_URL}/download_adk?q=5tW12&kddepuni=${encodeURIComponent(kddepuni)}`;
  const postBody = `cari=${encodeURIComponent(kdsatker)}&search=search`;

  const doPost = async (s: SatudjaSession): Promise<HttpResult> =>
    rawRequest(url, {
      method: "POST",
      headers: {
        Cookie: buildCookieString(s.cookies),
        Referer: `${SATUDJA_BASE_URL}/download_adk`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: postBody,
    });

  let resp = await doPost(session);

  const isLoginPage =
    resp.statusCode === 302 ||
    (resp.location && resp.location.toLowerCase().includes("login")) ||
    (resp.body.length < 3000 && resp.body.toLowerCase().includes("login"));

  if (isLoginPage) {
    (logger as any).warn(`[satudja] Session expired for year ${thang} — re-authenticating`);
    cachedSessions.delete(thang);
    const fresh = await loginSatudja(thang);
    resp = await doPost(fresh);
  }

  return resp.body;
}

// ── Parse HTML → structured revision list ────────────────────────────────────
export interface DipaRevisionItem {
  norev: string;
  label: string;
  pokUrl: string | null;
  adkUrl: string | null;
  dipaUrl: string | null;
}

export function parseDipaRevisionsHtml(html: string, kdsatker?: string): DipaRevisionItem[] {
  const revisions: DipaRevisionItem[] = [];

  // When kdsatker is provided, detect if the HTML contains multiple satkers.
  // SatuDJA groups revision rows under a satker header with class "collapse {satkerCode}".
  // If the HTML has satker sections but NOT for the requested one, return empty.
  let satkerSectionFilter: string | null = null;
  if (kdsatker) {
    const satkerSections = html.match(/class="[^"]*collapse\s+(\d{6})/gi);
    if (satkerSections && satkerSections.length > 0) {
      const hasRequestedSatker = html.includes(`collapse ${kdsatker}`) || html.includes(`collapse  ${kdsatker}`);
      if (!hasRequestedSatker) {
        // HTML contains satker sections but not for the requested satker — wrong data
        (logger as any).warn("[satudja] HTML does not contain requested satker sections", { kdsatker });
        return [];
      }
      satkerSectionFilter = kdsatker;
    }
  }

  const trChunks = html.split(/<tr[\s]/i);

  for (const chunk of trChunks) {
    const chunkLower = chunk.toLowerCase();
    const hasDataAwal = chunkLower.includes("data awal");
    const hasRevisi = /revisi\s+ke/i.test(chunk);
    if (!hasDataAwal && !hasRevisi) continue;

    // If multiple satkers detected, only include rows belonging to the requested one
    if (satkerSectionFilter) {
      const belongsToSatker =
        chunkLower.includes(`collapse ${satkerSectionFilter}`) ||
        chunkLower.includes(`collapse  ${satkerSectionFilter}`) ||
        chunk.includes(`satker=${satkerSectionFilter}`);
      if (!belongsToSatker) continue;
    }

    const labelMatch =
      chunk.match(/>\s*(Data Awal[^<]*)</i) ||
      chunk.match(/>\s*(Revisi\s+Ke-?\d+[^<]*)</i);

    const labelRaw = labelMatch?.[1] ?? "";
    const label = labelRaw
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!label) continue;

    let norev = "00";
    if (label.toLowerCase().includes("data awal")) {
      norev = "00";
    } else {
      const m = label.match(/revisi\s*ke-?\s*(\d+)/i);
      if (m?.[1]) norev = m[1].padStart(2, "0");
    }

    const hrefsSingle = [...chunk.matchAll(/href='([^']+)'/gi)].map((m) => m[1]?.trim() ?? "");
    const hrefsDouble = [...chunk.matchAll(/href="([^"]+)"/gi)].map((m) => m[1]?.trim() ?? "");
    const hrefs = [...hrefsSingle, ...hrefsDouble].filter(Boolean);

    let pokUrl: string | null = null;
    let adkUrl: string | null = null;
    let dipaUrl: string | null = null;

    for (const href of hrefs) {
      const abs = href.startsWith("http") ? href : `${SATUDJA_BASE_URL}${href}`;
      if (href.includes("adk_dipa")) {
        pokUrl = abs;
      } else if (href.toLowerCase().endsWith(".pdf") || href.toLowerCase().includes(".pdf")) {
        dipaUrl = abs;
      } else if (href.includes("download_adk") || href.includes(".s26")) {
        adkUrl = abs;
      }
    }

    if (!pokUrl && !adkUrl && !dipaUrl) continue;
    if (revisions.some((r) => r.norev === norev)) continue;

    revisions.push({ norev, label, pokUrl, adkUrl, dipaUrl });
  }

  revisions.sort((a, b) => parseInt(a.norev, 10) - parseInt(b.norev, 10));

  (logger as any).info("[satudja] parseDipaRevisionsHtml result", {
    totalChunks: trChunks.length,
    revisionsFound: revisions.length,
    labels: revisions.map((r) => r.label),
  });

  return revisions;
}

// ── Proxy a SatuDJA URL → stream to Express response ─────────────────────────
export async function proxySatudjaUrl(targetUrl: string, res: any, inline?: boolean, thang: string = "2026"): Promise<void> {
  const doFetch = async (session: SatudjaSession, url: string): Promise<any> => {
    const result = await rawRequest(url, {
      method: "GET",
      headers: {
        Cookie: buildCookieString(session.cookies),
        Referer: SATUDJA_BASE_URL,
      },
    });
    // Follow redirects (302/301) up to 5 hops
    if ((result.statusCode === 301 || result.statusCode === 302) && result.location) {
      const nextUrl = result.location.startsWith("http")
        ? result.location
        : `${SATUDJA_BASE_URL}${result.location}`;
      return doFetch(session, nextUrl);
    }
    return result;
  };

  let session = await getSatudjaSession(thang);
  let result = await doFetch(session, targetUrl);

  // Detect session expiry (redirect to login, or HTML returned instead of expected binary)
  const resultContentType = ((result.headers["content-type"] as string) || "").toLowerCase();
  const isExpired =
    (result.location && result.location.toLowerCase().includes("login")) ||
    result.body.toLowerCase().includes("<title>satudja</title>") ||
    // If URL looks like a PDF/binary but we got HTML back, session likely expired
    (targetUrl.toLowerCase().includes(".pdf") && resultContentType.includes("text/html")) ||
    (result.rawBody.length < 5000 && result.body.toLowerCase().includes("login"));

  if (isExpired) {
    (logger as any).warn(`[satudja] Proxy session expired for year ${thang} — re-authenticating`);
    cachedSessions.delete(thang);
    session = await loginSatudja(thang);
    result = await doFetch(session, targetUrl);
  }

  if (result.statusCode < 200 || result.statusCode >= 400) {
    throw new Error(`SatuDJA proxy: target returned HTTP ${result.statusCode}`);
  }

  const contentType =
    (result.headers["content-type"] as string) || "application/octet-stream";
  const contentDisposition = result.headers["content-disposition"] as string | undefined;

  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Length", result.rawBody.length);
  if (contentDisposition) {
    if (inline) {
      // Modify attachment to inline so it displays in iframe/browser instead of triggering download
      const modifiedDisp = contentDisposition.replace(/attachment/i, "inline");
      res.setHeader("Content-Disposition", modifiedDisp);
    } else {
      res.setHeader("Content-Disposition", contentDisposition);
    }
  }

  res.send(result.rawBody);
}
