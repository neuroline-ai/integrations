import { z } from "zod";
import { defineAction, IntegrationError } from "../../core.ts";
import provider from "./_provider.ts";

export default defineAction(provider, {
  description:
    "Look up a vehicle by Dutch license plate. Returns null when no match was found.",
  input: z.strictObject({
    license_plate: z
      .string()
      .max(24)
      .toUpperCase()
      .transform((value) => value.replace(/[-\s]/gu, ""))
      .pipe(z.string().regex(/^[A-Z0-9]{6}$/u))
      .describe("Dutch license plate, with or without spaces and hyphens."),
  }),
  async execute({ input, signal }) {
    const params = new URLSearchParams({
      kenteken: input.license_plate,
      $select:
        "kenteken,voertuigsoort,merk,handelsbenaming,eerste_kleur,datum_eerste_toelating_dt,vervaldatum_apk_dt",
      $limit: "1",
    });
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    requestSignal.throwIfAborted();
    const response = await fetch(
      `https://opendata.rdw.nl/resource/m9d7-ebf2.json?${params.toString()}`,
      { signal: requestSignal },
    );
    const result = z
      .array(
        z.object({
          kenteken: z.literal(input.license_plate),
          voertuigsoort: z.string().min(1),
          merk: z.string().min(1),
          handelsbenaming: z.string().optional(),
          eerste_kleur: z.string().optional(),
          datum_eerste_toelating_dt: z.iso.datetime({ local: true }).optional(),
          vervaldatum_apk_dt: z.iso.datetime({ local: true }).optional(),
        }),
      )
      .max(1)
      .safeParse(await provider.response(response));
    if (!result.success)
      throw new IntegrationError(
        "invalid_provider_response",
        "RDW returned an invalid response",
      );
    const [row] = result.data;
    if (!row) return null;
    return {
      license_plate: row.kenteken,
      vehicle_type: row.voertuigsoort,
      make: row.merk,
      model: row.handelsbenaming,
      color: row.eerste_kleur,
      first_registration_date: row.datum_eerste_toelating_dt?.slice(0, 10),
      apk_expiry_date: row.vervaldatum_apk_dt?.slice(0, 10),
    };
  },
});
