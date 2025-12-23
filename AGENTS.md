# Repository Guidelines

## Project Structure & Module Organization
The backend lives in `src/` and is organized by layer and feature. Key folders:
- `src/config/`, `src/setup/`: app bootstrap and configuration.
- `src/middleware/`, `src/validators/`: request validation and security.
- `src/modules/<feature>/`: feature domains (auth, dashboard, messaging, inquiry, analytics, epa).
- `src/services/`, `src/shared/`, `src/utils/`: reusable business logic and helpers.
- `src/models/`, `src/routes/`, `src/socket/`: data models, API routes, and Socket.IO events.
Other folders: `tests/` (Jest tests + `__mocks__/`), `migrations/`, `scripts/`, `dist/` (build output), `logs/`, `ssl/`.

## Build, Test, and Development Commands
- `npm run dev`: run the TypeScript server with hot reload.
- `npm run dev:local`: same, but loads `.env.local`.
- `npm run build` then `npm run start`: compile to `dist/` and run production.
- `npm run start:prod`: validate secrets before starting.
- `npm test`: full Jest suite; targeted runs: `npm run test:unit`, `test:integration`, `test:e2e`, `test:auth`.
- `npm run lint`, `npm run format`, `npm run typecheck`: code quality.
- `npm run migrate` / `migrate:saved-queries` / `seed:saved-queries`: database changes and seeds.

## Coding Style & Naming Conventions
Formatting is enforced by Prettier: 2-space indentation, semicolons, double quotes, trailing commas, print width 100. ESLint uses the flat config with TypeScript rules; `console.warn/error/info` are allowed. Use ESM imports and keep feature code inside `src/modules/<feature>/`. Test files are named `*.test.ts` or `*.test.js` under `tests/` or `__tests__/`.

## Testing Guidelines
Jest runs in Node and uses `tests/setup.js`. Coverage thresholds (80% global; higher for saved-query files) apply when `COVERAGE=true` is set, e.g. `COVERAGE=true npm test`. Use `npm run test:coverage` for saved-query coverage reports and prefer `--runInBand` for integration-heavy tests.

## Commit & Pull Request Guidelines
Recent commits are short, lowercase, and imperative (e.g., `fix ...`, `edit ...`, `perbaikan`). Keep messages concise and focused on one change. PRs should include a brief summary, tests run, and notes for API or database changes (migrations, env var additions, and rollout steps). Include example requests/responses when endpoints change.

## Security & Configuration Tips
Copy `.env.example` to `.env.local`, never commit secrets, and use `npm run generate:secrets` / `npm run validate:secrets` for rotation and checks. The app expects PostgreSQL (dual DB) and Redis locally; default port is `88`.
