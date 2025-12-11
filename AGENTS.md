# Repository Guidelines

## Project Structure & Module Organization
- Entry point `src/server.ts` loads the Express app from `src/app.ts`.
- Features live in `src/modules/*` (controllers/services); shared helpers in `src/shared` and `src/utils`.
- HTTP glue: routers in `src/routes`, middleware in `src/middleware`, validators in `src/validators`.
- Data: Sequelize models in `src/models`, migrations in `migrations/` driven by `migrate.js`; seeding/one-offs in `scripts/`.
- Realtime handlers in `src/socket`.
- Tests in `tests/`, `src/__tests__`, and `src/tests`; build output in `dist/`.

## Build, Test, and Development Commands
- `npm run dev` — hot-reload server via `tsx watch` (default `.env`).
- `npm run dev:local` — dev with `ENV_FILE=.env.local`.
- `npm run build` — TypeScript → `dist/`; `npm run build:prod` bundles with webpack for prod.
- `npm start` — run compiled server; `npm run start:prod` validates secrets then starts with `NODE_ENV=production`.
- Tests: `npm test` (all); targeted `test:unit`, `test:integration`, `test:e2e`, `test:saved-queries`, `test:coverage`.
- Quality: `npm run lint`, `npm run lint:fix`, `npm run format`, `npm run format:check`.
- Data/secrets: `npm run migrate`, `npm run migrate:saved-queries`, `npm run seed:saved-queries`, `npm run generate:secrets`, `npm run validate:secrets`, `npm run fetch-admin-data`, `npm run build-wilayah`.

## Coding Style & Naming Conventions
- TypeScript + ES modules; prefer `async/await`.
- Prettier enforced (tabWidth 2, printWidth 100, double quotes, semicolons, trailing commas). Run `npm run format` before PRs.
- ESLint light rules; use `logger` for runtime logs; `console` is fine in tests/scripts.
- Naming: `CamelCase` classes/types, `camelCase` variables/functions, `SCREAMING_SNAKE_CASE` env constants. Place feature files under `src/modules/<feature>/<concern>.ts`; test files end with `.test.{ts,js}`.

## Testing Guidelines
- Jest with `@swc/jest`; HTTP specs typically use `supertest`.
- Add unit coverage for new services/controllers; integration for DB flows; e2e for saved-query flows.
- Mirror feature paths in filenames (e.g., `tests/savedQueryModel.test.js`, `src/__tests__/auth/session.test.ts`).
- Run `npm test` (or narrower patterns) before PRs; prefer `test:coverage` for auth/session/security work.

## Commit & Pull Request Guidelines
- Commits mirror history: short, imperative, lower-case verbs (e.g., `fix csrf bugs`).
- PRs: brief summary, linked issue/task, risks/rollback, test commands run, and screenshots for API/UI surfaces when relevant.
- Ensure `npm run lint`, `npm test`, and `npm run validate:secrets` pass before review.

## Security & Configuration Tips
- Environment: load via `.env`; override with `ENV_FILE`. Never commit secrets, SSL keys, or contents of `logs/` and `uploads/`.
- Rotate credentials with `generate:secrets` → `validate:secrets`; keep rate limiting/helmet/csrf enabled in `src/app.ts`.
- For DB changes, run `npm run migrate` locally, note migration IDs in PRs, and coordinate rollout order.
