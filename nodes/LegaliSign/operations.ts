import type {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
} from "n8n-workflow";
import { NodeOperationError } from "n8n-workflow";

import {
  buildConfiguration,
  parseSigners,
  type Placement,
  type SignerInput,
  type ZoneInput,
} from "./configuration";
import {
  apiRequest,
  downloadPdf,
  envelopePath,
  errorStatus,
  getEnvelope,
  itemError,
  listEnvelopes,
  uploadPdf,
  type PdfFile,
} from "./transport";
import type { EnvelopeStatus } from "./types";

type Operation = (
  context: IExecuteFunctions,
  index: number,
) => Promise<INodeExecutionData[]>;

function one(json: IDataObject): INodeExecutionData[] {
  return [{ json }];
}

function envelopeIdOf(context: IExecuteFunctions, index: number): string {
  const id = (context.getNodeParameter("envelopeId", index) as string).trim();
  if (!id) {
    // An empty ID would silently target the list of envelopes.
    throw new NodeOperationError(context.getNode(), "Envelope ID is empty", {
      itemIndex: index,
    });
  }
  return id;
}

function signerPath(context: IExecuteFunctions, index: number): string {
  const id = (context.getNodeParameter("signerId", index) as string).trim();
  if (!id) {
    throw new NodeOperationError(context.getNode(), "Signer ID is empty", {
      itemIndex: index,
    });
  }
  return `${envelopePath(envelopeIdOf(context, index))}/signers/${encodeURIComponent(id)}`;
}

async function readFiles(
  context: IExecuteFunctions,
  index: number,
): Promise<PdfFile[]> {
  const names = (context.getNodeParameter("binaryFields", index) as string)
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) {
    throw new NodeOperationError(
      context.getNode(),
      "Name at least one input binary field",
      { itemIndex: index },
    );
  }

  const files: PdfFile[] = [];
  for (const name of names) {
    const { fileName } = context.helpers.assertBinaryData(index, name);
    files.push({
      fileName: fileName ?? "document.pdf",
      content: await context.helpers.getBinaryDataBuffer(index, name),
    });
  }
  return files;
}

// Whether the envelope went out despite an error: only the answer to "send" was
// lost. False when it cannot be told.
async function wasSent(
  context: IExecuteFunctions,
  envelopeId: string,
): Promise<boolean> {
  return getEnvelope(context, envelopeId).then(
    ({ status }) => status !== "draft",
    () => false,
  );
}

// Creates a draft, then runs `next` on it. When LegaliSign refuses a step, the
// draft is deleted: a retried workflow would otherwise pile up drafts. After a
// server or network error, an envelope that did go out is a success: failing
// would make "Retry On Fail" send a second one. Otherwise it is kept.
async function withDraft(
  context: IExecuteFunctions,
  index: number,
  next: (envelopeId: string, documentIds: string[]) => Promise<void>,
): Promise<string> {
  const [first, ...others] = await readFiles(context, index);
  // The envelope only exists after the first upload: nothing to clean up before.
  const { envelopeId, documentId } = await uploadPdf(context, "/envelopes", first);
  try {
    const documentIds = [documentId];
    for (const file of others) {
      const added = await uploadPdf(
        context,
        `${envelopePath(envelopeId)}/documents`,
        file,
      );
      documentIds.push(added.documentId);
    }
    await next(envelopeId, documentIds);
    return envelopeId;
  } catch (error) {
    const status = errorStatus(error);
    const refused =
      error instanceof NodeOperationError ||
      (status !== undefined && status >= 400 && status < 500);
    if (refused) {
      const deleted = await apiRequest(
        context,
        "DELETE",
        envelopePath(envelopeId),
      ).then(
        () => true,
        () => false,
      );
      if (deleted) throw itemError(context, error, index);
    }
    if (await wasSent(context, envelopeId)) return envelopeId;
    const nodeError = itemError(context, error, index);
    nodeError.description = `Envelope ${envelopeId} was created and still exists. Check its status in LegaliSign before running this again.`;
    throw nodeError;
  }
}

function readSigners(context: IExecuteFunctions, index: number): SignerInput[] {
  if (context.getNodeParameter("signersMode", index) === "json") {
    return parseSigners(context.getNodeParameter("signersJson", index));
  }
  return parseSigners(
    context.getNodeParameter("signers.signer", index, []) as IDataObject[],
  );
}

function readPlacement(context: IExecuteFunctions, index: number): Placement {
  const mode = context.getNodeParameter("placement", index) as Placement["mode"];
  if (mode === "auto") return { mode };
  const zones = context.getNodeParameter(
    `${mode}.zone`,
    index,
    [],
  ) as ZoneInput[];
  return { mode, zones };
}

function configurationOf(
  context: IExecuteFunctions,
  index: number,
  documentIds: string[],
): IDataObject {
  try {
    return buildConfiguration({
      signers: readSigners(context, index),
      placement: readPlacement(context, index),
      documentIds,
      settings: context.getNodeParameter(
        "additionalFields",
        index,
        {},
      ) as IDataObject,
    });
  } catch (error) {
    throw itemError(context, error, index);
  }
}

