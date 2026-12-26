import type { IDataObject } from "n8n-workflow";

export type SignerInput = { name: string; email: string };

export type ZoneInput = {
  signerNumber: number;
  documentNumber: number;
  type: string;
  text?: string;
  dx?: number;
  dy?: number;
  page?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  required?: boolean;
  label?: string;
  options?: string;
};

export type Placement =
  | { mode: "auto" }
  | { mode: "anchors"; zones: ZoneInput[] }
  | { mode: "coordinates"; zones: ZoneInput[] };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Parses the JSON signer list: an array, or a string holding one.
export function parseSigners(value: unknown): SignerInput[] {
  const parsed = typeof value === "string" ? parseJson(value) : value;
  if (parsed === undefined) throw new Error("Signers is not valid JSON");
  if (!Array.isArray(parsed)) {
    throw new Error(
      'Signers must be an array such as [{ "name": "Ada", "email": "ada@example.com" }]',
    );
  }
  return parsed.map((entry: IDataObject | null, index) => {
    if (typeof entry?.name !== "string" || typeof entry.email !== "string") {
      throw new Error(`Signer ${index + 1} needs a name and an email`);
    }
    return { name: entry.name, email: entry.email };
  });
}

// Numbers start at 1 in the interface, while the API wants a zero-based signer
// index and a document ID.
function target(zone: ZoneInput, signerCount: number, documentIds: string[]) {
  if (!(zone.signerNumber >= 1 && zone.signerNumber <= signerCount)) {
    throw new Error(
      `A zone targets signer ${zone.signerNumber}, but there are ${signerCount} signer(s)`,
    );
  }
  const documentId = documentIds[zone.documentNumber - 1];
  if (!documentId) {
    throw new Error(
      `A zone targets document ${zone.documentNumber}, but the envelope has ${documentIds.length} document(s)`,
    );
  }
  return {
    signerIndex: zone.signerNumber - 1,
    documentId,
    type: zone.type,
  };
}

function anchor(zone: ZoneInput, signerCount: number, documentIds: string[]) {
  return {
    ...target(zone, signerCount, documentIds),
    text: zone.text ?? "",
    dx: zone.dx ?? 0,
    dy: zone.dy ?? 0,
    // 0 stands for the default size of the zone type.
    ...(zone.width ? { width: zone.width } : {}),
    ...(zone.height ? { height: zone.height } : {}),
  };
}

function field(zone: ZoneInput, signerCount: number, documentIds: string[]) {
  const options = (zone.options ?? "")
    .split(",")
    .map((option) => option.trim())
    .filter(Boolean);
  return {
    ...target(zone, signerCount, documentIds),
    page: zone.page,
    x: zone.x,
    y: zone.y,
    width: zone.width,
    height: zone.height,
    required: zone.required ?? true,
    ...(zone.label ? { label: zone.label } : {}),
    ...(options.length ? { options } : {}),
  };
}

export function buildConfiguration(input: {
  signers: SignerInput[];
  placement: Placement;
  documentIds: string[];
  settings: IDataObject;
}): IDataObject {
  const { signers, placement, documentIds } = input;
  if (signers.length === 0) throw new Error("Add at least one signer");
  if (placement.mode !== "auto" && placement.zones.length === 0) {
    throw new Error("Add at least one zone, or use the automatic placement");
  }

  const configuration: IDataObject = { ...input.settings, signers };
  if (placement.mode === "auto") {
    configuration.auto = true;
  } else if (placement.mode === "anchors") {
    configuration.anchors = placement.zones.map((zone) =>
      anchor(zone, signers.length, documentIds),
    );
  } else {
    configuration.fields = placement.zones.map((zone) =>
      field(zone, signers.length, documentIds),
    );
  }
  return configuration;
}
