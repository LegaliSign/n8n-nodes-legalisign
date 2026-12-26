import { describe, expect, it } from "vitest";

import { buildConfiguration, parseSigners } from "./configuration";

const signers = [
  { name: "Ada", email: "ada@example.com" },
  { name: "Alan", email: "alan@example.com" },
];
const documentIds = ["doc-1", "doc-2"];

describe("buildConfiguration", () => {
  it("sends the automatic placement with the settings", () => {
    expect(
      buildConfiguration({
        signers,
        placement: { mode: "auto" },
        documentIds,
        settings: { title: "Lease" },
      }),
    ).toEqual({ signers, auto: true, title: "Lease" });
  });

  it("maps signer and document numbers to what the API expects", () => {
    const { anchors } = buildConfiguration({
      signers,
      placement: {
        mode: "anchors",
        zones: [
          { signerNumber: 2, documentNumber: 2, type: "signature", text: "Sign here", width: 0, height: 0 },
        ],
      },
      documentIds,
      settings: {},
    });
    expect(anchors).toEqual([
      { signerIndex: 1, documentId: "doc-2", type: "signature", text: "Sign here", dx: 0, dy: 0 },
    ]);
  });

  it("splits the choices of a dropdown", () => {
    const { fields } = buildConfiguration({
      signers,
      placement: {
        mode: "coordinates",
        zones: [
          { signerNumber: 1, documentNumber: 1, type: "dropdown", page: 1, x: 0.1, y: 0.2, width: 0.2, height: 0.05, options: "Yes, No ,", required: false },
        ],
      },
      documentIds,
      settings: {},
    });
    expect(fields).toEqual([
      { signerIndex: 0, documentId: "doc-1", type: "dropdown", page: 1, x: 0.1, y: 0.2, width: 0.2, height: 0.05, required: false, options: ["Yes", "No"] },
    ]);
  });

  it("refuses a zone without a signer or a document", () => {
    const build = (signerNumber: number, documentNumber: number) => () =>
      buildConfiguration({
        signers,
        placement: { mode: "anchors", zones: [{ signerNumber, documentNumber, type: "signature", text: "x" }] },
        documentIds,
        settings: {},
      });
    expect(build(3, 1)).toThrow("signer 3");
    expect(build(0, 1)).toThrow("signer 0");
    expect(build(1, 3)).toThrow("document 3");
  });
});

describe("parseSigners", () => {
  it("accepts an array or its JSON and drops unknown keys", () => {
    expect(parseSigners(JSON.stringify(signers))).toEqual(signers);
    expect(parseSigners([{ ...signers[0], phone: "1" }])).toEqual([signers[0]]);
  });

  it("explains what is wrong", () => {
    expect(() => parseSigners("nope")).toThrow("not valid JSON");
    expect(() => parseSigners("{}")).toThrow("must be an array");
    expect(() => parseSigners([{ name: "Ada" }])).toThrow("Signer 1");
    expect(() => parseSigners([null])).toThrow("Signer 1");
  });
});
