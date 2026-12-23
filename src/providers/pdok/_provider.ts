import { z } from "zod";
import { defineProvider, IntegrationError } from "../../core.ts";

export default defineProvider({
  name: "PDOK",
  category: "knowledge",
  description: {
    en: "Look up Dutch addresses by postcode and house number or search by street and town.",
    nl: "Zoek Nederlandse adressen op met postcode en huisnummer of zoek op straat en woonplaats.",
  },
  auth: { type: "none", schema: z.strictObject({}) },
  config: z.strictObject({}),
  async response(response) {
    if (!response.ok)
      throw new IntegrationError(
        response.status === 429 ? "provider_rate_limited" : "provider_error",
        `PDOK request failed (${response.status})`,
      );
    try {
      return await response.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new IntegrationError(
        "invalid_provider_response",
        "PDOK returned invalid JSON",
      );
    }
  },
});
