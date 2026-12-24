# @melony/firestore

## 0.18.0

### Patch Changes

- Updated dependencies [f00dd3c]
  - @melony/server@0.18.0

## 0.17.0

### Patch Changes

- @melony/server@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [1bfba66]
  - @melony/server@0.16.0

## 0.15.0

### Patch Changes

- @melony/server@0.15.0

## 0.14.0

### Patch Changes

- @melony/server@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [9836215]
  - @melony/server@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [cc70429]
  - @melony/server@0.12.0

## 0.11.0

### Patch Changes

- @melony/server@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [f8b8b50]
  - @melony/server@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [d37cd99]
  - @melony/server@0.9.0

## 0.8.0

### Patch Changes

- @melony/server@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [0fe23cd]
  - @melony/server@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [125a1b1]
  - @melony/server@0.6.0

## 0.5.0

### Minor Changes

- bf0c76d: Website visitors and your own Cloud Run.
  
  - `@melony/server`: `createVisitorChat` runs a website chat for anonymous visitors, with signed visitor tokens bound to allowed origins, CORS for those origins only, per-visitor, per-IP and per-agent daily caps, and replies only (tool calls, results and reasoning are always stripped).
  - `@melony/firestore` (new): Firestore session and usage stores, for Cloud Run and other multi-instance servers.
  - `@melony/widget` (new): the script-tag website chat, served from your own server at `/embed/v1.js`.

### Patch Changes

- Updated dependencies [bf0c76d]
  - @melony/server@0.5.0
