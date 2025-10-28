/**
 * Cookie Domain Clearing Tests
 * Validates comprehensive cookie clearing across different domain configurations
 */

import type { CookieOptions } from "express";
import { CookieManager, COOKIE_NAMES } from "../../config/cookies.js";

// Mock Express response object
function createMockResponse() {
  const clearedCookies: Array<{ name: string; options: CookieOptions }> = [];

  return {
    clearCookie: (name: string, options: CookieOptions) => {
      clearedCookies.push({ name, options });
    },
    getClearedCookies: () => clearedCookies,
    clearClearedCookies: () => {
      clearedCookies.length = 0;
    },
  };
}

describe("Cookie Manager - Domain Clearing", () => {
  describe("clearCookieWithDomains", () => {
    let originalEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
      originalEnv = { ...process.env };
      process.env.NODE_ENV = "development";
      delete process.env.COOKIE_DOMAIN;
      delete process.env.HOSTNAME;
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    it("should clear cookie without domain in development", () => {
      const res = createMockResponse();

      CookieManager.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
      });

      const cleared = res.getClearedCookies();
      // In development, clears: no domain, localhost, 127.0.0.1
      expect(cleared).toHaveLength(3);
      expect(cleared[0].name).toBe(COOKIE_NAMES.ACCESS);
      expect(cleared[0].options.domain).toBeUndefined();
    });

    it("should clear cookie with COOKIE_DOMAIN set", () => {
      process.env.COOKIE_DOMAIN = "example.com";
      const res = createMockResponse();

      CookieManager.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
      });

      const cleared = res.getClearedCookies();
      // Should clear: no domain, example.com, .example.com, localhost, 127.0.0.1
      expect(cleared).toHaveLength(5);
      expect(cleared[0].name).toBe(COOKIE_NAMES.ACCESS);
      expect(cleared[1].name).toBe(COOKIE_NAMES.ACCESS);
      expect(cleared[2].name).toBe(COOKIE_NAMES.ACCESS);
      expect(cleared[3].name).toBe(COOKIE_NAMES.ACCESS);
      expect(cleared[4].name).toBe(COOKIE_NAMES.ACCESS);
    });

    it("should handle localhost specially in development", () => {
      process.env.NODE_ENV = "development";
      const res = createMockResponse();

      CookieManager.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
      });

      const cleared = res.getClearedCookies();
      // Should clear: no domain, localhost, and 127.0.0.1
      expect(cleared).toHaveLength(3);
      expect(cleared.map(c => c.options.domain)).toEqual([
        undefined,
        "localhost",
        "127.0.0.1",
      ]);
    });

    it("should handle subdomains in production", () => {
      process.env.NODE_ENV = "production";
      process.env.COOKIE_DOMAIN = "app.example.com";
      const res = createMockResponse();

      CookieManager.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
      });

      const cleared = res.getClearedCookies();
      // Should clear multiple variations:
      // - no domain
      // - app.example.com
      // - .app.example.com
      // - example.com (root domain)
      // - .example.com (root domain with dot)
      // - www.app.example.com
      // - .www.app.example.com
      expect(cleared.length).toBeGreaterThan(3);
      const domains = cleared.map(c => c.options.domain);
      expect(domains).toContain("app.example.com");
      expect(domains).toContain(".app.example.com");
      expect(domains).toContain("example.com");
      expect(domains).toContain(".example.com");
    });

    it("should handle domain with leading dot", () => {
      process.env.COOKIE_DOMAIN = ".example.com";
      const res = createMockResponse();

      CookieManager.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
      });

      const cleared = res.getClearedCookies();
      // Should clear: no domain and .example.com (not duplicated) + localhost/127.0.0.1 in dev
      expect(cleared.length).toBe(4);
      expect(cleared.map(c => c.options.domain)).toEqual([
        undefined,
        ".example.com",
        "localhost",
        "127.0.0.1",
      ]);
    });
  });

  describe("clearAuthCookies", () => {
    let originalEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
      originalEnv = { ...process.env };
      process.env.NODE_ENV = "production";
      process.env.COOKIE_DOMAIN = "app.example.com";
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    it("should clear all auth cookies with comprehensive domain handling", () => {
      const res = createMockResponse();

      CookieManager.clearAuthCookies(res);

      const cleared = res.getClearedCookies();

      // Should clear all 4 cookies: ACCESS, REFRESH, CSRF, CSRF_SESSION
      expect(cleared.length).toBeGreaterThanOrEqual(12); // At least 3 clears per cookie

      const accessClears = cleared.filter(c => c.name === COOKIE_NAMES.ACCESS);
      const refreshClears = cleared.filter(c => c.name === COOKIE_NAMES.REFRESH);
      const csrfClears = cleared.filter(c => c.name === COOKIE_NAMES.CSRF);
      const csrfSessionClears = cleared.filter(c => c.name === COOKIE_NAMES.CSRF_SESSION);

      expect(accessClears.length).toBeGreaterThan(0);
      expect(refreshClears.length).toBeGreaterThan(0);
      expect(csrfClears.length).toBeGreaterThan(0);
      expect(csrfSessionClears.length).toBeGreaterThan(0);
    });

    it("should use correct httpOnly setting for CSRF cookie", () => {
      const res = createMockResponse();

      CookieManager.clearAuthCookies(res);

      const cleared = res.getClearedCookies();
      const csrfClears = cleared.filter(c => c.name === COOKIE_NAMES.CSRF);

      // CSRF cookie should NOT be httpOnly (client needs to read it)
      expect(csrfClears.length).toBeGreaterThan(0);
      csrfClears.forEach(clear => {
        expect(clear.options.httpOnly).toBe(false);
      });
    });

    it("should use correct httpOnly setting for access/refresh cookies", () => {
      const res = createMockResponse();

      CookieManager.clearAuthCookies(res);

      const cleared = res.getClearedCookies();
      const accessClears = cleared.filter(c => c.name === COOKIE_NAMES.ACCESS);
      const refreshClears = cleared.filter(c => c.name === COOKIE_NAMES.REFRESH);

      // Access and refresh cookies should be httpOnly
      accessClears.forEach(clear => {
        expect(clear.options.httpOnly).toBe(true);
      });
      refreshClears.forEach(clear => {
        expect(clear.options.httpOnly).toBe(true);
      });
    });

    it("should set maxAge and expires for clearing", () => {
      const res = createMockResponse();

      CookieManager.clearAuthCookies(res);

      const cleared = res.getClearedCookies();

      cleared.forEach(clear => {
        expect(clear.options.maxAge).toBe(0);
        expect(clear.options.expires).toEqual(new Date(0));
      });
    });
  });

  describe("edge cases", () => {
    let originalEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
      originalEnv = { ...process.env };
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    it("should handle missing COOKIE_DOMAIN gracefully", () => {
      delete process.env.COOKIE_DOMAIN;
      const res = createMockResponse();

      expect(() => {
        CookieManager.clearAuthCookies(res);
      }).not.toThrow();

      const cleared = res.getClearedCookies();
      expect(cleared.length).toBeGreaterThan(0);
    });

    it("should handle localhost with IP address", () => {
      process.env.NODE_ENV = "development";
      process.env.HOSTNAME = "localhost";
      const res = createMockResponse();

      CookieManager.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
      });

      const cleared = res.getClearedCookies();
      const domains = cleared.map(c => c.options.domain);
      expect(domains).toContain("localhost");
      expect(domains).toContain("127.0.0.1");
    });
  });
});
