import { describe, expect, it } from "vitest";

import type { Envelope, EnvelopeStatus } from "../LegaliSign/types";
import { detectChanges, initialState, missingIds } from "./changes";

function envelope(
  id: string,
  status: EnvelopeStatus,
  signers: string[] = ["invited"],
  completedAt: string | null = null,
): Envelope {
  return {
    id,
    title: id,
    status,
    completedAt,
    documents: [],
    signers: signers.map((signerStatus, index) => ({
      id: `${id}-s${index}`,
      name: `Signer ${index}`,
      email: `s${index}@example.com`,
      status: signerStatus,
    })),
  };
}

const T1 = "2026-12-01T10:00:00.000Z";
const T2 = "2026-12-02T10:00:00.000Z";
const names = (events: Array<{ event: string }>) =>
  events.map(({ event }) => event);

describe("detectChanges", () => {
  it("reports nothing when nothing moved", () => {
    const snapshot = {
      open: [envelope("a", "sent")],
      completed: [envelope("b", "completed", ["signed"], T1)],
    };
    const state = initialState(snapshot);
    expect(detectChanges(state, snapshot, []).events).toEqual([]);
    expect(detectChanges(state, snapshot, []).state).toEqual(state);
  });

  it("reports a new envelope, then each signature once", () => {
    let state = initialState({ open: [], completed: [] });
    const sent = { open: [envelope("a", "sent", ["invited", "invited"])], completed: [] };
    let result = detectChanges(state, sent, []);
    expect(names(result.events)).toEqual(["envelope.sent"]);

    state = result.state;
    const signed = { open: [envelope("a", "sent", ["signed", "invited"])], completed: [] };
    result = detectChanges(state, signed, []);
    expect(names(result.events)).toEqual(["signer.signed"]);
    expect(result.events[0].signer?.id).toBe("a-s0");
    expect(detectChanges(result.state, signed, []).events).toEqual([]);
  });

  it("reports the completion once, with the last signature", () => {
    const state = initialState({ open: [envelope("a", "sent", ["signed", "invited"])], completed: [] });
    const done = { open: [], completed: [envelope("a", "completed", ["signed", "signed"], T1)] };
    const result = detectChanges(state, done, []);
    expect(names(result.events)).toEqual(["signer.signed", "envelope.completed"]);
    expect(detectChanges(result.state, done, []).events).toEqual([]);
  });

  it("catches an envelope sent and completed between two polls", () => {
    const state = initialState({ open: [], completed: [envelope("old", "completed", ["signed"], T1)] });
    const done = {
      open: [],
      completed: [envelope("new", "completed", ["signed"], T2), envelope("old", "completed", ["signed"], T1)],
    };
    const result = detectChanges(state, done, []);
    expect(result.events.map(({ envelope: { id } }) => id)).toEqual(["new", "new"]);
  });

  it("does not report old envelopes entering the completed page", () => {
    const state = initialState({ open: [], completed: [envelope("b", "completed", ["signed"], T2)] });
    const page = { open: [], completed: [envelope("older", "completed", ["signed"], T1)] };
    expect(detectChanges(state, page, []).events).toEqual([]);
  });

  it("reports a refusal and the cancellation it causes", () => {
    const state = initialState({ open: [envelope("a", "sent")], completed: [] });
    const empty = { open: [], completed: [] };
    expect(missingIds(state, empty)).toEqual(["a"]);
    const result = detectChanges(state, empty, [envelope("a", "cancelled", ["declined"])]);
    expect(names(result.events)).toEqual(["signer.declined", "envelope.cancelled"]);
    expect(result.state.open).toEqual({});
  });

  it("forgets a deleted envelope", () => {
    const state = initialState({ open: [envelope("a", "sent")], completed: [] });
    const result = detectChanges(state, { open: [], completed: [] }, []);
    expect(result.events).toEqual([]);
    expect(result.state.open).toEqual({});
  });

  it("keeps an open envelope missed by the pagination", () => {
    const state = initialState({ open: [envelope("a", "sent")], completed: [] });
    const result = detectChanges(state, { open: [], completed: [] }, [envelope("a", "sent")]);
    expect(result.events).toEqual([]);
    expect(Object.keys(result.state.open)).toEqual(["a"]);
  });

  it("reports once an envelope present in both lists", () => {
    const state = initialState({ open: [envelope("a", "sent")], completed: [] });
    const done = envelope("a", "completed", ["signed"], T1);
    const both = detectChanges(state, { open: [envelope("a", "sent")], completed: [done] }, []);
    expect(names(both.events)).toEqual(["signer.signed", "envelope.completed"]);
    expect(detectChanges(both.state, { open: [], completed: [done] }, []).events).toEqual([]);
  });

  it("waits for the signed files before reporting the completion", () => {
    const state = initialState({ open: [envelope("a", "sent")], completed: [] });
    const finalizing = envelope("a", "completed", ["signed"]);
    const done = envelope("a", "completed", ["signed"], T1);
    // Read in the completed list, or one by one after the lists.
    for (const [completed, missing] of [
      [[finalizing], []],
      [[], [finalizing]],
    ]) {
      const first = detectChanges(state, { open: [], completed }, missing);
      expect(names(first.events)).toEqual(["signer.signed"]);
      expect(Object.keys(first.state.open)).toEqual(["a"]);
      const second = detectChanges(first.state, { open: [], completed: [done] }, []);
      expect(names(second.events)).toEqual(["envelope.completed"]);
    }
  });

  it("reports an envelope that was being finalized at the first poll", () => {
    const state = initialState({ open: [], completed: [envelope("a", "completed", ["signed"])] });
    const done = { open: [], completed: [envelope("a", "completed", ["signed"], T1)] };
    expect(names(detectChanges(state, done, []).events)).toEqual(["envelope.completed"]);
  });

  it("stays silent when the finalization fails and the envelope is sent again", () => {
    const state = initialState({ open: [], completed: [envelope("a", "completed", ["signed"])] });
    const back = { open: [envelope("a", "sent", ["signed"])], completed: [] };
    expect(detectChanges(state, back, []).events).toEqual([]);
  });

  it("reports once an envelope completed after the lists were read", () => {
    const state = initialState({ open: [envelope("a", "sent")], completed: [] });
    const done = envelope("a", "completed", ["signed"], T1);
    const first = detectChanges(state, { open: [], completed: [] }, [done]);
    expect(names(first.events)).toEqual(["signer.signed", "envelope.completed"]);
    const second = detectChanges(first.state, { open: [], completed: [done] }, []);
    expect(second.events).toEqual([]);
    expect(second.state.handled).toEqual({});
  });
});
