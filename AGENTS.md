# Agents

Read [CONSTITUTION.md](./CONSTITUTION.md) before proposing any API, UI, data-model or deployment change. It is binding product law. If a change would break it, stop and ask Dato. Don't work around it in code.

Read [docs/delivery.md](./docs/delivery.md) before any work for a specific customer. It covers how the agency onboards, builds, deploys and hands over.

- **Related folders (siblings of this repo):**
  - `../melony-agency` holds `PHILOSOPHY.md` (what the agency believes) and `BRAND.md` (look and voice). Copy and UI must follow them.
  - `../melony-chat` is the hosted chat UI and website embed. It has its own constitution. Port code from it; don't import from it.
- **Packages:** `@melony/*` in `packages/` always release together at one version. With each change to a package, run `pnpm changeset`. Publishing is `pnpm release`, which the user runs while signed in to npm. Never publish or push without asking.
- **Check before handing off:** `pnpm build && pnpm test && pnpm lint` must pass. Say plainly what you couldn't run, for example a real platform agent or a real Google Cloud deploy.
- **Keep it small.** No new dependencies, packages or options without a reason you can state in one sentence. When two designs both work, pick the smaller one.
