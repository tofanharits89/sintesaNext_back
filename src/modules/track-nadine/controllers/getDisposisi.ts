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
    browser = await puppeteer.launch({ headless: false });
    const page = await browser.newPage();

    let authzData: string | null = null;
    await page.setRequestInterception(true);
    page.on("request", (request: HTTPRequest) => {
      const headers = request.headers();
      if (headers.authorization && headers.authorization.startsWith("Bearer ")) {
        authzData = headers.authorization.replace("Bearer ", "");
      }
      request.continue();
    });

    await page.goto("https://satu.kemenkeu.go.id", { waitUntil: "networkidle0" });
    await page.waitForFunction(
      () => {
        const divs = Array.from(document.querySelectorAll("div"));
        return divs.find((div) => div.textContent?.trim() === "Log In");
      },
      { timeout: 10000 },
    );
    await page.evaluate(() => {
      const divs = Array.from(document.querySelectorAll("div"));
      const loginBtn = divs.find((div) => div.textContent?.trim() === "Log In");
      if (loginBtn) (loginBtn as HTMLElement).click();
    });
    await page.waitForNavigation({ waitUntil: "networkidle0" });

    await page.waitForSelector("#username", { timeout: 10000 });
    await page.type("#username", username);
    await page.type("#password", password);
    const loginButton = await page.$("[value='login']");
    if (!loginButton) throw new Error("Login button not found.");
    await loginButton.click();
    await page.waitForNavigation({ waitUntil: "networkidle0" });

    await page.waitForSelector("#code", { timeout: 5000 });
    const otp = generateOTP(otpkey);
    await page.type("#code", otp);
    const otpButton = await page.$("[value='login']");
    if (!otpButton) throw new Error("OTP button not found.");
    await otpButton.click();
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });

    await page.goto("https://satu.kemenkeu.go.id/nadine/mejaku", { waitUntil: "domcontentloaded" });
    await page.waitForResponse(
      (resp: HTTPResponse) => resp.url().includes("nadine-nanas/mejaku/mejaku/amplop"),
      { timeout: 30000 },
    );

    if (!authzData) throw new Error("authzData tidak ditemukan dari network request.");

    const tokenExpiry = new Date();
    tokenExpiry.setHours(tokenExpiry.getHours() + 1);
    await saveToken(authzData, tokenExpiry);
    if (io) io.emit("syncStatus", { message: "Token disimpan" });
  } catch (error: any) {
    console.error("Error during browser process:", error?.message || error);
    if (io)
      io.emit("syncStatus", {
        message: `Error during browser process: ${error?.message || error}`,
      });
  } finally {
    if (browser) await browser.close();
  }
}
