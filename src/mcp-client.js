import { Client } from '@modelcontextprotocol/sdk/client';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import {
  assertToolAllowed,
  logAuditEvent,
  redactSecrets,
  scanUntrustedInput,
} from './security.js';

/**
 * Create an MCP transport from a server configuration object.
 * Supports stdio, streamable-http, sse, or a pre-built transport instance.
 */
export function createMcpTransport(config) {
  if (config.transport) return config.transport;

  const type = config.type || (config.command ? 'stdio' : config.url ? 'streamable-http' : null);
  if (type === 'stdio') {
    if (!config.command) throw new Error('Stdio MCP config requires "command".');
    return new StdioClientTransport({
      command: config.command,
      args: config.args || [],
      env: config.env ? { ...process.env, ...config.env } : undefined,
      cwd: config.cwd,
    });
  }
  if (type === 'streamable-http' || type === 'http') {
    if (!config.url) throw new Error('HTTP MCP config requires "url".');
    return new StreamableHTTPClientTransport(new URL(config.url), {
      requestInit: config.headers ? { headers: config.headers } : undefined,
    });
  }
  if (type === 'sse') {
    if (!config.url) throw new Error('SSE MCP config requires "url".');
    return new SSEClientTransport(new URL(config.url), {
      requestInit: config.headers ? { headers: config.headers } : undefined,
    });
  }
  throw new Error(`Unsupported MCP transport configuration for server "${config.name || 'unknown'}".`);
}

/**
 * Thin, security-aware wrapper around @modelcontextprotocol/sdk Client.
 */
export class McpClientWrapper {
  constructor(config = {}) {
    this.name = config.name || 'mcp-server';
    this.config = config;
    this.role = config.role || 'researcher';
    this.auditLogPath = config.auditLogPath || 'logs/audit.jsonl';
    this.clientFactory = config.clientFactory || null;
    this.client = null;
    this.transport = null;
    this.connected = false;
  }

  async connect() {
    if (this.connected && this.client) return this;

    this.transport = createMcpTransport(this.config);
    this.client = this.clientFactory
      ? this.clientFactory({ name: 'harness-mcp-client', version: '1.0.0' })
      : new Client({ name: 'harness-mcp-client', version: '1.0.0' });

    await this.client.connect(this.transport);
    this.connected = true;

    logAuditEvent(
      {
        eventType: 'mcp_connect',
        server: this.name,
        role: this.role,
        status: 'ok',
      },
      this.auditLogPath
    );

    return this;
  }

  async listTools() {
    assertToolAllowed(this.role, 'mcp_call', this.auditLogPath);
    if (!this.connected || !this.client) {
      await this.connect();
    }
    const res = await this.client.listTools();
    return Array.isArray(res?.tools) ? res.tools : [];
  }

  async callTool(toolName, args = {}) {
    assertToolAllowed(this.role, 'mcp_call', this.auditLogPath);
    if (!this.connected || !this.client) {
      await this.connect();
    }

    const safeArgs = redactSecrets(args);
    try {
      const result = await this.client.callTool({
        name: toolName,
        arguments: args,
      });

      const serialized = typeof result === 'string' ? result : JSON.stringify(result);
      const scan = scanUntrustedInput(serialized);

      logAuditEvent(
        {
          eventType: 'mcp_tool_call',
          server: this.name,
          toolName,
          args: safeArgs,
          status: 'ok',
          injectionScan: scan.safe ? 'safe' : scan.riskLevel,
        },
        this.auditLogPath
      );

      return {
        ...result,
        _security: scan,
      };
    } catch (err) {
      logAuditEvent(
        {
          eventType: 'mcp_tool_call',
          server: this.name,
          toolName,
          args: safeArgs,
          status: 'error',
          error: redactSecrets(err?.message || String(err)),
        },
        this.auditLogPath
      );
      throw err;
    }
  }

  async close() {
    if (!this.connected) return;
    try {
      if (this.client && typeof this.client.close === 'function') {
        await this.client.close();
      } else if (this.transport && typeof this.transport.close === 'function') {
        await this.transport.close();
      }
    } finally {
      this.connected = false;
      this.client = null;
      this.transport = null;
    }
  }
}

export async function withMcpClient(config, fn) {
  const wrapper = new McpClientWrapper(config);
  await wrapper.connect();
  try {
    return await fn(wrapper);
  } finally {
    await wrapper.close();
  }
}
