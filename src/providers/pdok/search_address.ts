import { z } from "zod";
import { defineAction, IntegrationError } from "../../core.ts";
import provider from "./_provider.ts";

export default defineAction(provider, {
  description:
    "Find up to five Dutch address suggestions. Confirm the address with the caller before using it.",
  input: z.strictObject({
    query: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[\p{L}\p{M}\d .,'’&()/-]+$/u)
      .describe(
        "Street, house number if known, and town, e.g. Museumstraat 1 Amsterdam.",
      ),
  }),
  async execute({ input, signal }) {
    const params = new URLSearchParams({
      q: input.query,
      fq: "type:adres",
      fl: "weergavenaam",
      rows: "5",
    });
    params.append("fq", "postcode:*");
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    requestSignal.throwIfAborted();
    const response = await fetch(
      `https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?${params.toString()}`,
      { signal: requestSignal },
    );
    const result = z
      .object({
        response: z.object({
          docs: z.array(z.object({ weergavenaam: z.string().min(1) })),
        }),
      })
      .safeParse(await provider.response(response));
    if (!result.success)
      throw new IntegrationError(
        "invalid_provider_response",
        "PDOK returned an invalid response",
      );
    return result.data.response.docs.slice(0, 5).map((doc) => doc.weergavenaam);
  },
});
