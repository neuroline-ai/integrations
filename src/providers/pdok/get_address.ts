import { z } from "zod";
import { defineAction, IntegrationError } from "../../core.ts";
import provider from "./_provider.ts";

export default defineAction(provider, {
  description:
    "Look up a Dutch address by exact postcode and house number. If ambiguous, ask for the house number addition.",
  input: z.strictObject({
    postcode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[1-9]\d{3} ?[A-Z]{2}$/u)
      .transform((value) => value.replace(" ", ""))
      .describe("Dutch postcode, for example 1071 XX."),
    house_number: z.int().min(1).max(99999).describe("Numeric house number."),
    addition: z
      .string()
      .trim()
      .toUpperCase()
      .max(8)
      .regex(/^(?:[A-Z0-9]+(?:[- ][A-Z0-9]+)?)?$/u)
      .transform((value) => value.replace(" ", "-"))
      .optional()
      .describe(
        "House number addition, e.g. A, A-1 or bis. Omit if unknown. Use an empty string only if the caller confirms there is no addition.",
      ),
  }),
  async execute({ input, signal }) {
    const { postcode, house_number, addition } = input;
    const params = new URLSearchParams({
      q: "*:*",
      fq: "type:adres",
      fl: "weergavenaam,straatnaam,huisnummer,huis_nlt,postcode,woonplaatsnaam",
      // shortcut: check up to 100 candidates for an addition, paginate if exact matches fall beyond that.
      rows: addition ? "100" : "2",
    });
    params.append("fq", `postcode:${postcode}`);
    params.append("fq", `huisnummer:${house_number}`);
    const exactNumbers: string[] = [];
    if (addition === "") {
      params.append("fq", "-huisletter:*");
      params.append("fq", "-huisnummertoevoeging:*");
      exactNumbers.push(String(house_number));
    } else if (addition) {
      if (!addition.includes("-"))
        params.append("fq", "-(huisletter:* AND huisnummertoevoeging:*)");
      const alias = addition.replace(/\bBI?S$/u, (part) =>
        part === "BIS" ? "BS" : "BIS",
      );
      for (const suffix of new Set([addition, alias]))
        exactNumbers.push(
          `${house_number}${suffix}`,
          `${house_number}-${suffix}`,
        );
      params.append(
        "fq",
        `(${exactNumbers.map((value) => `huis_nlt:"${value}"`).join(" OR ")})`,
      );
    }
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    requestSignal.throwIfAborted();
    const response = await fetch(
      `https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?${params.toString()}`,
      { signal: requestSignal },
    );
    const result = z
      .object({
        response: z.object({
          docs: z.array(
            z.object({
              weergavenaam: z.string().min(1),
              straatnaam: z.string().min(1),
              huisnummer: z.literal(house_number),
              huis_nlt: z.string().startsWith(String(house_number)),
              postcode: z.literal(postcode),
              woonplaatsnaam: z.string().min(1),
            }),
          ),
        }),
      })
      .safeParse(await provider.response(response));
    if (!result.success)
      throw new IntegrationError(
        "invalid_provider_response",
        "PDOK returned an invalid response",
      );

    // PDOK also matches individual parts of house numbers, e.g. 1A inside 1-1A.
    const matches = result.data.response.docs.filter(
      ({ huis_nlt }) =>
        addition === undefined || exactNumbers.includes(huis_nlt.toUpperCase()),
    );
    const [address] = matches;
    if (!address) return { status: "not_found" };
    if (matches.length > 1) return { status: "ambiguous" };
    return {
      status: "found",
      address: address.weergavenaam,
      street: address.straatnaam,
      house_number,
      addition: address.huis_nlt
        .slice(String(house_number).length)
        .replace(/^-/, ""),
      postcode,
      city: address.woonplaatsnaam,
    };
  },
});
