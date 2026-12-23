---
"@neuroline/integrations": minor
---

Agents can now look up Dutch vehicles and addresses without an API key.

- `rdw.get_vehicle` looks up a Dutch license plate and returns vehicle details, including the APK expiry date when available.
- `pdok.get_address` finds an address by postcode and house number. If several addresses match, it returns `ambiguous` so the agent can ask for the house number addition.
- `pdok.search_address` suggests up to five addresses when the caller only knows the street and town.

Both providers use the new `none` authentication mode. Pass `credentials: {}` during setup and execution.
