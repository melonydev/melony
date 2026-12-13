# Changesets

Record a release note with every change to a published package:

```bash
pnpm changeset
```

`@melony/core`, `@melony/server` and `@melony/react` are a fixed group: they always release together at the same version. On merge to `main`, the release workflow opens a "Version packages" pull request; merging that pull request publishes to npm.
