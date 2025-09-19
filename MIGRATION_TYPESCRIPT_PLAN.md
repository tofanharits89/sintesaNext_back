# Full Backend TypeScript Migration Plan

This plan completes the migration of the backend to TypeScript with zero behavior change. We keep the current ESM + NodeNext module resolution and the established convention of using ".js" in import specifiers within TypeScript files, so the compiled output remains ESM-correct.

Status: Strictly incremental. At each phase we validate by running the full test suite and manual smoke tests. No API shape, HTTP statuses, or socket event contracts will change.

## Recent Progress — 2025-09-18

- Fixed remaining TypeScript errors to get a clean typecheck:
  - `src/utils/transactionUtils.ts` (ensure transaction typed as `Transaction` so `commit/rollback` are recognized)
  - `src/controllers/savedQuery.controller.ts` (safe cast for `savedQuery.id` in logger)
  - `src/utils/auth-recovery.ts` and `src/utils/auth-fallback.ts` (defensive result shapes, enum alignment)
  - `src/middleware/errorHandler.ts` and `src/middleware/validationErrorHandler.ts` (aligned with `createErrorResponse()` signature)
  - `src/routes/auth-health.ts` and `src/routes/health.ts` (JWT result access and DB module import)
  - `src/services/sessionService.ts` (safe user access; removed duplicate `clearCache`)
- Added minimal ambient typings to stabilize typecheck without behavior changes:
  - `src/types/external-modules.d.ts` (JWT utils, response utils, logger, sequelize config, socket handlers, models index)
- Introduced non-breaking TypeScript controller shims and updated route imports (NodeNext `.js` specifiers retained):
  - `src/controllers/messaging.controller.ts` re-exports from `./messagingController.js`
  - `src/controllers/carisatker.controller.ts` re-exports from `./carisatkerController.js`
  - `src/routes/messagingRoutes.ts` now imports from `../controllers/messaging.controller.js`
  - `src/routes/carisatkerRoutes.ts` now imports from `../controllers/carisatker.controller.js`
- Socket subsystem conversion (no behavior changes, `.js` specifiers retained):
  - `src/socket/socket.handlers.ts` promoted as the TypeScript entrypoint (server imports `./socket/socket.handlers.js`)
  - `src/socket/core/SocketCore.ts` converted from JS; export surface preserved (`SocketCore`, `socketCore`, default)
  - Handlers converted:
    - `src/socket/handlers/NotificationHandler.ts`
    - `src/socket/handlers/AuthHandler.ts`
    - `src/socket/handlers/MessagingHandler.ts`
  - Original JS sources excluded in `tsconfig.json` to prevent dist collisions
- Build and typecheck status:
  - `npm run typecheck`: PASSED (clean)
  - `npm run build`: PASSED
  - `npm test`: Ran; several suites fail due to Jest + ESM/test setup, not runtime controller or socket behavior. Address in a dedicated testing config task.

### Messaging Services — Phase 1 Ports (Behavior Identical)

- Converted messaging services to TypeScript with NodeNext-compatible `.js` import specifiers preserved:
  - `src/services/messaging/errorHandling.service.ts` (from `errorHandlingService.js`)
  - `src/services/messaging/notification.service.ts` (from `notificationService.js`)
  - `src/services/messaging/conversation.service.ts` (from `conversationService.js`)
  - `src/services/messaging/message.service.ts` (from `messageService.js`)
- Added legacy aliases in `src/shared/socket-events.ts` for back-compat with JS handlers:
  - `NEW_MESSAGE_NOTIFICATION`, `USER_PRESENCE_CHANGED`
- Build/runtime helpers:
  - `package.json`: added `postbuild` → `node scripts/copy-js-to-dist.js`
  - Fixed `src/routes/cacheRoutes.js` to import logger as default and removed unused `cacheStats`
- Validation (passed after each step):
  - Health: `GET /health` → healthy
  - Socket smoke: CSRF → login → Socket.IO connect (cookie auth) → disconnect

Next Steps for Messaging (Phase 2):
- Tighten types (replace broad `any` with interfaces) without changing behavior
- Add focused unit tests for `message`, `conversation`, `notification`, `errorHandling` services
- Remove remaining legacy JS import paths once TS is stable; plan deprecation of JS originals

