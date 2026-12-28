import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestMethods,
  IHttpRequestOptions,
  IPollFunctions,
  JsonObject,
} from "n8n-workflow";
import { NodeApiError, NodeOperationError } from "n8n-workflow";

import type { Envelope, EnvelopeStatus } from "./types";

export type Context = IExecuteFunctions | IPollFunctions;

export const PAGE_SIZE = 100;

// The API answers in French: known codes get an English message, and the
// original text stays in the error description.
const ERROR_MESSAGES: Record<string, string> = {
  validation_failed: "LegaliSign rejected the request as invalid",
  unauthorized: "The LegaliSign API key is missing, invalid or revoked",
  forbidden: "The LegaliSign API key lacks the scope this operation needs",
  not_found: "The envelope, signer or file was not found",
  already_sent: "The envelope has already been sent",
  already_completed: "The envelope is already completed",
  conflict: "The envelope is not in a state that allows this operation",
  rate_limited: "LegaliSign rate limit reached, try again later",
  quota_exceeded: "The LegaliSign storage quota is exceeded",
};

type ApiErrorBody = { error?: { code?: string; message?: string } };

type HttpError = {
  httpCode?: string | number | null;
  status?: number;
  statusCode?: number;
  response?: { status?: number; data?: unknown; body?: unknown };
  context?: { data?: unknown };
};

export function errorStatus(error: unknown): number | undefined {
  const source = error as HttpError;
  const status = Number(
    source.httpCode ??
      source.response?.status ??
      source.status ??
      source.statusCode,
  );
  return Number.isInteger(status) && status > 0 ? status : undefined;
}

// Depending on the n8n version and the response type, the body is an object,
// a string or a buffer.
export function parseErrorBody(error: unknown): ApiErrorBody["error"] {
  const source = error as HttpError;
  const raw =
    source.response?.data ?? source.response?.body ?? source.context?.data;
  try {
    const body = (
      typeof raw === "string" || Buffer.isBuffer(raw)
        ? JSON.parse(raw.toString())
        : raw
    ) as ApiErrorBody | undefined;
    return body?.error;
  } catch {
    return undefined;
  }
}

function toNodeError(context: Context, error: unknown): NodeApiError {
  const body = parseErrorBody(error);
  const status = errorStatus(error);
  const message = body?.code ? ERROR_MESSAGES[body.code] : undefined;
  // n8n already throws a NodeApiError, and the constructor returns such an
  // error untouched, whatever the options: the texts are set afterwards.
  const nodeError = new NodeApiError(context.getNode(), error as JsonObject, {
    ...(status ? { httpCode: String(status) } : {}),
  });
  if (message) nodeError.message = message;
  if (body?.message) nodeError.description = body.message;
  return nodeError;
}

// Any error as a node error that points to the item it comes from.
export function itemError(
  context: Context,
  error: unknown,
  itemIndex: number,
): NodeApiError | NodeOperationError {
  if (error instanceof NodeApiError || error instanceof NodeOperationError) {
    error.context.itemIndex = itemIndex;
    return error;
  }
  return new NodeOperationError(context.getNode(), error as Error, {
    itemIndex,
  });
}

async function send(
  context: Context,
  path: string,
  options: Omit<IHttpRequestOptions, "url">,
): Promise<unknown> {
  const { baseUrl } = await context.getCredentials<{ baseUrl: string }>(
    "legaliSignApi",
  );
  try {
    return await context.helpers.httpRequestWithAuthentication.call(
      context,
      "legaliSignApi",
      { ...options, url: `${baseUrl.replace(/\/+$/, "")}/api/v1${path}` },
    );
  } catch (error) {
    throw toNodeError(context, error);
  }
}

export async function apiRequest<T = IDataObject>(
  context: Context,
  method: IHttpRequestMethods,
  path: string,
  options: { body?: IDataObject; qs?: IDataObject } = {},
): Promise<T> {
  return (await send(context, path, { method, json: true, ...options })) as T;
}

export type PdfFile = { fileName: string; content: Buffer };

