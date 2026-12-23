import { afterEach, expect, expectTypeOf, test, vi } from "vitest";
import {
  configureIntegration,
  execute,
  integrationTools,
  isIntegrationConfigured,
  previewIntegration,
  type IntegrationActionId,
  type IntegrationProviderId,
} from "@neuroline/integrations";

afterEach(() => vi.unstubAllGlobals());

test("Cal.com connects without resource selection or rewriting tool parameters", async () => {
  expectTypeOf<"calcom.create_booking">().toMatchTypeOf<IntegrationActionId>();
  expectTypeOf<"calcom">().toMatchTypeOf<IntegrationProviderId>();
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json({ status: "success", data: { id: 123 } })),
  );
  vi.stubGlobal("fetch", fetchMock);
  await expect(
    previewIntegration("calcom", { credentials: { apiKey: "secret" } }),
  ).resolves.toEqual({});
  await expect(
    configureIntegration("calcom", {
      credentials: { apiKey: " secret " },
      config: {},
    }),
  ).resolves.toEqual({ credentials: { apiKey: "secret" }, config: {} });
  await expect(
    configureIntegration("calcom", {
      credentials: { apiKey: "secret" },
      config: { calendar: { id: "123" } },
    }),
  ).rejects.toMatchObject({ code: "invalid_config" });
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.cal.com/v2/me",
    expect.objectContaining({
      headers: { Authorization: "Bearer secret" },
      signal: expect.any(AbortSignal) as unknown,
    }),
  );
  expect(isIntegrationConfigured("calcom", {})).toBe(true);
  expect(isIntegrationConfigured("calcom", { eventTypes: [] })).toBe(false);
  expect(
    integrationTools("calcom").find(({ name }) => name === "create_booking")
      ?.args,
  ).toContainEqual({
    name: "event_type_id",
    type: "string",
    description: "Exact Cal.com event type ID.",
  });
});

test.each([401, 403])(
  "Cal.com setup rejects invalid credentials (%s)",
  async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(Response.json({ status: "error" }, { status })),
      ),
    );
    await expect(
      configureIntegration("calcom", {
        credentials: { apiKey: "invalid" },
        config: {},
      }),
    ).rejects.toMatchObject({ code: "provider_authentication_failed" });
  },
);

test.each(["list_slots", "list_bookings", "create_booking"])(
  "Cal.com %s requires and forwards the function's event type",
  async (name) => {
    const input =
      name === "create_booking"
        ? {
            start: "2026-09-05T09:00:00Z",
            attendee_name: "Ada",
            attendee_phone: "+31612345678",
            time_zone: "Europe/Amsterdam",
          }
        : name === "list_slots"
          ? {
              start: "2026-09-05T09:00:00Z",
              end: "2026-09-05T10:00:00Z",
              time_zone: "Europe/Amsterdam",
            }
          : {};
    const data =
      name === "list_slots"
        ? {
            "2026-09-05": [
              { start: "2026-09-05T09:00:00Z", end: "2026-09-05T09:30:00Z" },
            ],
          }
        : [{ uid: "booking" }];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(new Response(JSON.stringify({ data }))),
      );
    vi.stubGlobal("fetch", fetchMock);
    const context = { credentials: { apiKey: "secret" }, config: {} };
    await expect(
      execute(`calcom.${name}`, context, input),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
    for (const event_type_id of ["123", "456"]) {
      await execute(`calcom.${name}`, context, { ...input, event_type_id });
      const [url, request] = fetchMock.mock.calls.at(-1)!;
      if (name === "create_booking")
        expect(JSON.parse(request!.body as string) as unknown).toMatchObject({
          eventTypeId: Number(event_type_id),
        });
      else
        expect(
          new URL(url instanceof Request ? url.url : url).searchParams.get(
            "eventTypeId",
          ),
        ).toBe(event_type_id);
    }
  },
);

test.each(["cancel_booking", "reschedule_booking"])(
  "Cal.com %s acts directly on the supplied booking UID",
  async (name) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { uid: "booking" } })),
      );
    vi.stubGlobal("fetch", fetchMock);
    await execute(
      `calcom.${name}`,
      { credentials: { apiKey: "secret" }, config: {} },
      name === "cancel_booking"
        ? { booking_uid: "booking" }
        : { booking_uid: "booking", start: "2026-09-05T09:00:00Z" },
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]).toEqual([
      expect.stringContaining(
        `/bookings/booking/${name === "cancel_booking" ? "cancel" : "reschedule"}`,
      ),
      expect.objectContaining({ method: "POST" }),
    ]);
  },
);
