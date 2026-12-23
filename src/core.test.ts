import { z } from "zod";
import { expect, expectTypeOf, test, vi } from "vitest";
import {
  createIntegrationRuntime,
  defineAction,
  defineProvider,
  setupDefaults,
  setupDependencies,
} from "../dist/core.js";

const base = {
  name: "Example",
  category: "automation",
  description: { en: "An example integration." },
  config: z.strictObject({}),
  response: () => Promise.resolve(null),
} as const;

const example = defineProvider({
  ...base,
  auth: {
    type: "api_key",
    schema: z.strictObject({
      token: z.string(),
      account: z.string(),
    }),
  },
});

const credentials = { token: "secret", account: "example" };

test("credential forms derive names from schemas", () => {
  const runtime = createIntegrationRuntime({}, { example });
  expect(runtime.getIntegrationSetup("example").credentials).toEqual([
    { name: "token", required: true, kind: "text", secret: true },
    { name: "account", required: true, kind: "text", secret: true },
  ]);
});

test("an unfamiliar provider generates resources, conditional settings, defaults and shared dependencies", () => {
  const provider = defineProvider({
    ...example,
    config: z.strictObject({
      workspace: z.strictObject({ id: z.string(), title: z.string() }),
      delivery: z
        .discriminatedUnion("kind", [
          z.strictObject({
            kind: z.literal("local"),
            address: z.string().min(1).max(500),
          }),
          z.strictObject({
            kind: z.literal("remote"),
            service: z.enum(["example_meet"]).meta({ integration: true }),
          }),
        ])
        .default({ kind: "local", address: "Office" }),
      note: z.string().optional(),
    }),
    resources: {
      workspace: { list: () => Promise.resolve([]) },
    },
  });
  const runtime = createIntegrationRuntime({}, { unfamiliar: provider });
  const setup = runtime.getIntegrationSetup("unfamiliar");
  const workspace = { id: "one", title: "Office" };
  const config = setupDefaults(setup.config, { workspace });
  expect(config).toEqual({
    workspace,
    delivery: { kind: "local", address: "Office" },
  });
  expect(setup.config[0]).toEqual({
    name: "workspace",
    kind: "resource",
    required: true,
  });
  const remote = {
    workspace,
    delivery: { kind: "remote", service: "example_meet" },
  };
  expect(setupDependencies(setup.config, remote)).toEqual(
    runtime.getIntegrationDependencies("unfamiliar", remote),
  );
  expect(runtime.getIntegrationDependencies("unfamiliar", remote)).toEqual([
    "example_meet",
  ]);
  expect(setupDefaults(setup.config, remote)).toEqual(remote);
  expect(JSON.stringify(setup)).not.toMatch(
    /label|description|execute|authorizationUrl/u,
  );
});

test("email fields declare their domain resource without provider or config-name conventions", () => {
  const provider = defineProvider({
    ...example,
    config: z.strictObject({
      verifiedDomain: z
        .strictObject({ id: z.string(), title: z.string() })
        .nullable()
        .default(null),
      senderAddress: z.email().meta({ domainField: "verifiedDomain" }),
      note: z.string().default("Keep me"),
    }),
    resources: { verifiedDomain: { list: () => Promise.resolve([]) } },
  });
  const fields = createIntegrationRuntime(
    {},
    { unfamiliar: provider },
  ).getIntegrationSetup("unfamiliar").config;
  expect(fields[1]).toEqual({
    name: "senderAddress",
    kind: "email",
    domainField: "verifiedDomain",
    required: true,
  });
  const domain = { id: "domain", title: "example.com" };
  const config = {
    senderAddress: "hello@EXAMPLE.COM",
    verifiedDomain: { id: "stale", title: "old.example" },
  };
  expect(setupDefaults(fields, config, { verifiedDomain: [domain] })).toEqual({
    ...config,
    verifiedDomain: domain,
    note: "Keep me",
  });
  for (const resources of [[], null]) {
    expect(
      setupDefaults(fields, config, { verifiedDomain: resources }),
    ).toEqual({ ...config, verifiedDomain: null, note: "Keep me" });
  }
  expect(
    setupDefaults(
      fields,
      { senderAddress: "example.com" },
      { verifiedDomain: [domain] },
    ).verifiedDomain,
  ).toBeNull();
  expect(config.verifiedDomain.id).toBe("stale");
});

test.each(["missing", 1, null])(
  "invalid email domain metadata fails generation: %s",
  (domainField) => {
    expect(() =>
      createIntegrationRuntime(
        {},
        {
          unfamiliar: defineProvider({
            ...example,
            config: z.strictObject({ sender: z.email().meta({ domainField }) }),
          }),
        },
      ),
    ).toThrow("Invalid email domain field: sender");
  },
);

test.each([
  z.array(z.string()),
  z.number(),
  z.object({ name: z.string() }),
  z.object({ name: z.string() }).optional(),
  z.union([z.string(), z.boolean()]),
])(
  "unsupported setup shapes fail generation instead of silently hiding settings",
  (field) => {
    expect(() =>
      createIntegrationRuntime(
        {},
        {
          example: defineProvider({
            ...example,
            config: z.strictObject({ unsupported: field }),
          }),
        },
      ),
    ).toThrow("Unsupported integration setup field: unsupported");
  },
);

