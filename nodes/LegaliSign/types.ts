import type { IDataObject } from "n8n-workflow";

export type EnvelopeStatus = "draft" | "sent" | "completed" | "cancelled";

export interface Signer extends IDataObject {
  id: string;
  name: string;
  email: string;
  status: string;
}

export interface EnvelopeDocument extends IDataObject {
  id: string;
  name: string;
}

// Subset of the public API v1 envelope that the nodes rely on.
export interface Envelope extends IDataObject {
  id: string;
  title: string;
  status: EnvelopeStatus;
  completedAt: string | null;
  signers: Signer[];
  documents: EnvelopeDocument[];
}
