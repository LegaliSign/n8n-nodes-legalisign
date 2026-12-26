import type { IDataObject } from "n8n-workflow";

import type { Envelope, Signer } from "../LegaliSign/types";

// Same names as the events of the LegaliSign API.
export type EventType =
  | "envelope.sent"
  | "envelope.completed"
  | "envelope.cancelled"
  | "signer.signed"
  | "signer.declined";

export interface EnvelopeEvent extends IDataObject {
  event: EventType;
  signer: Signer | null;
  envelope: Envelope;
}

type SignerStatuses = Record<string, string>;

// Persisted between two polls in the static data of the workflow.
export type PollState = {
  // Envelopes out for signature at the last poll, or whose signed files were
  // still being produced, with their signers' status.
  open: Record<string, SignerStatuses>;
  // Latest completion date already handled.
  completedUntil: string;
  // Completed envelopes handled without having been in the completed list, with
  // their completion date: they may still show up there later.
  handled: Record<string, string>;
};

export type Snapshot = {
  // Every envelope out for signature.
  open: Envelope[];
  // Recent completed envelopes: catches those sent and completed between two
  // polls, or signed by their owner, which are never seen as open.
  completed: Envelope[];
};

function signerStatuses(envelope: Envelope): SignerStatuses {
  return Object.fromEntries(
    envelope.signers.map((signer) => [signer.id, signer.status]),
  );
}

function latestCompletion(envelopes: Envelope[], from: string): string {
  // ISO 8601 dates in UTC: the alphabetical order is the chronological one.
  return envelopes.reduce(
    (latest, { completedAt }) =>
      completedAt && completedAt > latest ? completedAt : latest,
    from,
  );
}

// The status turns to "completed" before the signed files exist, and goes back
// to "sent" if they cannot be produced: only the completion date is final.
const isFinalizing = ({ status, completedAt }: Envelope): boolean =>
  status === "completed" && !completedAt;

const isOpen = (envelope: Envelope): boolean =>
  envelope.status === "sent" || isFinalizing(envelope);

// An envelope can complete between the two list calls and appear in both: the
// completed version wins.
function openOnly({ open, completed }: Snapshot): Envelope[] {
  const done = new Set(completed.map((envelope) => envelope.id));
  return [
    ...open.filter((envelope) => !done.has(envelope.id)),
    ...completed.filter(isFinalizing),
  ];
}

export function initialState(snapshot: Snapshot): PollState {
  return {
    open: Object.fromEntries(
      openOnly(snapshot).map((envelope) => [
        envelope.id,
        signerStatuses(envelope),
      ]),
    ),
    completedUntil: latestCompletion(snapshot.completed, ""),
    handled: {},
  };
}

// Envelopes that were open at the last poll and are in neither list any more:
// their current state has to be read one by one.
export function missingIds(state: PollState, snapshot: Snapshot): string[] {
  const listed = new Set(
    [...snapshot.open, ...snapshot.completed].map((envelope) => envelope.id),
  );
  return Object.keys(state.open).filter((id) => !listed.has(id));
}

function eventsOf(
  envelope: Envelope,
  before: SignerStatuses | undefined,
): EnvelopeEvent[] {
  const events: EnvelopeEvent[] = [];
  if (!before && envelope.status === "sent") {
    events.push({ event: "envelope.sent", signer: null, envelope });
  }
  for (const signer of envelope.signers) {
    if (signer.status === before?.[signer.id]) continue;
    if (signer.status === "signed") {
      events.push({ event: "signer.signed", signer, envelope });
    } else if (signer.status === "declined") {
      events.push({ event: "signer.declined", signer, envelope });
    }
  }
  if (envelope.status === "completed" && !isFinalizing(envelope)) {
    events.push({ event: "envelope.completed", signer: null, envelope });
  } else if (envelope.status === "cancelled") {
    events.push({ event: "envelope.cancelled", signer: null, envelope });
  }
  return events;
}

// `missing` holds the envelopes of missingIds() that still exist.
export function detectChanges(
  state: PollState,
  snapshot: Snapshot,
  missing: Envelope[],
): { events: EnvelopeEvent[]; state: PollState } {
  const completed = snapshot.completed.filter(
    ({ id, completedAt }) =>
      completedAt &&
      (id in state.open ||
        (!(id in state.handled) && completedAt > state.completedUntil)),
  );
  // An envelope missed by the pagination can still be open.
  const open = [
    ...openOnly(snapshot),
    ...missing.filter(isOpen),
  ];
  const closed = missing.filter((envelope) => !isOpen(envelope));
  const completedUntil = latestCompletion(
    snapshot.completed,
    state.completedUntil,
  );
  const handled = {
    ...state.handled,
    ...Object.fromEntries(
      closed.map((envelope) => [envelope.id, envelope.completedAt ?? ""]),
    ),
  };

  return {
    events: [...open, ...closed, ...completed].flatMap((envelope) =>
      eventsOf(envelope, state.open[envelope.id]),
    ),
    state: {
      open: Object.fromEntries(
        open.map((envelope) => [envelope.id, signerStatuses(envelope)]),
      ),
      completedUntil,
      // Dates up to `completedUntil` are already filtered out by date.
      handled: Object.fromEntries(
        Object.entries(handled).filter(([, date]) => date > completedUntil),
      ),
    },
  };
}
