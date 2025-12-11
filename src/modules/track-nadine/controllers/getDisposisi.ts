import puppeteer from "puppeteer";
import { getSettings } from "./getSetting.js";
import { generateOTP } from "./generateOtp.js";
import { saveToken } from "./cektoken.js";
import type { Browser, HTTPRequest, HTTPResponse } from "puppeteer";
import type { Server as SocketIOServer } from "socket.io";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

export async function getDispo(io?: SocketIOServer): Promise<void> {
  let browser: Browser | null = null;
  try {
    const settings = await getSettings();
    if (!settings.username || !settings.password || !settings.otpkey) {
      throw new Error("Settings tidak lengkap.");
    }

    const { username, password, otpkey } = settings;
    console.log("🔐 Starting Nadine login with username:", username);

    // Launch browser dengan options lengkap untuk Windows
    const launchOptions: any = {
      headless: false,
      defaultViewport: null,
      devtools: false,
      args: [
        "--start-maximized",
        "--disable-blink-features=AutomationControlled",
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-web-security",
        "--disable-features=IsolateOrigins,site-per-process",
      ],
    };

    // Gunakan Chrome yang terinstall di Windows
    const chromePaths = [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      process.env.PUPPETEER_EXECUTABLE_PATH,
    ].filter(Boolean);

    for (const chromePath of chromePaths) {
      try {
        const fs = await import("fs");
        if (chromePath && fs.existsSync(chromePath)) {
          launchOptions.executablePath = chromePath;
          console.log("✅ Using Chrome at:", chromePath);
          break;
        }
      } catch (e) {
        // continue to next path
      }
    }

    console.log("🚀 Launching browser with options:", launchOptions);
    browser = await puppeteer.launch(launchOptions);
    const page = await browser.newPage();

    let authzData: string | null = null;
    const capturedTokens: string[] = [];

    // Intercept ALL responses to find token
    page.on("response", async (resp: HTTPResponse) => {
      try {
        const headers = resp.headers();
        if (headers.authorization && headers.authorization.startsWith("Bearer ")) {
          const token = headers.authorization.replace("Bearer ", "");
          console.log("📦 Token found in response headers:", token.substring(0, 30) + "...");
          if (!capturedTokens.includes(token)) {
            capturedTokens.push(token);
          }
        }
      } catch (e) {
        // Ignore errors parsing responses
      }
    });

    await page.setRequestInterception(true);
    page.on("request", (request: HTTPRequest) => {
      const headers = request.headers();
      if (headers.authorization && headers.authorization.startsWith("Bearer ")) {
        const token = headers.authorization.replace("Bearer ", "");
        authzData = token;
        console.log("🔑 Token found in request headers:", token.substring(0, 30) + "...");
      }
      request.continue();
    });

    console.log("🌐 Navigating to Nadine login...");
    await page.goto("https://satu.kemenkeu.go.id", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    console.log("⏳ Waiting for login button...");
    await page.waitForFunction(
      () => {
        const divs = Array.from(document.querySelectorAll("div"));
        return divs.find((div) => div.textContent?.trim() === "Log In");
      },
      { timeout: 20000 },
    );

    await page.evaluate(() => {
      const divs = Array.from(document.querySelectorAll("div"));
      const loginBtn = divs.find((div) => div.textContent?.trim() === "Log In");
      if (loginBtn) (loginBtn as HTMLElement).click();
    });

    await page.waitForNavigation({
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    console.log("📝 Entering credentials...");
    await page.waitForSelector("#username", { timeout: 20000 });
    await page.type("#username", username, { delay: 100 });
    await page.type("#password", password, { delay: 100 });

    const loginButton = await page.$("[value='login']");
    if (!loginButton) throw new Error("Login button not found.");
    await loginButton.click();

    await page.waitForNavigation({
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    console.log("🔐 Entering OTP...");
    await page.waitForSelector("#code", { timeout: 20000 });
    const otp = await generateOTP(otpkey);
    console.log("🔢 Generated OTP:", otp);

    // Set OTP value directly in DOM and dispatch events to ensure it's registered
    await page.evaluate((otpValue) => {
      const codeInput = document.querySelector("#code") as HTMLInputElement;
      if (codeInput) {
        codeInput.focus();
        codeInput.value = otpValue;
        codeInput.dispatchEvent(new Event("input", { bubbles: true }));
        codeInput.dispatchEvent(new Event("change", { bubbles: true }));
        codeInput.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
      }
    }, otp);

    // Verify what was set
    const fieldValue = await page.$eval("#code", (el: any) => el.value);
    console.log("🔍 OTP field value after set:", fieldValue, "len:", fieldValue.length);

    const otpButton = await page.$("[value='login']");
    if (!otpButton) throw new Error("OTP button not found.");
    await otpButton.click();

    await page.waitForNavigation({
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    console.log("✅ Login successful, navigating to Nadine...");
    await page.goto("https://satu.kemenkeu.go.id/nadine/mejaku", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    console.log("⏳ Waiting for API response...");
    await page.waitForResponse(
      (resp: HTTPResponse) => resp.url().includes("nadine-nanas/mejaku/mejaku/amplop"),
      { timeout: 60000 },
    );

    // Try multiple sources for token
    if (!authzData && capturedTokens.length > 0) {
      authzData = capturedTokens[capturedTokens.length - 1];
      console.log(
        "📌 Using token from response headers (captured",
        capturedTokens.length,
        "tokens total)",
      );
    }

    if (!authzData) {
      // Last resort: check localStorage
      const localStorageToken = await page.evaluate(() => {
        return localStorage.getItem("token") || localStorage.getItem("bearerToken") || null;
      });
      if (localStorageToken) {
        authzData = localStorageToken;
        console.log("💾 Token found in localStorage");
      }
    }

    if (!authzData)
      throw new Error("Token tidak ditemukan dari network request atau localStorage.");

    console.log(
      "💾 Saving token to database... Token preview:",
      authzData.substring(0, 30) + "...",
    );
    const tokenExpiry = new Date();
    tokenExpiry.setHours(tokenExpiry.getHours() + 1);
    await saveToken(authzData, tokenExpiry);

    if (io) io.emit("syncStatus", { message: "Token disimpan" });
    console.log("✅ Token saved successfully");
  } catch (error: any) {
    console.error("❌ Error during browser process:", error?.message || error);
    if (io)
      io.emit("syncStatus", {
        message: `Error during browser process: ${error?.message || error}`,
      });
  } finally {
    if (browser) await browser.close();
  }
}
