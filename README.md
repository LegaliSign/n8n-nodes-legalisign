# @legalisign/n8n-nodes-legalisign

n8n community node for [LegaliSign](https://www.legalisign.com), a free electronic signature service with documents hosted in the European Union. Send PDF documents for signature from a workflow, follow who has signed, and collect the signed files with their proof certificate.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) of the n8n community nodes documentation, with the package name `@legalisign/n8n-nodes-legalisign`.

## Credentials

1. Sign in to LegaliSign and open **Account > API keys**.
2. Create a key with the scopes your workflows need.
3. In n8n, create a **LegaliSign API** credential and paste the key (`lsk_...`).

| Scope | Needed for |
| --- | --- |
| `envelopes:read` | The credential test, the trigger, Get, Get Many, Get Audit Trail, Configure, Download |
| `envelopes:write` | Create, Create and Send, Configure, Update, Cancel, Delete, Add Document, Update Email |
| `envelopes:send` | Create and Send, Send, Resend Invitation |
| `envelopes:sign` | Self-Sign |

A key acts on behalf of its account. Leave `envelopes:sign` out unless you use Self-Sign, above all when an AI agent can use the node as a tool.

## Operations

An envelope holds one or more PDF documents and the people who sign them.

**Envelope**

- **Create and Send**: upload PDF files, set the signers and invite them to sign
- **Create**, **Configure**, **Update**, **Send**: the same, step by step
- **Get**, **Get Many**, **Get Audit Trail**
- **Self-Sign**: sign a draft yourself, as the owner of the API key
- **Cancel**, **Delete**

**Document**

- **Add**: add PDF files to a draft
- **Download**: signed documents, proof certificate, both in one PDF, or original documents

**Signer**

- **Resend Invitation**
- **Update Email**: correct an address and invite the signer again

Other people always sign from the link they receive by email. No API can sign on their behalf.

### Zone placement

- **Automatic**: one signature per signer, side by side at the bottom of the last page of the last document
- **On a Text of the PDF**: the zone is placed on a text that appears exactly once in the document. The PDF needs a text layer: a scan does not work
- **At Coordinates**: page, position and size, as fractions of the page (0 to 1) from its top left corner

## Trigger

The **LegaliSign Trigger** starts a workflow on these events:

| Event | When |
| --- | --- |
| `envelope.sent` | The invitations were sent |
| `signer.signed` | A signer has signed |
| `signer.declined` | A signer refused to sign, which also cancels the envelope |
| `envelope.completed` | Everyone has signed, or the owner closed the envelope early: the signed PDF is available |
| `envelope.cancelled` | The envelope was cancelled |

Each item holds `event`, `envelope` and, for the signer events, `signer`.

The trigger polls LegaliSign at the interval you choose, and works on n8n instances that are not reachable from the internet. Good to know:

- Activating the workflow sets the starting point: earlier events are not reported.
- An envelope sent and cancelled between two polls is not reported.
- A manual test returns a recent real example of the selected events.

## Example: from a form to the signed contract

1. **n8n Form Trigger** or any node that outputs a PDF
2. **LegaliSign**, Create and Send, with the signer name and email from the form

Then, in a second workflow:

1. **LegaliSign Trigger** on Envelope Completed
2. **LegaliSign**, Document, Download, with `{{ $json.envelope.id }}` as Envelope ID
3. **Google Drive**, **Nextcloud**, **Email**... to file the signed PDF

## Limits and errors

- 120 requests per minute per API key, 10 combined PDF downloads per minute.
- 20 signers per envelope, 30 envelopes sent per account over 24 hours. Self-signed envelopes do not count.
- Signed documents are deleted 90 days after the last signature: use the trigger and the Download operation to file them in your own storage.
- When LegaliSign refuses a step of Create and Send, such as an invalid email address, the draft is deleted, so that a retry does not leave copies behind. After a network or server error the envelope is kept and the error gives its ID: check its status before running the node again.

## Compatibility

Tested with n8n 2.50.20.

## Resources

- [LegaliSign](https://www.legalisign.com)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE)