// Written by hand: verified community nodes cannot ship a dependency such as
// form-data.
export function multipartBody(
  file: PdfFile,
  boundary: string,
): { body: Buffer; contentType: string } {
  // Same escaping as browsers (HTML standard), so that a file name can never
  // break out of the header.
  const fileName = file.fileName
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A")
    .replace(/"/g, "%22");
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
          "Content-Type: application/pdf\r\n\r\n",
      ),
      file.content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

// The API cannot receive a request over 4.5 MB: a bigger file goes straight to
// the storage, at an address the API gives.
const MAX_REQUEST_FILE_BYTES = 4 * 1024 * 1024;

/** Creates an envelope from a PDF, or adds the PDF to an existing one. */
export async function uploadPdf(
  context: Context,
  file: PdfFile,
  envelopeId?: string,
): Promise<{ envelopeId: string; documentId: string }> {
  const path = envelopeId ? `${envelopePath(envelopeId)}/documents` : "/envelopes";
  if (file.content.length > MAX_REQUEST_FILE_BYTES) {
    const { uploadId, uploadUrl } = await apiRequest<{
      uploadId: string;
      uploadUrl: string | null;
    }>(context, "POST", "/uploads", {
      body: { size: file.content.length, ...(envelopeId ? { envelopeId } : {}) },
    });
    // Null on a server that takes any size in one request.
    if (uploadUrl) {
      try {
        // Another host: without the credentials.
        await context.helpers.httpRequest({
          method: "PUT",
          url: uploadUrl,
          headers: { "Content-Type": "application/pdf" },
          body: file.content,
        });
      } catch (error) {
        throw toNodeError(context, error);
      }
      return await apiRequest(context, "POST", path, {
        body: { uploadId, filename: file.fileName },
      });
    }
  }

  // Long enough never to collide with the bytes of the PDF.
  const random = () => Math.random().toString(36).slice(2);
  const { body, contentType } = multipartBody(
    file,
    `----legalisign${random()}${random()}${random()}`,
  );
  const response = await send(context, path, {
    method: "POST",
    headers: { "Content-Type": contentType, Accept: "application/json" },
    body,
  });
  return (
    typeof response === "string" ? JSON.parse(response) : response
  ) as { envelopeId: string; documentId: string };
}

export async function downloadPdf(
  context: Context,
  envelopeId: string,
  documentId: string,
  type: string,
): Promise<PdfFile> {
  const response = (await send(
    context,
    `${envelopePath(envelopeId)}/documents/${encodeURIComponent(documentId)}/file`,
    {
      method: "GET",
      qs: { type },
      encoding: "arraybuffer",
      returnFullResponse: true,
    },
  )) as { body: ArrayBuffer | Buffer; headers: Record<string, string> };
  const match = /filename\*=UTF-8''([^;]+)/.exec(
    response.headers["content-disposition"] ?? "",
  );
  return {
    fileName: match ? decodeURIComponent(match[1]) : `${type}.pdf`,
    content: Buffer.isBuffer(response.body)
      ? response.body
      : Buffer.from(response.body),
  };
}

export function envelopePath(envelopeId: string): string {
  return `/envelopes/${encodeURIComponent(envelopeId)}`;
}

export async function getEnvelope(
  context: Context,
  envelopeId: string,
): Promise<Envelope> {
  return await apiRequest<Envelope>(context, "GET", envelopePath(envelopeId));
}

// Newest first. Without `max`, reads every page.
export async function listEnvelopes(
  context: Context,
  options: { status?: EnvelopeStatus; max?: number } = {},
): Promise<Envelope[]> {
  const max = options.max ?? Infinity;
  // Keyed by ID: an envelope created while paginating shifts the pages, and
  // the last one of a page comes back at the top of the next.
  const envelopes = new Map<string, Envelope>();
  for (let offset = 0; offset < max; offset += PAGE_SIZE) {
    const limit = Math.min(PAGE_SIZE, max - offset);
    const { data } = await apiRequest<{ data: Envelope[] }>(
      context,
      "GET",
      "/envelopes",
      {
        qs: {
          limit,
          offset,
          ...(options.status ? { status: options.status } : {}),
        },
      },
    );
    for (const envelope of data) envelopes.set(envelope.id, envelope);
    if (data.length < limit) break;
  }
  return [...envelopes.values()];
}
