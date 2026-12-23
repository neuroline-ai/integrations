# @neuroline/integrations

## 0.6.0

### Minor Changes

- 41c180a: Expose `optional: true` for explicitly optional action arguments in the server and browser catalogs. Agents can now omit `pdok.get_address`'s `addition` when the caller hasn't confirmed it.

## 0.5.0

### Minor Changes

- 9a047b3: Agents can now look up Dutch vehicles and addresses without an API key.

  - `rdw.get_vehicle` looks up a Dutch license plate and returns vehicle details, including the APK expiry date when available.
  - `pdok.get_address` finds an address by postcode and house number. If several addresses match, it returns `ambiguous` so the agent can ask for the house number addition.
  - `pdok.search_address` suggests up to five addresses when the caller only knows the street and town.

  Both providers use the new `none` authentication mode. Pass `credentials: {}` during setup and execution.

## 0.4.0

### Minor Changes

- 511f75b: expose configurations

## 0.3.0

### Minor Changes

- c5622bf: export list of provider IDs

## 0.2.0

### Minor Changes

- f294c65: Require Node.js 24 or newer. Node.js 22 is no longer supported.
