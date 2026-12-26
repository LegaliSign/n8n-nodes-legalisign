import type { INodeProperties } from "n8n-workflow";

const ZONE_TYPES = [
  { name: "Checkbox", value: "checkbox" },
  { name: "Date", value: "date" },
  { name: "Full Name", value: "fullName" },
  { name: "Image", value: "image" },
  { name: "Initials", value: "initials" },
  { name: "Signature", value: "signature" },
  { name: "Signing Date", value: "signDate" },
  { name: "Stamp", value: "stamp" },
  { name: "Text", value: "text" },
];

const CHOICE_ZONE_TYPES = [
  { name: "Dropdown", value: "dropdown" },
  { name: "Radio", value: "radio" },
];

const zoneTarget: INodeProperties[] = [
  {
    displayName: "Signer Number",
    name: "signerNumber",
    type: "number",
    typeOptions: { minValue: 1 },
    default: 1,
    description: "Position of the signer in the list of signers, from 1",
  },
  {
    displayName: "Document Number",
    name: "documentNumber",
    type: "number",
    typeOptions: { minValue: 1 },
    default: 1,
    description: "Position of the document in the envelope, from 1",
  },
];

const operations: INodeProperties[] = [
  {
    displayName: "Resource",
    name: "resource",
    type: "options",
    noDataExpression: true,
    options: [
      { name: "Document", value: "document" },
      { name: "Envelope", value: "envelope" },
      { name: "Signer", value: "signer" },
    ],
    default: "envelope",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["envelope"] } },
    options: [
      {
        name: "Cancel",
        value: "cancel",
        description: "Cancel an envelope out for signature",
        action: "Cancel an envelope",
      },
      {
        name: "Configure",
        value: "configure",
        description: "Set the signers and zones of a draft",
        action: "Configure an envelope",
      },
      {
        name: "Create",
        value: "create",
        description: "Create a draft from one or more PDF files",
        action: "Create an envelope",
      },
      {
        name: "Create and Send",
        value: "createAndSend",
        description: "Upload PDF files, set the signers and invite them to sign",
        action: "Create and send an envelope",
      },
      {
        name: "Delete",
        value: "delete",
        description:
          "Permanently delete a draft, completed or cancelled envelope",
        action: "Delete an envelope",
      },
      {
        name: "Get",
        value: "get",
        description: "Get an envelope with its signers and progress",
        action: "Get an envelope",
      },
      {
        name: "Get Audit Trail",
        value: "getAuditTrail",
        description: "Get the audit trail of an envelope",
        action: "Get the audit trail of an envelope",
      },
      {
        name: "Get Many",
        value: "getAll",
        description: "Get many envelopes",
        action: "Get many envelopes",
      },
      {
        name: "Self-Sign",
        value: "selfSign",
        description: "Sign a draft yourself, as the owner of the API key",
        action: "Self sign an envelope",
      },
      {
        name: "Send",
        value: "send",
        description: "Send the invitations of a configured draft",
        action: "Send an envelope",
      },
      {
        name: "Update",
        value: "update",
        description: "Update the settings of a draft",
        action: "Update an envelope",
      },
    ],
    default: "createAndSend",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["document"] } },
    options: [
      {
        name: "Add",
        value: "add",
        description: "Add PDF files to a draft",
        action: "Add documents to an envelope",
      },
      {
        name: "Download",
        value: "download",
        description: "Download the signed, proof or original PDF files",
        action: "Download the documents of an envelope",
      },
    ],
    default: "download",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["signer"] } },
    options: [
      {
        name: "Resend Invitation",
        value: "resend",
        description: "Email the invitation to sign again",
        action: "Resend an invitation",
      },
      {
        name: "Update Email",
        value: "updateEmail",
        description: "Correct the address of a signer and invite them again",
        action: "Update the email of a signer",
      },
    ],
    default: "resend",
  },
];

