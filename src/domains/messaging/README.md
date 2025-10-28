# Messaging Domain (Deprecated)

This `domains/messaging` tree is not used by the active runtime.

- The application routes resolve to `src/modules/messaging/*`.
- Several files in this folder assume schema fields that do not exist in the current models (e.g., `conversation_type`).

To avoid drift and future regressions, prefer the consolidated implementation in:

- `src/modules/messaging/controllers/*`
- `src/modules/messaging/services/*`
- `src/socket/*`

If you need functionality from here, port it into `modules/messaging/*` and remove the duplicate from this folder.
