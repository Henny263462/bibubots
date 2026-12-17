/**
 * What the extension service needs from the per-person connector container
 * (stdio MCP servers + interactive logins). Implemented by services/connector-client.ts.
 */
export interface ServerSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** Never logged by the connector. */
  secretEnv: Record<string, string>;
}

export interface ConnectorLogin {
  loginId: string;
  state: "running" | "input" | "done" | "error" | "cancelled";
  prompt: string | null;
  secret: boolean;
  error: string | null;
  /** Account label on success (e.g. the e-mail address). */
  label: string | null;
}

export interface ConnectorPort {
  putServer(userId: string, serverId: string, spec: ServerSpec): Promise<void>;
  deleteServer(userId: string, serverId: string): Promise<void>;
  /** MCP endpoint (Streamable HTTP) of a started server, incl. auth headers. */
  mcpEndpoint(userId: string, serverId: string): Promise<{ url: string; headers: Record<string, string> }>;
  /** serverId: run the login in that server's home so the server sees the session. */
  startLogin(userId: string, spec: ServerSpec & { serverId: string }): Promise<string>;
  getLogin(userId: string, loginId: string): Promise<ConnectorLogin>;
  loginInput(userId: string, loginId: string, text: string): Promise<ConnectorLogin>;
  cancelLogin(userId: string, loginId: string): Promise<void>;
}

/** Adapter over services/connector-client.ts. */
export function connectorPort(client: import("../connector-client.js").ConnectorClient): ConnectorPort {
  return {
    putServer: async (u, id, spec) => void (await client.putServer(u, id, spec)),
    deleteServer: async (u, id) => void (await client.deleteServer(u, id)),
    mcpEndpoint: (u, id) => client.mcpUrl(u, id),
    startLogin: async (u, spec) => (await client.startLogin(u, spec)).loginId,
    getLogin: (u, id) => client.getLogin(u, id),
    loginInput: (u, id, text) => client.loginInput(u, id, text),
    cancelLogin: (u, id) => client.cancelLogin(u, id),
  };
}
