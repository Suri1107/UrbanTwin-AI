# UrbanTwin AI development handoff

Read PROJECT_STATUS.md and ROADMAP.md before modifying the project. Suraj K's portfolio MVP studies Bengaluru on a zero-cost, 15-day schedule.

- Work in milestone order. Inspect repository state, define observable acceptance checks, implement and run the relevant tests. Record actual results, unverified checks and remaining work.
- Keep one modular FastAPI backend and a TypeScript/React frontend. Add Python analytical modules as their first executable feature lands. Keep long-running ingestion and training outside request handlers.
- Preserve source timestamps, licences, units and provenance. Distinguish measurements, historical records, modelled weather, synthetic traffic or IoT, experimental predictions and simulated outcomes in storage, APIs, charts and exports.
- Keep city observations, user state, simulations and predictions in persistent storage as those features land. Never infer that a registered source has ingested data.
- Support offline demonstrations. Use seeded generation, time-ordered ML evaluation and explicit risk formulas. Use a read-only set of tools for the copilot.
- Respect user work and existing Git history. Use conventional commits, push tested milestones to the official origin, then compare the local commit with the remote ref.
- Keep datasets, model weights, credentials and machine-local config out of Git. Public hosting, paid services and destructive migrations require user approval.
- CI and local commands are in docs/SETUP.md. Update documentation alongside the feature. Tag the release after final acceptance.
