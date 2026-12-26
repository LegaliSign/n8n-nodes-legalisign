import type { IDataObject, IExecuteFunctions } from "n8n-workflow";
import { describe, expect, it, vi } from "vitest";

import { operations } from "./operations";

type Request = { method: string; url: string };

const PARAMETERS: IDataObject = {
  binaryFields: "data",
  signersMode: "json",
  signersJson: [{ name: "Ada", email: "ada@example.com" }],
  placement: "auto",
  additionalFields: {},
};

// Answers like the API, except on the requests that `failures` lists.
function contextWith(
  failures: Record<string, number>,
  parameters: IDataObject = {},
  status = "draft",
) {
  const calls: string[] = [];
  const values = { ...PARAMETERS, ...parameters };
  const context = {
    getNode: () => ({ name: "LegaliSign", type: "legaliSign", parameters: {} }),
    getNodeParameter: (name: string) => values[name],
    getCredentials: async () => ({ baseUrl: "https://example.test" }),
    helpers: {
      assertBinaryData: () => ({ fileName: "lease.pdf" }),
      getBinaryDataBuffer: async () => Buffer.from("%PDF-1.7"),
      httpRequestWithAuthentication: vi.fn(
        async (_name: string, { method, url }: Request) => {
          const call = `${method} ${url.replace("https://example.test/api/v1", "")}`;
          calls.push(call);
          if (failures[call]) {
            throw Object.assign(new Error("Request failed"), {
              response: { status: failures[call], data: {} },
            });
          }
          return { envelopeId: "env-1", documentId: "doc-1", id: "env-1", status };
        },
      ),
    },
  } as unknown as IExecuteFunctions;
  return { context, calls };
}

const { createAndSend, get } = operations.envelope;

describe("createAndSend", () => {
  it("creates, configures, sends, then reads the envelope", async () => {
    const { context, calls } = contextWith({});
    await createAndSend(context, 0);
    expect(calls).toEqual([
      "POST /envelopes",
      "PUT /envelopes/env-1/configuration",
      "POST /envelopes/env-1/send",
      "GET /envelopes/env-1",
    ]);
  });

  it("deletes the draft when LegaliSign refuses it", async () => {
    const { context, calls } = contextWith({
      "PUT /envelopes/env-1/configuration": 400,
    });
    await expect(createAndSend(context, 0)).rejects.toThrow();
    expect(calls.at(-1)).toBe("DELETE /envelopes/env-1");
  });

  it("keeps the envelope and names it when the outcome is unknown", async () => {
    const { context, calls } = contextWith({
      "POST /envelopes/env-1/send": 500,
    });
    const error = await createAndSend(context, 0).catch((caught) => caught);
    expect(error.description).toContain("env-1");
    expect(calls).not.toContain("DELETE /envelopes/env-1");
  });

  it("succeeds when only the answer to the sending is lost", async () => {
    const { context, calls } = contextWith({ "POST /envelopes/env-1/send": 502 }, {}, "sent");
    await expect(createAndSend(context, 0)).resolves.toMatchObject([
      { json: { id: "env-1", status: "sent" } },
    ]);
    expect(calls).not.toContain("DELETE /envelopes/env-1");
  });

  it("succeeds once sent, even if the final read fails", async () => {
    const { context } = contextWith({ "GET /envelopes/env-1": 403 });
    await expect(createAndSend(context, 0)).resolves.toEqual([
      { json: { id: "env-1", status: "sent" } },
    ]);
  });
});

describe("get", () => {
  it("refuses an empty envelope ID without any request", async () => {
    const { context, calls } = contextWith({}, { envelopeId: " " });
    await expect(get(context, 0)).rejects.toThrow("Envelope ID is empty");
    expect(calls).toEqual([]);
  });
});
