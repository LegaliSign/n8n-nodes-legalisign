import { describe, expect, it, vi } from "vitest";
import type { IExecuteFunctions, INode, JsonObject } from "n8n-workflow";
import { NodeApiError } from "n8n-workflow";

import {
  errorStatus,
  getEnvelope,
  listEnvelopes,
  multipartBody,
} from "./transport";

function contextWith(request: (options: Record<string, unknown>) => unknown) {
  return {
    getNode: () => ({ name: "LegaliSign", type: "legaliSign", parameters: {} }),
    getCredentials: async () => ({ baseUrl: "https://example.test/" }),
    helpers: {
      httpRequestWithAuthentication: vi.fn(async (_name: string, options) =>
        request(options),
      ),
    },
  } as unknown as IExecuteFunctions;
}

describe("multipartBody", () => {
  it("is a multipart form that a server can read back", async () => {
    const content = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x0d, 0x0a]);
    const { body, contentType } = multipartBody(
      { fileName: 'bail "été"\r\nX: 1.pdf', content },
      "boundary",
    );
    const form = await new Response(body, {
      headers: { "Content-Type": contentType },
    }).formData();
    const file = form.get("file") as File;
    expect([...form.keys()]).toEqual(["file"]);
    // Percent-encoded in the header, decoded back by the parser: one field.
    expect(file.name).toBe('bail "été"\r\nX: 1.pdf');
    expect(file.type).toBe("application/pdf");
    expect(Buffer.from(await file.arrayBuffer())).toEqual(content);
  });
});

describe("requests", () => {
  const httpError = Object.assign(new Error("Request failed"), {
    response: {
      status: 403,
      data: { error: { code: "forbidden", message: "Scope requis : envelopes:read" } },
    },
  });

  it.each([
    ["a raw HTTP error", httpError],
    // What n8n's request helper really throws.
    [
      "an error already wrapped by n8n",
      new NodeApiError(
        { name: "LegaliSign", type: "legaliSign" } as INode,
        httpError as unknown as JsonObject,
      ),
    ],
  ])("translates %s and keeps the status", async (_case, thrown) => {
    const context = contextWith(() => {
      throw thrown;
    });
    const error = await getEnvelope(context, "a/b").catch((caught) => caught);
    expect(error.message).toBe(
      "The LegaliSign API key lacks the scope this operation needs",
    );
    expect(error.description).toBe("Scope requis : envelopes:read");
    expect(errorStatus(error)).toBe(403);
  });

  it("reads every page and drops duplicates", async () => {
    const page = (start: number, size: number) => ({
      data: Array.from({ length: size }, (_, index) => ({ id: `e${start + index}` })),
    });
    const urls: unknown[] = [];
    const context = contextWith((options) => {
      urls.push(options.url);
      const { offset } = options.qs as { offset: number };
      return offset === 0 ? page(0, 100) : page(99, 3);
    });
    expect(await listEnvelopes(context)).toHaveLength(102);
    expect(urls).toEqual(Array(2).fill("https://example.test/api/v1/envelopes"));
  });
});
