import { z } from "zod";
import { defineProvider, IntegrationError } from "../../core.ts";

export default defineProvider({
  name: "RDW",
  category: "knowledge",
  description: {
    en: "Look up vehicle details and APK expiry dates by Dutch license plate.",
    nl: "Zoek voertuiggegevens en de APK-vervaldatum op met een Nederlands kenteken.",
  },
  auth: { type: "none", schema: z.strictObject({}) },
  config: z.strictObject({}),
  async response(response) {
    if (!response.ok)
      throw new IntegrationError(
        response.status === 429 ? "provider_rate_limited" : "provider_error",
        `RDW request failed (${response.status})`,
      );
    try {
      return await response.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new IntegrationError(
        "invalid_provider_response",
        "RDW returned invalid JSON",
      );
    }
  },
});
