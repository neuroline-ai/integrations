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
const input = { postcode: "1071 xx", house_number: 1 };

function mockAddresses(...numbers: string[]) {
  const docs = numbers.map((huis_nlt) => ({
    weergavenaam: `Museumstraat ${huis_nlt}, 1071XX Amsterdam`,
    straatnaam: "Museumstraat",
    huisnummer: 1,
    huis_nlt,
    postcode: "1071XX",
    woonplaatsnaam: "Amsterdam",
  }));
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(() =>
      Promise.resolve(Response.json({ response: { docs } })),
    );
  vi.stubGlobal("fetch", request);
  return request;
}

function searchParams(url: Parameters<typeof fetch>[0]) {
  return new URL(url instanceof Request ? url.url : url).searchParams;
}

test("PDOK needs no secrets or setup requests", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  expect(getIntegrationAuth("pdok").type).toBe("none");
  expect(getIntegrationSetup("pdok")).toEqual({
    credentials: [],
    config: [],
  });
  expect(integrationProviderCatalog).toContainEqual(
    expect.objectContaining({
      provider: "pdok",
      category: "knowledge",
      authType: "none",
    }),
  );
  await expect(configureIntegration("pdok", context)).resolves.toEqual(context);
  await expect(
    configureIntegration("pdok", {
      ...context,
      credentials: { apiKey: "unexpected" },
    }),
  ).rejects.toMatchObject({ code: "invalid_credentials" });
  expect(request).not.toHaveBeenCalled();
});

test("exact lookup filters by postcode and number and disambiguates additions", async () => {
  const request = mockAddresses("1A", "1", "1-1A");
  await expect(execute("pdok.get_address", context, input)).resolves.toEqual({
    status: "ambiguous",
  });
  const [url, options] = request.mock.calls[0]!;
  expect(searchParams(url).getAll("fq")).toEqual([
    "type:adres",
    "postcode:1071XX",
    "huisnummer:1",
  ]);
  expect(options?.headers).toBeUndefined();
  await expect(
    execute("pdok.get_address", context, { ...input, addition: "" }),
  ).resolves.toMatchObject({
    status: "found",
    address: "Museumstraat 1, 1071XX Amsterdam",
    addition: "",
  });
  const [plainUrl] = request.mock.calls[1]!;
  const filters = searchParams(plainUrl).getAll("fq");
  expect(filters).toContain("-huisletter:*");
  expect(filters).toContain("-huisnummertoevoeging:*");
  await expect(
    execute("pdok.get_address", context, { ...input, addition: "a" }),
  ).resolves.toEqual({
    status: "found",
    address: "Museumstraat 1A, 1071XX Amsterdam",
    street: "Museumstraat",
    house_number: 1,
    addition: "A",
    postcode: "1071XX",
    city: "Amsterdam",
  });
  await expect(
    execute("pdok.get_address", context, { ...input, addition: "B" }),
  ).resolves.toEqual({
    status: "not_found",
  });
});

test("a confirmed bare number never resolves to a suffixed address", async () => {
  mockAddresses("1A");
  await expect(
    execute("pdok.get_address", context, { ...input, addition: "" }),
  ).resolves.toEqual({ status: "not_found" });
});

test.each([
  ["bis", "1-BS", "BS"],
  ["bs", "1-BIS", "BIS"],
  ["A bis", "1A-BS", "A-BS"],
  ["a-bs", "1A-BIS", "A-BIS"],
])(
  "lookup accepts %s for house number %s",
  async (addition, houseNumber, registered) => {
    const request = mockAddresses(houseNumber, "1-BS2");
    await expect(
      execute("pdok.get_address", context, { ...input, addition }),
    ).resolves.toMatchObject({ status: "found", addition: registered });
    const [url] = request.mock.calls[0]!;
    const filters = searchParams(url).getAll("fq");
    expect(filters.includes("-(huisletter:* AND huisnummertoevoeging:*)")).toBe(
      !registered.includes("-"),
    );
    expect(filters.join(" ")).toContain(`huis_nlt:"${houseNumber}"`);
  },
);

test.each(["Kerkstraat 1, 's-Hertogenbosch", "Dorpsstraat Bergen (NH)"])(
  "search sends %s as one query and caps suggestions",
  async (query) => {
    const docs = Array.from({ length: 6 }, (_, index) => ({
      weergavenaam: `Street ${index}`,
    }));
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ response: { docs } }));
    vi.stubGlobal("fetch", request);
    await expect(
      execute("pdok.search_address", context, { query }),
    ).resolves.toEqual(docs.slice(0, 5).map((doc) => doc.weergavenaam));
    const [url] = request.mock.calls[0]!;
    const params = searchParams(url);
    expect(params.get("q")).toBe(query);
    expect(params.getAll("fq")).toContain("type:adres");
  },
);

test("invalid inputs and cancelled calls never reach PDOK", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await expect(
    execute("pdok.get_address", context, { ...input, postcode: "*:*" }),
  ).rejects.toMatchObject({ code: "invalid_input" });
  await expect(
    execute(
      "pdok.search_address",
      { ...context, signal: AbortSignal.abort() },
      { query: "Dam" },
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(request).not.toHaveBeenCalled();
});

test("preserves cancellation while reading the PDOK response", async () => {
  const error = new DOMException("Aborted", "AbortError");
  const body = new ReadableStream({
    pull: (controller) => controller.error(error),
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
  await expect(execute("pdok.get_address", context, input)).rejects.toBe(error);
});

test("malformed results and HTTP errors are distinct from an empty search", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response("invalid"))
      .mockResolvedValueOnce(new Response("failed", { status: 503 })),
  );
  await expect(
    execute("pdok.get_address", context, input),
  ).rejects.toMatchObject({
    code: "invalid_provider_response",
  });
  await expect(
    execute("pdok.search_address", context, { query: "Dam" }),
  ).rejects.toMatchObject({
    code: "provider_error",
  });
});
