const https = require("https");
const { URL } = require("url");

const SATUDJA_BASE_URL = "https://satudja.kemenkeu.go.id";
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function rawRequest(urlStr, options) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: 443,
        path: parsed.pathname + parsed.search,
        method: options.method,
        headers: {
          "User-Agent": USER_AGENT,
          "Accept-Encoding": "identity",
        },
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf-8");
          resolve(body);
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function test() {
  const getResp = await rawRequest(SATUDJA_BASE_URL, { method: "GET" });
  // Find redirect
  const html = await rawRequest("https://satudja.kemenkeu.go.id/login?q=0e8b2", { method: "GET" });
  
  // Dump everything inside <div class="login-box-body"> or similar main container
  const containerMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (containerMatch) {
    const bodyText = containerMatch[1];
    // Remove scripts for readability of HTML elements first
    const cleanHtml = bodyText.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, "[script]");
    console.log("=== Cleaned Body HTML ===");
    console.log(cleanHtml);
  }
}

test().catch(console.error);
