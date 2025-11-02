# Repository Guidelines

## Project Structure & Module Organization
TypeScript sources live under `src`, with `src/server.ts` bootstrapping the Express app and `src/routes`, `src/modules`, and `src/services` encapsulating feature logic. Shared helpers sit in `src/shared` and `src/utils`, while domain-specific logic is grouped under `src/domains`. Database definitions and migrations are split between `migrations/` (SQL and Sequelize artifacts) and `src/migrations/` (programmatic tasks). Long-running scripts and utilities belong in `scripts/`, and integration fixtures live in `tests/` alongside Jest suites and mocks. Build artifacts are emitted to `dist/`, which should remain generated-only.

## Build, Test, and Development Commands
Use `npm run dev` (or `npm run dev:local` when loading `.env.local`) for a hot-reloading server. `npm run build` compiles TypeScript to `dist/`, while `npm run build:prod` bundles with Webpack for tighter deployments. Start the compiled server via `npm start` or `npm run start:prod` after validating secrets. Key hygiene commands include `npm run lint`, `npm run lint:fix`, `npm run format:check`, and `npm run format`.

## Coding Style & Naming Conventions
Formatting is enforced by Prettier (`tabWidth: 2`, `printWidth: 100`, double quotes, required semicolons). ESLint (see `eslint.config.mjs`) checks for TypeScript best practices; fix violations before committing. Name files by role—controllers as `*.controller.ts`, services as `*.service.ts`, validators as `*.validator.ts`, and tests as `*.test.ts`. Keep modules cohesive by exporting from an `index.ts` within each folder and prefer named exports over defaults.

## Testing Guidelines
Jest is configured in `jest.config.js` with SWC for TypeScript. Run the full suite with `npm test`; target areas via helpers such as `npm run test:unit`, `npm run test:integration`, or `npm run test:e2e`. Coverage for saved queries is available with `npm run test:coverage`. Place new integration suites in `tests/` (mirroring feature folders) and co-locate fast unit tests alongside code under `src/__tests__`. Name files with the `*.test.ts` suffix and keep fixtures under `tests/__mocks__`. Ensure migrations and scripts include smoke tests when practical.

## Commit & Pull Request Guidelines
Follow the repository’s short, imperative commit style (`add update epa rekap route`, `fix type errors`). Reference related issue IDs when available and limit subject lines to 72 characters. For pull requests, summarize the change, list validation steps (e.g., `npm test`, `npm run lint`), and attach screenshots or logs for UI or API changes. Call out database migrations, new environment variables, and rollout considerations in the description.

## Security & Configuration Tips
Secrets are managed through `.env` files; generate placeholders with `npm run generate:secrets` and validate them via `npm run validate:secrets` before deployment. TLS certificates used for local HTTPS sit under `ssl/`. Avoid committing secrets or generated logs inside `logs/`, and prefer sanitized fixtures when sharing data.
