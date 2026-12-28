import { describe, expect, it, vi } from "vitest";
import type { IExecuteFunctions, INode, JsonObject } from "n8n-workflow";
import { NodeApiError } from "n8n-workflow";

import {
  errorStatus,
  getEnvelope,
  listEnvelopes,
  multipartBody,
  uploadPdf,
} from "./transport";

type Send = (options: Record<string, unknown>) => unknown;

function contextWith(request: Send, plainRequest: Send = () => undefined) {
  return {
    getNode: () => ({ name: "LegaliSign", type: "legaliSign", parameters: {} }),
    getCredentials: async () => ({ baseUrl: "https://example.test/" }),
    helpers: {
      httpRequestWithAuthentication: vi.fn(async (_name: string, options) =>
        request(options),
      ),
      httpRequest: vi.fn(async (options) => plainRequest(options)),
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

describe("uploadPdf", () => {
  const created = { envelopeId: "env-1", documentId: "file-1" };

  it("sends a small file in one request", async () => {
    const urls: unknown[] = [];
    const context = contextWith((options) => {
      urls.push(options.url);
      return JSON.stringify(created);
    });
    const file = { fileName: "a.pdf", content: Buffer.from("%PDF-") };
    expect(await uploadPdf(context, file)).toEqual(created);
    expect(await uploadPdf(context, file, "env-1")).toEqual(created);
    expect(urls).toEqual([
      "https://example.test/api/v1/envelopes",
      "https://example.test/api/v1/envelopes/env-1/documents",
    ]);
  });

  it("sends a file over 4 MB to the storage, without the credentials", async () => {
    const file = { fileName: "a.pdf", content: Buffer.alloc(5 * 1024 * 1024) };
    const calls: Record<string, unknown>[] = [];
    const stored: Record<string, unknown>[] = [];
    const context = contextWith(
      (options) => {
        calls.push(options);
        return String(options.url).endsWith("/uploads")
          ? { uploadId: "up-1", uploadUrl: "https://storage.test/up-1" }
          : created;
      },
      (options) => stored.push(options),
    );
    expect(await uploadPdf(context, file, "env-1")).toEqual(created);
    expect(calls).toMatchObject([
      {
        url: "https://example.test/api/v1/uploads",
        body: { size: file.content.length, envelopeId: "env-1" },
      },
      {
        url: "https://example.test/api/v1/envelopes/env-1/documents",
        body: { uploadId: "up-1", filename: "a.pdf" },
      },
    ]);
    expect(stored).toMatchObject([{ method: "PUT", url: "https://storage.test/up-1" }]);
    expect(stored[0].body).toBe(file.content);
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
