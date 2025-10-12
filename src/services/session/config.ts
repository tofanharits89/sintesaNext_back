/**
 * Backward-compatible session config re-export.
 * Consolidates all session/cache usage through the auth module implementation.
 */

export * from '../../modules/auth/services/session/config.js';

import * as sessionConfigModule from '../../modules/auth/services/session/config.js';
export default sessionConfigModule;
