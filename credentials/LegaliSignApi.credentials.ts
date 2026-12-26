import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  Icon,
  INodeProperties,
} from "n8n-workflow";

export class LegaliSignApi implements ICredentialType {
  name = "legaliSignApi";

  displayName = "LegaliSign API";

  icon: Icon = {
    light: "file:../icons/legalisign.svg",
    dark: "file:../icons/legalisign.dark.svg",
  };

  documentationUrl =
    "https://github.com/LegaliSign/n8n-nodes-legalisign#credentials";

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      required: true,
      default: "",
      placeholder: "lsk_...",
      description:
        "Create a key in LegaliSign under Account > API keys. Grant only the scopes your workflows need.",
    },
    {
      displayName: "Base URL",
      name: "baseUrl",
      type: "string",
      default: "https://app.legalisign.com",
      description: "Change it only to target another LegaliSign environment",
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: {
      headers: {
        Authorization: "=Bearer {{$credentials.apiKey}}",
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
      url: "/api/v1/me",
    },
  };
}
