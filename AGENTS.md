# Repository Guidelines

## Project Structure & Module Organization
- `src/` - TypeScript source. Key areas: `server.ts` (entry), `app.ts` (Express app), `config/` (env, db, security, logger), `routes/` (`*.routes.ts`), `modules/` (for example `auth/`, `inquiry-data/`, `saved-queries/`, `messaging/`), `services/`, `repositories/`, `socket/`, `shared/`, `setup/`.
- `tests/` and `src/**/__tests__/` - Jest tests (`*.test.ts|js`).
- `migrations/` (SQL) and `src/migrations/` - database migrations.
- `scripts/` - maintenance, migrations, monitoring; for example `npm run validate:secrets`.
- Build output in `dist/`.

## Build, Test, and Development Commands
- `npm run dev` - start local dev (tsx watch on `src/server.ts`).
- `npm run build` - compile TS to `dist/` (tsc).  `npm run build:prod` - webpack production bundle.
- `npm start` / `npm run start:prod` - run compiled server; `start:prod` also validates secrets.
- `npm test` - run Jest. Useful scopes: `test:auth`, `test:unit`, `test:integration`, `test:e2e`, `test:saved-queries`.
- `npm run lint` / `lint:fix` - ESLint.  `npm run format` / `format:check` - Prettier.

## Coding Style & Naming Conventions
- TypeScript (strict, ESM). Prettier enforces: 2-space indent, semicolons, printWidth 100, double quotes.
- ESLint (flat config) with light rules; treat warnings as items to fix before PR.
- Filenames: kebab-case for utilities/modules (for example `query-validation.service.ts`); PascalCase allowed for class-centric files (for example `CacheService.ts`).
- Suffixes: routes -> `.routes.ts`, services -> `.service.ts`, controllers -> `.controller.ts`.
- Naming: Classes/Interfaces PascalCase; functions/vars camelCase; constants UPPER_SNAKE.

## Testing Guidelines
- Framework: Jest + `@swc/jest` (and Supertest for HTTP). Tests live in `tests/` or `__tests__/`; name `*.test.ts`.
- Coverage: enable via `COVERAGE=true npm test`. When enabled, global thresholds target ~80% (see `jest.config.js`).
- Test setup: `tests/setup.js` runs automatically.

## Commit & Pull Request Guidelines
- Use imperative, Conventional Commit style: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`.
  - Example: `feat(auth): add device fingerprint checks`.
- PRs must include: concise summary, rationale, affected areas, run steps, tests added/updated, and curl examples for new endpoints.
- Before requesting review: run `lint`, `format`, `build`, and relevant `test:*` scripts.

## Security & Configuration Tips
- Do not commit secrets. Use `.env.example` and `.env.production.template` as references. Local dev: `ENV_FILE=.env.local npm run dev`.
- Validate required keys with `npm run validate:secrets`.
- SSL materials in `ssl/` are for local/testing only; do not add or replace certs in VCS.
