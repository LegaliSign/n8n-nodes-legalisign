import type {
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
  IPollFunctions,
} from "n8n-workflow";
import { NodeConnectionTypes } from "n8n-workflow";

import {
  errorStatus,
  getEnvelope,
  itemError,
  listEnvelopes,
  PAGE_SIZE,
} from "../LegaliSign/transport";
import type { Envelope, EnvelopeStatus } from "../LegaliSign/types";
import {
  detectChanges,
  initialState,
  missingIds,
  type EnvelopeEvent,
  type EventType,
  type PollState,
  type Snapshot,
} from "./changes";

// Where to look for a real example of each event in a manual test.
const SAMPLE_STATUS: Record<EventType, EnvelopeStatus> = {
  "envelope.sent": "sent",
  "envelope.completed": "completed",
  "envelope.cancelled": "cancelled",
  "signer.signed": "completed",
  "signer.declined": "cancelled",
};

async function readSnapshot(context: IPollFunctions): Promise<Snapshot> {
  // One after the other, in this order: an envelope that completes in between
  // is in both lists rather than in none.
  const open = await listEnvelopes(context, { status: "sent" });
  const completed = await listEnvelopes(context, {
    status: "completed",
    max: PAGE_SIZE,
  });
  return { open, completed };
}

async function readMissing(
  context: IPollFunctions,
  ids: string[],
): Promise<Envelope[]> {
  const envelopes: Envelope[] = [];
  for (const id of ids) {
    try {
      const envelope = await getEnvelope(context, id);
      // The detail also returns the zones, which the lists do not.
      for (const document of envelope.documents) delete document.fields;
      envelopes.push(envelope);
    } catch (error) {
      // Deleted since the last poll.
      if (errorStatus(error) !== 404) throw itemError(context, error, 0);
    }
  }
  return envelopes;
}

async function readSample(
  context: IPollFunctions,
  events: EventType[],
): Promise<EnvelopeEvent[]> {
  for (const event of events) {
    const envelopes = await listEnvelopes(context, {
      status: SAMPLE_STATUS[event],
      max: 25,
    });
    for (const envelope of envelopes) {
      if (event.startsWith("envelope.")) {
        return [{ event, signer: null, envelope }];
      }
      const status = event === "signer.signed" ? "signed" : "declined";
      const signer = envelope.signers.find((entry) => entry.status === status);
      if (signer) return [{ event, signer, envelope }];
    }
  }
  return [];
}

export class LegaliSignTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: "LegaliSign Trigger",
    name: "legaliSignTrigger",
    icon: {
      light: "file:../../icons/legalisign.svg",
      dark: "file:../../icons/legalisign.dark.svg",
    },
    group: ["trigger"],
    version: [1],
    subtitle: '={{$parameter["events"].join(", ")}}',
    description:
      "Starts the workflow when a document is sent, signed, declined, completed or cancelled in LegaliSign",
    defaults: { name: "LegaliSign Trigger" },
    polling: true,
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: "legaliSignApi", required: true }],
    properties: [
      {
        displayName: "Events",
        name: "events",
        type: "multiOptions",
        required: true,
        default: ["envelope.completed"],
        options: [
          {
            name: "Envelope Cancelled",
            value: "envelope.cancelled",
            description: "The envelope was cancelled or a signer declined",
          },
          {
            name: "Envelope Completed",
            value: "envelope.completed",
            description:
              "Everyone has signed or the owner closed the envelope early: the signed PDF is available",
          },
          {
            name: "Envelope Sent",
            value: "envelope.sent",
            description: "The invitations to sign were sent",
          },
          {
            name: "Signer Declined",
            value: "signer.declined",
            description: "A signer refused to sign",
          },
          {
            name: "Signer Signed",
            value: "signer.signed",
            description: "A signer has signed",
          },
        ],
      },
    ],
  };

  async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
    const selected = this.getNodeParameter("events") as EventType[];
    const output = (events: EnvelopeEvent[]) =>
      events.length ? [this.helpers.returnJsonArray(events)] : null;

    if (this.getMode() === "manual") {
      return output(await readSample(this, selected));
    }

    const staticData = this.getWorkflowStaticData("node");
    const state = staticData.state as PollState | undefined;
    const snapshot = await readSnapshot(this);
    // First poll: what already exists is the baseline, not news.
    if (!state) {
      staticData.state = initialState(snapshot);
      return null;
    }

    const missing = await readMissing(this, missingIds(state, snapshot));
    const changes = detectChanges(state, snapshot, missing);
    // Saved last: a failed request leaves the state as is, and the next poll
    // finds the same changes again.
    staticData.state = changes.state;
    return output(
      changes.events.filter(({ event }) => selected.includes(event)),
    );
  }
}
