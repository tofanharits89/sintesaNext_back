/**
 * DEPRECATED: Device fingerprint functionality has been removed
 * This file is kept for backward compatibility during migration
 * TODO: Remove this file completely after migration is complete
 */

export interface DeviceInfo {
  ip: string;
  userAgent: string;
  fingerprint: string;
  deviceId?: string;
  timezone?: string;
  locale?: string;
  platform?: string;
  acceptLanguage?: string;
  clientHints?: string;
}

/**
 * DEPRECATED: Device fingerprint generation has been removed
 * Returns empty object for backward compatibility
 */
export function generateDeviceFingerprint(req: any): DeviceInfo {
  return {
    ip: '',
    userAgent: '',
    fingerprint: '',
    deviceId: undefined,
    timezone: undefined,
    locale: undefined,
    platform: undefined,
    acceptLanguage: undefined,
    clientHints: undefined,
  };
}

/**
 * DEPRECATED: Device fingerprint validation has been removed
 * Always returns valid for backward compatibility
 */
export function validateDeviceFingerprint(
  currentDevice: DeviceInfo,
  storedFingerprint: string,
  sessionId?: string
): { valid: boolean; reason?: string } {
  return { valid: true };
}

/**
 * DEPRECATED: Device fingerprint similarity check has been removed
 * Always returns true for backward compatibility
 */
export function isDeviceFingerprintSimilar(
  current: string,
  stored: string,
  threshold: number = 0.8
): boolean {
  return true;
}

/**
 * DEPRECATED: Device cache key generation has been removed
 * Returns empty string for backward compatibility
 */
export function getDeviceCacheKeySuffix(fingerprint: string): string {
  return '';
}

/**
 * DEPRECATED: Device info sanitization has been removed
 * Returns empty object for backward compatibility
 */
export function sanitizeDeviceInfoForLogging(device: DeviceInfo): object {
  return {};
}