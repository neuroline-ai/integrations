import {
  configureIntegration,
  execute,
  getIntegrationAuth,
  getIntegrationSetup,
} from "@neuroline/integrations";
import { integrationProviderCatalog } from "@neuroline/integrations/browser";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

const context = { credentials: {}, config: {} };
const input = { license_plate: " ab-12 cd " };

test("RDW needs no secrets or setup requests", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  expect(getIntegrationAuth("rdw").type).toBe("none");
  expect(getIntegrationSetup("rdw")).toEqual({
    credentials: [],
    config: [],
  });
  expect(integrationProviderCatalog).toContainEqual(
    expect.objectContaining({
      provider: "rdw",
      category: "knowledge",
      authType: "none",
    }),
  );
  await expect(configureIntegration("rdw", context)).resolves.toEqual(context);
  await expect(
    configureIntegration("rdw", {
      ...context,
      credentials: { apiKey: "unexpected" },
    }),
  ).rejects.toMatchObject({ code: "invalid_credentials" });
  expect(request).not.toHaveBeenCalled();
});

test("looks up one normalized plate without credentials and returns vehicle details", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json([
      {
        kenteken: "AB12CD",
        voertuigsoort: "Personenauto",
        merk: "VOLVO",
        handelsbenaming: "V60",
        eerste_kleur: "GRIJS",
        datum_eerste_toelating_dt: "2012-03-30T00:00:00.000",
        vervaldatum_apk_dt: "2027-04-13T00:00:00.000",
        irrelevant: true,
      },
    ]),
  );
  vi.stubGlobal("fetch", request);
  await expect(execute("rdw.get_vehicle", context, input)).resolves.toEqual({
    license_plate: "AB12CD",
    vehicle_type: "Personenauto",
    make: "VOLVO",
    model: "V60",
    color: "GRIJS",
    first_registration_date: "2012-03-30",
    apk_expiry_date: "2027-04-13",
  });
  const [url, options] = request.mock.calls[0]!;
  expect(url).toMatch(
    /^https:\/\/opendata\.rdw\.nl\/resource\/m9d7-ebf2\.json\?kenteken=AB12CD&/u,
  );
  expect(options?.headers).toBeUndefined();
});

test("preserves timeouts while reading the RDW response", async () => {
  const error = new DOMException("Timed out", "TimeoutError");
  const body = new ReadableStream({
    pull: (controller) => controller.error(error),
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
  await expect(execute("rdw.get_vehicle", context, input)).rejects.toBe(error);
});

test("distinguishes no match, invalid responses and throttling", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response("invalid"))
      .mockResolvedValueOnce(
        Response.json([
          { kenteken: "OTHER1", merk: "VW", voertuigsoort: "Auto" },
        ]),
      )
      .mockResolvedValueOnce(new Response("busy", { status: 429 })),
  );
  await expect(execute("rdw.get_vehicle", context, input)).resolves.toBeNull();
  await expect(
    execute("rdw.get_vehicle", context, input),
  ).rejects.toMatchObject({
    code: "invalid_provider_response",
  });
  await expect(
    execute("rdw.get_vehicle", context, input),
  ).rejects.toMatchObject({
    code: "invalid_provider_response",
  });
  await expect(
    execute("rdw.get_vehicle", context, input),
  ).rejects.toMatchObject({
    code: "provider_rate_limited",
  });
});

test("rejects malformed plates before fetching", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await expect(
    execute("rdw.get_vehicle", context, { license_plate: "AB!12" }),
  ).rejects.toMatchObject({ code: "invalid_input" });
  expect(request).not.toHaveBeenCalled();
});