// The work is done at this point: a failed read (key without the read scope,
// network) must not fail the item, or a retry would do it twice.
async function envelopeOr(
  context: IExecuteFunctions,
  envelopeId: string,
  fallback: IDataObject,
): Promise<INodeExecutionData[]> {
  try {
    return one(await getEnvelope(context, envelopeId));
  } catch {
    return one({ id: envelopeId, ...fallback });
  }
}

const envelope: Record<string, Operation> = {
  async create(context, index) {
    const id = await withDraft(context, index, async () => {});
    return await envelopeOr(context, id, { status: "draft" });
  },

  async createAndSend(context, index) {
    const id = await withDraft(context, index, async (envelopeId, documentIds) => {
      await apiRequest(
        context,
        "PUT",
        `${envelopePath(envelopeId)}/configuration`,
        { body: configurationOf(context, index, documentIds) },
      );
      await apiRequest(context, "POST", `${envelopePath(envelopeId)}/send`);
    });
    return await envelopeOr(context, id, { status: "sent" });
  },

  async configure(context, index) {
    const id = envelopeIdOf(context, index);
    const { documents } = await getEnvelope(context, id);
    const body = configurationOf(
      context,
      index,
      documents.map((document) => document.id),
    );
    await apiRequest(context, "PUT", `${envelopePath(id)}/configuration`, {
      body,
    });
    return await envelopeOr(context, id, { status: "draft" });
  },

  async send(context, index) {
    const id = envelopeIdOf(context, index);
    await apiRequest(context, "POST", `${envelopePath(id)}/send`);
    return await envelopeOr(context, id, { status: "sent" });
  },

  async selfSign(context, index) {
    const id = envelopeIdOf(context, index);
    await apiRequest(context, "POST", `${envelopePath(id)}/self-sign`, {
      body: { style: context.getNodeParameter("style", index) as string },
    });
    return await envelopeOr(context, id, { status: "completed" });
  },

  async update(context, index) {
    const id = envelopeIdOf(context, index);
    await apiRequest(context, "PATCH", envelopePath(id), {
      body: context.getNodeParameter("additionalFields", index) as IDataObject,
    });
    return await envelopeOr(context, id, { status: "draft" });
  },

  async get(context, index) {
    return one(await getEnvelope(context, envelopeIdOf(context, index)));
  },

  async getAll(context, index) {
    const { status } = context.getNodeParameter("filters", index) as {
      status?: EnvelopeStatus;
    };
    const max = context.getNodeParameter("returnAll", index)
      ? undefined
      : (context.getNodeParameter("limit", index) as number);
    const envelopes = await listEnvelopes(context, { status, max });
    return envelopes.map((json) => ({ json }));
  },

  async getAuditTrail(context, index) {
    const id = envelopeIdOf(context, index);
    return one(await apiRequest(context, "GET", `${envelopePath(id)}/audit`));
  },

  async cancel(context, index) {
    const id = envelopeIdOf(context, index);
    return one(await apiRequest(context, "POST", `${envelopePath(id)}/cancel`));
  },

  async delete(context, index) {
    const id = envelopeIdOf(context, index);
    return one(await apiRequest(context, "DELETE", envelopePath(id)));
  },
};

const document: Record<string, Operation> = {
  async add(context, index) {
    const id = envelopeIdOf(context, index);
    const added: INodeExecutionData[] = [];
    for (const file of await readFiles(context, index)) {
      added.push({
        json: await uploadPdf(context, `${envelopePath(id)}/documents`, file),
      });
    }
    return added;
  },

  async download(context, index) {
    const id = envelopeIdOf(context, index);
    const type = context.getNodeParameter("fileType", index) as string;
    const outputField = context.getNodeParameter("outputField", index) as string;
    const { title, documents } = await getEnvelope(context, id);
    // The certificate and the combined PDF cover the whole envelope: any of
    // its documents gives access to them.
    const perDocument = type === "source" || type === "final";

    const items: INodeExecutionData[] = [];
    for (const { id: documentId, name } of perDocument
      ? documents
      : documents.slice(0, 1)) {
      const file = await downloadPdf(context, id, documentId, type);
      items.push({
        json: {
          envelopeId: id,
          title,
          fileName: file.fileName,
          ...(perDocument ? { documentId, documentName: name } : {}),
        },
        binary: {
          [outputField]: await context.helpers.prepareBinaryData(
            file.content,
            file.fileName,
            "application/pdf",
          ),
        },
      });
    }
    return items;
  },
};

const signer: Record<string, Operation> = {
  async resend(context, index) {
    return one(
      await apiRequest(context, "POST", `${signerPath(context, index)}/resend`),
    );
  },

  async updateEmail(context, index) {
    return one(
      await apiRequest(context, "PATCH", signerPath(context, index), {
        body: { email: context.getNodeParameter("email", index) as string },
      }),
    );
  },
};

export const operations: Record<string, Record<string, Operation>> = {
  envelope,
  document,
  signer,
};