test("server validation identifies the submitted field without including its value", async () => {
  const runtime = createIntegrationRuntime(
    {},
    {
      example: defineProvider({
        ...example,
        config: z.strictObject({ name: z.string().min(3) }),
      }),
    },
  );
  expect(runtime.isIntegrationConfigured("unknown", {})).toBe(false);
  await expect(
    runtime.configureIntegration("example", {
      credentials,
      config: { name: "x" },
    }),
  ).rejects.toMatchObject({ code: "invalid_config", fields: ["config.name"] });
});

test("provider metadata requires a category and nonempty language descriptions", () => {
  for (const description of [{}, { en: " " }, { "en-US": "Example" }]) {
    expect(() => defineProvider({ ...example, description })).toThrow();
  }
  expect(() =>
    // @ts-expect-error Providers must use one of the supported categories.
    defineProvider({ ...example, category: "unknown" }),
  ).toThrow();
});

test("resource fields follow the config schema and resolve optional and default selections", async () => {
  const room = { id: "room", title: "Meeting room" };
  const resource = z.strictObject({ id: z.string(), title: z.string() });
  const list = vi.fn(() => Promise.resolve([room]));
  const provider = defineProvider({
    ...example,
    config: z.strictObject({
      room: resource.default(room),
      backup: resource.optional(),
    }),
    resources: {
      room: { list },
      backup: { list },
    },
  });
  const runtime = createIntegrationRuntime({}, { example: provider });
  expect(runtime.getIntegrationSetup("example").config).toEqual([
    { name: "room", kind: "resource", required: false, default: room },
    { name: "backup", kind: "resource", required: false },
  ]);
  await expect(
    runtime.configureIntegration("example", {
      credentials,
      config: {},
    }),
  ).resolves.toMatchObject({ config: { room } });
  await expect(
    runtime.configureIntegration("example", {
      credentials,
      config: { room, backup: { ...room, title: "Forged" } },
    }),
  ).resolves.toMatchObject({ config: { room, backup: room } });
  list.mockResolvedValue([]);
  await expect(
    runtime.configureIntegration("example", {
      credentials,
      config: {},
    }),
  ).rejects.toMatchObject({ code: "resource_not_allowed" });
  list.mockResolvedValue([room, room]);
  await expect(
    runtime.previewIntegration("example", {
      credentials,
    }),
  ).rejects.toMatchObject({ code: "invalid_provider_response" });
  expect(() =>
    defineProvider({
      ...provider,
      resources: {
        // @ts-expect-error Resource names must refer to config fields.
        missing: { list },
      },
    }),
  ).toThrow("Unknown integration resource config field: missing");
});

test("action metadata distinguishes optional arguments from defaults", () => {
  const action = defineAction(example, {
    description: "Read a record.",
    input: z.strictObject({
      id: z.string().describe("Record ID"),
      note: z.string().optional().describe("Note"),
      language: z.string().default("en").describe("Language"),
    }),
    execute: () => Promise.resolve(null),
  });
  expect(action.args).toEqual([
    { name: "id", type: "string", description: "Record ID" },
    { name: "note", type: "string", description: "Note", optional: true },
    { name: "language", type: "string", description: "Language" },
  ]);
});

test("actions must use their registered provider", () => {
  const action = defineAction(example, {
    description: "Read a record.",
    input: z.strictObject({}),
    execute: () => Promise.resolve(null),
  });
  expect(() =>
    createIntegrationRuntime(
      { "other.read": action },
      { other: { ...example } },
    ),
  ).toThrow("Invalid provider for integration action: other.read");
});

test("auth modes infer credentials from their schema and reject mixed definitions", () => {
  const anonymous = defineProvider({
    ...base,
    auth: { type: "none", schema: z.strictObject({}) },
  });
  const oauth = defineProvider({
    ...base,
    auth: {
      type: "oauth2",
      schema: z.strictObject({ accessToken: z.string() }),
      clientIdEnv: "CLIENT_ID",
      clientSecretEnv: "CLIENT_SECRET",
      authorizationUrl: "https://example.com/authorize",
      tokenUrl: "https://example.com/token",
      scopes: [],
      toCredentials: ({ accessToken }) => ({ accessToken }),
    },
  });
  expectTypeOf(anonymous.auth.type).toEqualTypeOf<"none">();
  expectTypeOf<typeof example.auth.schema>().not.toMatchTypeOf<
    typeof anonymous.auth.schema
  >();
  expectTypeOf(example.auth.type).toEqualTypeOf<"api_key">();
  expectTypeOf(oauth.auth.type).toEqualTypeOf<"oauth2">();
  expectTypeOf<typeof oauth.auth.toCredentials>().returns.toEqualTypeOf<{
    accessToken: string;
  }>();
  expectTypeOf<{
    type: "api_key";
    schema: typeof example.auth.schema;
  }>().toMatchTypeOf<typeof example.auth>();
  expectTypeOf<{
    type: "oauth2";
    schema: typeof oauth.auth.schema;
  }>().not.toMatchTypeOf<typeof oauth.auth>();

  defineProvider({
    ...oauth,
    auth: {
      ...oauth.auth,
      // @ts-expect-error OAuth mappings must return every credential in the schema.
      toCredentials: () => ({}),
    },
  });
  defineProvider({
    ...oauth,
    auth: {
      ...oauth.auth,
      // @ts-expect-error Fields are derived, never declared separately.
      fields: [],
    },
  });
  defineProvider({
    ...example,
    auth: {
      ...example.auth,
      // @ts-expect-error API-key fields also come from schema metadata.
      fields: [],
    },
  });
});