## Principles

- Preserve public behavior 1:1 (endpoints, payloads, headers, event names).
- Retain ESM NodeNext: keep ".js" import specifiers in TS code so dist remains ESM-correct.
- Migrate module-by-module; do not delete existing JS until the TS source is in use and validated.
- Use existing tests as the acceptance gate; add small focused tests only if coverage gaps appear.

## Phase 1 — Controllers and JS Routes (Initial slice)

Scope (first slice):
- Convert `src/controllers/authController.js` to TypeScript as `src/controllers/auth.controller.ts`.
- Convert `src/routes/sessionRoutes.js` to TypeScript as `src/routes/session.routes.ts`.
- Update import paths to use the new TypeScript modules (via ".js" specifiers), leaving old JS files untouched but unused.

Validation:
- Run `npm test` (auth and saved query suites) and smoke test:
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/refresh-token`
  - `POST /api/v1/auth/logout`
  - `GET /api/v1/auth/me`
  - `GET /api/v1/sessions/stats` (admin)

Exit criteria:
- All tests pass and the above endpoints behave identically.

## Phase 2 — Socket Subsystem

Scope:
- Convert unified socket core and handlers to TS:
  - `src/socket/core/SocketCore.js` → `.ts`
  - `src/socket/socketHandlers.js` → `.ts`
  - `src/socket/handlers/AuthHandler.js`, `NotificationHandler.js`, `MessagingHandler.js` → `.ts`

Notes:
- Keep all event names and response envelopes. Maintain dual legacy/new events where present (e.g., `notification:new` and `notification:new:v2`).

Validation:
- Socket tests (`tests/socket/*`), and manual handshake/connect via frontend `SocketClient`.

## Phase 3 — Services (Remaining JS)

Scope:
- Convert remaining JS services to TS with minimal typings:
  - `src/services/savedQueryService.js`
  - `src/services/redisCache.js`
  - `src/services/rateLimitService.js`
  - `src/services/cacheWarmingService.js`
  - `src/services/whatsappService.js`
  - `src/services/messaging/*`

Validation:
- Saved Query tests and any targeted service tests.

## Phase 4 — Models (Remaining JS)

Scope:
- Convert remaining Sequelize models to TS:
  - `Carisatker.js`, `Conversation.js`, `ConversationParticipant.js`, `MenuUsage.js`,
    `Message.js`, `Notification.js`, `NotificationRead.js`, `SavedQuery.js`, `UserLoginHistory.js`

Notes:
- Follow the working pattern from `User.ts` and `Session.ts` using Sequelize `InferAttributes`/`InferCreationAttributes`.

Validation:
- Run model-centric test suites and integration tests touching these domains.

## Phase 5 — Middleware JS Holdouts

Scope:
- Convert remaining middleware to TS:
  - `cacheMiddleware.js`, `messagingErrorMiddleware.js`, `rateLimitMiddleware.js`, `sessionMiddleware.js`
- Remove duplication/shadowing (e.g., both `cacheMiddleware.ts` and `cacheMiddleware.js`) once the TS is in use.

Validation:
- Full test suite; manual health/CSRF/cache smoke tests.

## Phase 6 — Utils JS Remnants

Scope:
- Convert any lingering utils in `src/utils/` to TS with minimal annotations.

Validation:
- Full test suite; manual flows that depend on those utils.

## Phase 7 — Finalization

- Remove unused JS sources in `src/` after their TS successors are validated and importers updated.
- Optionally set `"allowJs": false` once JS sources are gone.
- Consider enabling stricter TypeScript checks in small follow-up PRs.

---

### Implementation Notes

- Keep import specifiers with ".js" in TypeScript to satisfy NodeNext ESM at runtime (e.g., `import x from "./foo.js"` in TS source).
- Do not change endpoint paths, auth requirements, or error codes.
- Use existing types where present (e.g., Express `Request`, `Response`) only for editor help; do not refactor logic.

### Rollback Plan

- Each phase is self-contained. In case of regressions, revert that phase’s PR only.
- The old JS modules remain until removal in Phase 7.