const fields: INodeProperties[] = [
  {
    displayName: "Envelope ID",
    name: "envelopeId",
    type: "string",
    required: true,
    default: "",
    displayOptions: {
      show: { resource: ["envelope", "document", "signer"] },
      hide: { operation: ["create", "createAndSend", "getAll"] },
    },
  },
  {
    displayName: "Signer ID",
    name: "signerId",
    type: "string",
    required: true,
    default: "",
    displayOptions: { show: { resource: ["signer"] } },
    description: "ID of the signer, as returned by the Get operation",
  },
  {
    displayName: "Email",
    name: "email",
    type: "string",
    placeholder: "name@email.com",
    required: true,
    default: "",
    displayOptions: {
      show: { resource: ["signer"], operation: ["updateEmail"] },
    },
    description: "New address of the signer. The previous link stops working.",
  },
  {
    displayName: "Input Binary Fields",
    name: "binaryFields",
    type: "string",
    required: true,
    default: "data",
    displayOptions: {
      show: {
        resource: ["envelope", "document"],
        operation: ["create", "createAndSend", "add"],
      },
    },
    hint: "The names of the input binary fields holding the PDF files",
    description:
      "Separate several names with commas. The documents keep this order.",
  },
  {
    displayName: "Specify Signers",
    name: "signersMode",
    type: "options",
    noDataExpression: true,
    options: [
      { name: "Using Fields Below", value: "fields" },
      { name: "Using JSON", value: "json" },
    ],
    default: "fields",
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure"],
      },
    },
  },
  {
    displayName: "Signers",
    name: "signers",
    type: "fixedCollection",
    typeOptions: { multipleValues: true, sortable: true },
    placeholder: "Add Signer",
    default: { signer: [{ name: "", email: "" }] },
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure"],
        signersMode: ["fields"],
      },
    },
    description: "People invited to sign, 20 at most",
    options: [
      {
        displayName: "Signer",
        name: "signer",
        values: [
          {
            displayName: "Name",
            name: "name",
            type: "string",
            required: true,
            default: "",
          },
          {
            displayName: "Email",
            name: "email",
            type: "string",
            placeholder: "name@email.com",
            required: true,
            default: "",
          },
        ],
      },
    ],
  },
  {
    displayName: "Signers",
    name: "signersJson",
    type: "json",
    required: true,
    default: '[\n  { "name": "Ada Lovelace", "email": "ada@example.com" }\n]',
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure"],
        signersMode: ["json"],
      },
    },
    description:
      "Array of objects with a name and an email, 20 at most. Accepts an expression returning an array.",
  },
  {
    displayName: "Zone Placement",
    name: "placement",
    type: "options",
    noDataExpression: true,
    options: [
      {
        name: "At Coordinates",
        value: "coordinates",
        description: "Place each zone on a page, as fractions of its size",
      },
      {
        name: "Automatic",
        value: "auto",
        description:
          "One signature per signer, at the bottom of the last page of the last document",
      },
      {
        name: "On a Text of the PDF",
        value: "anchors",
        description: "Place each zone on a text that appears once in the PDF",
      },
    ],
    default: "auto",
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure"],
      },
    },
  },
  {
    displayName: "Zones",
    name: "anchors",
    type: "fixedCollection",
    typeOptions: { multipleValues: true },
    placeholder: "Add Zone",
    default: {},
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure"],
        placement: ["anchors"],
      },
    },
    options: [
      {
        displayName: "Zone",
        name: "zone",
        // eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
        values: [
          {
            displayName: "Text",
            name: "text",
            type: "string",
            required: true,
            default: "",
            placeholder: "Signature of the tenant",
            description: "Must appear exactly once in the document",
          },
          ...zoneTarget,
          {
            displayName: "Type",
            name: "type",
            type: "options",
            options: ZONE_TYPES,
            default: "signature",
          },
          {
            displayName: "Horizontal Offset",
            name: "dx",
            type: "number",
            typeOptions: { numberPrecision: 4 },
            default: 0,
            description:
              "Shift from the text to the right, as a fraction of the page width",
          },
          {
            displayName: "Vertical Offset",
            name: "dy",
            type: "number",
            typeOptions: { numberPrecision: 4 },
            default: 0,
            description:
              "Shift from the text downwards, as a fraction of the page height",
          },
          {
            displayName: "Width",
            name: "width",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 4 },
            default: 0,
            description:
              "Fraction of the page width. 0 uses the default size of the type.",
          },
          {
            displayName: "Height",
            name: "height",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 4 },
            default: 0,
            description:
              "Fraction of the page height. 0 uses the default size of the type.",
          },
        ],
      },
    ],
  },
  {
    displayName: "Zones",
    name: "coordinates",
    type: "fixedCollection",
    typeOptions: { multipleValues: true },
    placeholder: "Add Zone",
    default: {},
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure"],
        placement: ["coordinates"],
      },
    },
    description:
      "Positions and sizes are fractions of the page, from its top left corner",
    options: [
      {
        displayName: "Zone",
        name: "zone",
        // eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
        values: [
          ...zoneTarget,
          {
            displayName: "Type",
            name: "type",
            type: "options",
            options: [...ZONE_TYPES, ...CHOICE_ZONE_TYPES],
            default: "signature",
          },
          {
            displayName: "Page",
            name: "page",
            type: "number",
            typeOptions: { minValue: 1 },
            default: 1,
          },
          {
            displayName: "Left",
            name: "x",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 4 },
            default: 0.1,
          },
          {
            displayName: "Top",
            name: "y",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 4 },
            default: 0.8,
          },
          {
            displayName: "Width",
            name: "width",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 4 },
            default: 0.22,
          },
          {
            displayName: "Height",
            name: "height",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 4 },
            default: 0.07,
          },
          {
            displayName: "Required",
            name: "required",
            type: "boolean",
            default: true,
            description: "Whether the signer has to fill in the zone",
          },
          {
            displayName: "Label",
            name: "label",
            type: "string",
            default: "",
            description: "Shown to the signer",
          },
          {
            displayName: "Choices",
            name: "options",
            type: "string",
            default: "",
            placeholder: "Yes, No",
            description:
              "Comma-separated choices, required for the Dropdown and Radio types",
          },
        ],
      },
    ],
  },
  {
    displayName: "Additional Fields",
    name: "additionalFields",
    type: "collection",
    placeholder: "Add Field",
    default: {},
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["createAndSend", "configure", "update"],
      },
    },
    options: [
      {
        displayName: "Email Subject",
        name: "emailSubject",
        type: "string",
        default: "",
        description: "Subject of the invitation email",
      },
      {
        displayName: "Invitation Message",
        name: "invitationMessage",
        type: "string",
        typeOptions: { rows: 4 },
        default: "",
        description: "Message shown in the invitation email",
      },
      {
        displayName: "Link Validity (Days)",
        name: "expiresInDays",
        type: "number",
        typeOptions: { minValue: 1, maxValue: 30 },
        default: 7,
        description: "How long the signers can use their link",
      },
      {
        displayName: "Title",
        name: "title",
        type: "string",
        default: "",
        description: "Defaults to the name of the first file",
      },
    ],
  },
  {
    displayName: "Signature Style",
    name: "style",
    type: "options",
    options: [
      { name: "Calligraphy", value: "vibes" },
      { name: "Casual", value: "caveat" },
      { name: "Flowing", value: "dancing" },
      { name: "Marker", value: "rocksalt" },
      { name: "Monoline", value: "sacramento" },
      { name: "Pen", value: "apple" },
    ],
    default: "dancing",
    displayOptions: {
      show: { resource: ["envelope"], operation: ["selfSign"] },
    },
    description: "Handwriting used to write the name of the account",
  },
  {
    displayName: "Return All",
    name: "returnAll",
    type: "boolean",
    default: false,
    displayOptions: {
      show: { resource: ["envelope"], operation: ["getAll"] },
    },
    description: "Whether to return all results or only up to a given limit",
  },
  {
    displayName: "Limit",
    name: "limit",
    type: "number",
    typeOptions: { minValue: 1 },
    default: 50,
    displayOptions: {
      show: {
        resource: ["envelope"],
        operation: ["getAll"],
        returnAll: [false],
      },
    },
    description: "Max number of results to return",
  },
  {
    displayName: "Filters",
    name: "filters",
    type: "collection",
    placeholder: "Add Filter",
    default: {},
    displayOptions: {
      show: { resource: ["envelope"], operation: ["getAll"] },
    },
    options: [
      {
        displayName: "Status",
        name: "status",
        type: "options",
        options: [
          { name: "Cancelled", value: "cancelled" },
          { name: "Completed", value: "completed" },
          { name: "Draft", value: "draft" },
          { name: "Sent", value: "sent" },
        ],
        default: "completed",
      },
    ],
  },
  {
    displayName: "File",
    name: "fileType",
    type: "options",
    options: [
      {
        name: "Original Documents",
        value: "source",
        description: "One item per document, before signature",
      },
      {
        name: "Proof Certificate",
        value: "certificate",
        description: "The proof certificate of a completed envelope",
      },
      {
        name: "Signed Documents",
        value: "final",
        description: "One item per signed document",
      },
      {
        name: "Signed Documents and Certificate",
        value: "combined",
        description: "A single PDF with all signed documents and the proof",
      },
    ],
    default: "combined",
    displayOptions: {
      show: { resource: ["document"], operation: ["download"] },
    },
  },
  {
    displayName: "Put Output File in Field",
    name: "outputField",
    type: "string",
    required: true,
    default: "data",
    displayOptions: {
      show: { resource: ["document"], operation: ["download"] },
    },
    hint: "The name of the output binary field to put the file in",
  },
];

export const properties: INodeProperties[] = [...operations, ...fields];
