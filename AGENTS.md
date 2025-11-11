# Repository Guidelines

## Project Structure & Module Organization
TypeScript sources live in `src/`, split by responsibility: `modules/` and `domains/` hold high-level features, `services/`, `repositories/`, and `utils/` expose shared logic, while `routes/` and `middleware/` wire HTTP entry points. Reusable configuration sits under `src/config/` and `src/core/`. Database artifacts are versioned in `migrations/` (SQL) and `src/migrations/` (TypeScript helpers). Automated scripts (seeding, data transforms, secret handling) reside in `scripts/`. Runtime assets such as SSL certs and uploads stay in `ssl/` and `src/uploads/`. Jest suites live in `tests/` with supporting mocks, plus targeted unit fixtures under `src/__tests__/`.

## Build, Test, and Development Commands
- `npm run dev` — watch `src/server.ts` with tsx for local development; use `dev:local` when you need `.env.local`.
- `npm run build` — compile TypeScript to `dist/`; `npm run build:prod` bundles via webpack with production flags.
- `npm start` — serve the compiled app from `dist/`; pair with `start:prod` to validate secrets beforehand.
- `npm test` — execute the full Jest suite (JS and TS tests); narrow scope with `test:unit`, `test:integration`, or `test:e2e`.
- `npm run lint` / `npm run format:check` — enforce ESLint and Prettier rules; run `lint:fix` or `format` to auto-correct.

## Coding Style & Naming Conventions
Adhere to the repository TypeScript configuration (`tsconfig.json`) and ES module imports. Favor 2-space indentation and trailing commas per Prettier defaults. Service classes and repositories use PascalCase filenames (e.g., `UserService.ts`), while helpers remain camelCase (e.g., `dateFormatter.ts`). Exported constants live in SCREAMING_SNAKE_CASE. Always run ESLint before pushing to keep consistent import order and guard against unused symbols.

## Testing Guidelines
Jest is configured via `jest.config.js` with SWC transforms, so tests can be authored in either `.test.js` or `.test.ts`. Place new suites alongside existing files in `tests/` (preferred) or `src/__tests__/` when co-locating with modules. Use descriptive file names such as `featureName.integration.test.ts` to match the targeted npm scripts. Maintain fast unit coverage and add integration or E2E cases when touching cross-module workflows. Capture new fixtures under `tests/__mocks__/` and register them in `tests/setup.js`.

## Commit & Pull Request Guidelines
Follow the established short, imperative commit style (for example, `fix type errors`, `update dependencies`). Squash trivial fixes locally to keep history clean. Every pull request should include: a concise summary of the change, affected routes or services, manual or automated test evidence (`npm test` output or screenshots for Socket.IO flows), and links to Jira/GitHub issues. Highlight any migration or script that must run post-deploy and provide rollback notes when feasible.

## Environment & Security Notes
Load environment variables through `src/config/env.ts`; never import dotenv directly in feature modules. Generate and validate secret bundles with `npm run generate:secrets` and `npm run validate:secrets` before deploying. Keep `.env.*` files, SSL artifacts, and database dumps out of commits. When adding monitoring hooks, reuse the existing `scripts/monitor-errors.ps1` patterns so the optional PowerShell health monitor keeps working in Windows-based ops environments.
