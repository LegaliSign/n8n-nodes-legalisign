import type {
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from "n8n-workflow";
import { NodeConnectionTypes, NodeOperationError } from "n8n-workflow";

import { operations } from "./operations";
import { properties } from "./properties";
import { itemError } from "./transport";

export class LegaliSign implements INodeType {
  description: INodeTypeDescription = {
    displayName: "LegaliSign",
    name: "legaliSign",
    icon: {
      light: "file:../../icons/legalisign.svg",
      dark: "file:../../icons/legalisign.dark.svg",
    },
    group: ["output"],
    version: [1],
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: "Send PDF documents for electronic signature and follow them",
    defaults: { name: "LegaliSign" },
    usableAsTool: true,
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: "legaliSignApi", required: true }],
    properties,
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const output: INodeExecutionData[] = [];

    for (let index = 0; index < this.getInputData().length; index++) {
      try {
        const resource = this.getNodeParameter("resource", index) as string;
        const operation = this.getNodeParameter("operation", index) as string;
        const run = operations[resource]?.[operation];
        if (!run) {
          throw new NodeOperationError(
            this.getNode(),
            `Unknown operation: ${resource} ${operation}`,
            { itemIndex: index },
          );
        }
        for (const item of await run(this, index)) {
          output.push({ ...item, pairedItem: { item: index } });
        }
      } catch (error) {
        if (!this.continueOnFail()) throw itemError(this, error, index);
        output.push({
          json: { error: (error as Error).message },
          pairedItem: { item: index },
        });
      }
    }

    return [output];
  }
}
