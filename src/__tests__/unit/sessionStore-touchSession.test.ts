import { jest } from "@jest/globals";

const mockCache = {
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
};

const mockSession = {
  update: jest.fn(),
  findOne: jest.fn(),
};

const mockGetSessionConfig = jest.fn();

describe("sessionStore.touchSession", () => {
  beforeEach(() => {
    jest.resetModules();
    mockCache.get.mockReset();
    mockCache.set.mockReset();
    mockCache.del.mockReset();
    mockSession.update.mockReset();
    mockSession.findOne.mockReset();
    mockGetSessionConfig.mockReset();
  });

  it("updates Redis cache with fresh lastActivity (no stale-cache rewrite)", async () => {
    // ESM-safe mocks: must be registered before importing the module under test.
    jest.unstable_mockModule("../../services/infrastructure/cache/cache.js", () => ({
      cache: mockCache,
    }));

    jest.unstable_mockModule("../../models/index.js", () => ({
      Session: mockSession,
    }));

    jest.unstable_mockModule("../../config/sessionConfig.js", () => ({
      getSessionConfig: (...args: any[]) => mockGetSessionConfig(...args),
    }));

    jest.unstable_mockModule("../../config/sequelize.js", () => ({
      default: {
        fn: (name: string) => name,
        transaction: jest.fn(),
      },
    }));

    jest.unstable_mockModule("../../config/logger.js", () => ({
      default: {
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      },
    }));

    const sid = "a".repeat(64);
    const oldLastActivity = new Date("2025-12-17T00:00:00.000Z");
    const newLastActivity = new Date("2025-12-17T01:00:00.000Z");

    mockGetSessionConfig.mockReturnValue({
      sessionTimeout: 1,
      absoluteTimeout: 2,
      redisTTL: 60_000,
    });

    mockSession.update.mockResolvedValue([1]);
    mockSession.findOne.mockResolvedValue({
      sid,
      userId: "user-1",
      role: "admin",
      createdAt: oldLastActivity,
      lastActivity: newLastActivity,
      absoluteExpiresAt: new Date("2025-12-17T08:00:00.000Z").getTime(),
      rememberMe: false,
      csrfTokenVersion: 1,
    });

    const { touchSession } = await import(
      "../../services/infrastructure/session/sessionStore.js"
    );

    await touchSession(sid, "different-role");

    expect(mockSession.update).toHaveBeenCalledTimes(1);
    expect(mockSession.findOne).toHaveBeenCalledTimes(1);

    // Cache should be written with the DB-derived lastActivity, not a stale cached copy.
    expect(mockCache.set).toHaveBeenCalled();
    const setCalls = mockCache.set.mock.calls;
    const sessionKeyCall = setCalls.find((c) =>
      String(c[0]).includes(`session:sid:${sid}`),
    );
    expect(sessionKeyCall).toBeTruthy();
    const record = sessionKeyCall?.[1];
    expect(record.lastActivity).toBe(newLastActivity.getTime());
  });
});
