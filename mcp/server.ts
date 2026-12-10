import readline from 'node:readline';

const BASE_URL = (process.env.NEOFTP_URL || 'http://127.0.0.1:4780').replace(/\/$/, '');
const TOKEN = process.env.NEOFTP_API_TOKEN || '';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: 'neoftp_list_sites',
    description: 'List saved NeoFTP sites that have AI access enabled (no secrets returned).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'neoftp_list_sessions',
    description: 'List currently connected AI-accessible remote sessions and their working directories.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'neoftp_connect',
    description: 'Connect to a saved AI-enabled NeoFTP site by its siteId.',
    inputSchema: {
      type: 'object',
      properties: { siteId: { type: 'string', description: 'Saved site ID from neoftp_list_sites' } },
      required: ['siteId'],
    },
  },
  {
    name: 'neoftp_disconnect',
    description: 'Disconnect an active NeoFTP session by sessionId.',
    inputSchema: {
      type: 'object',
      properties: { sessionId: { type: 'string' } },
      required: ['sessionId'],
    },
  },
  {
    name: 'neoftp_list_dir',
    description: 'List files and folders in a remote directory (or local directory if target="local").',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['remote', 'local'], default: 'remote' },
        sessionId: { type: 'string', description: 'Required when target is remote' },
        path: { type: 'string', description: 'Directory path to list' },
      },
      required: ['path'],
    },
  },
  {
    name: 'neoftp_read_file',
    description: 'Read text contents of a remote (or local) file.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['remote', 'local'], default: 'remote' },
        sessionId: { type: 'string', description: 'Required when target is remote' },
        path: { type: 'string', description: 'Full file path' },
      },
      required: ['path'],
    },
  },
  {
    name: 'neoftp_write_file',
    description: 'Write UTF-8 text to a remote file (requires AI Read & Write mode in NeoFTP).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['sessionId', 'path', 'content'],
    },
  },
  {
    name: 'neoftp_mkdir',
    description: 'Create a remote directory (requires AI Read & Write mode).',
    inputSchema: {
      type: 'object',
      properties: { sessionId: { type: 'string' }, path: { type: 'string' } },
      required: ['sessionId', 'path'],
    },
  },
  {
    name: 'neoftp_rename',
    description: 'Rename or move a remote file/folder (requires AI Read & Write mode).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        oldPath: { type: 'string' },
        newPath: { type: 'string' },
      },
      required: ['sessionId', 'oldPath', 'newPath'],
    },
  },
  {
    name: 'neoftp_delete',
    description: 'Delete a remote file or directory (requires AI Read & Write mode).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        path: { type: 'string' },
        isDir: { type: 'boolean', default: false },
      },
      required: ['sessionId', 'path'],
    },
  },
  {
    name: 'neoftp_chmod',
    description: 'Change POSIX octal permissions on a remote path (e.g. "0755").',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        path: { type: 'string' },
        mode: { type: 'string', description: 'Octal permissions such as 0644 or 0755' },
      },
      required: ['sessionId', 'path', 'mode'],
    },
  },
  {
    name: 'neoftp_transfer',
    description: 'Queue a high-speed upload or download between local and remote paths (requires AI Read & Write mode).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        direction: { type: 'string', enum: ['upload', 'download'] },
        localPath: { type: 'string', description: 'Local file/dir (upload) or destination local dir (download)' },
        remotePath: { type: 'string', description: 'Destination remote dir (upload) or remote file/dir (download)' },
      },
      required: ['sessionId', 'direction', 'localPath', 'remotePath'],
    },
  },
  {
    name: 'neoftp_list_transfers',
    description: 'Inspect current transfer queue progress, speeds, and errors.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'neoftp_compare_dirs',
    description: 'Compare a local directory and a remote directory to see newer, missing, or size-different files.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        localDir: { type: 'string' },
        remoteDir: { type: 'string' },
      },
      required: ['sessionId', 'localDir', 'remoteDir'],
    },
  },
  {
    name: 'neoftp_exec',
    description: 'Run an SSH shell command (SFTP) or raw FTP command (requires AI Read & Write mode).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        command: { type: 'string' },
      },
      required: ['sessionId', 'command'],
    },
  },
];

const RESOURCES = [
  {
    uri: 'neoftp://sites',
    name: 'NeoFTP AI-Enabled Sites',
    description: 'JSON list of saved sites with AI access enabled',
    mimeType: 'application/json',
  },
  {
    uri: 'neoftp://sessions',
    name: 'NeoFTP Active Sessions',
    description: 'Currently connected AI-accessible server sessions',
    mimeType: 'application/json',
  },
  {
    uri: 'neoftp://transfers',
    name: 'NeoFTP Transfer Queue',
    description: 'Live upload and download transfer queue',
    mimeType: 'application/json',
  },
];

async function apiCall(
  method: string,
  endpoint: string,
  body?: unknown
): Promise<unknown> {
  if (!TOKEN) {
    throw new Error(
      'NEOFTP_API_TOKEN is not set. Copy the MCP config from NeoFTP -> AI Bridge.'
    );
  }
  const resp = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!resp.ok) {
    throw new Error(
      typeof json.error === 'string'
        ? json.error
        : `NeoFTP API error (${resp.status})`
    );
  }
  return json;
}

async function callTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  switch (name) {
    case 'neoftp_list_sites':
      return apiCall('GET', '/api/sites');
    case 'neoftp_list_sessions':
      return apiCall('GET', '/api/sessions');
    case 'neoftp_connect':
      return apiCall('POST', '/api/sessions/connect', { siteId: args.siteId });
    case 'neoftp_disconnect':
      return apiCall('DELETE', `/api/sessions/${encodeURIComponent(String(args.sessionId))}`);
    case 'neoftp_list_dir': {
      const target = args.target === 'local' ? 'local' : 'remote';
      const p = encodeURIComponent(String(args.path || '/'));
      if (target === 'local') {
        return apiCall('GET', `/api/local/list?path=${p}`);
      }
      return apiCall(
        'GET',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/list?path=${p}`
      );
    }
    case 'neoftp_read_file': {
      const target = args.target === 'local' ? 'local' : 'remote';
      const p = encodeURIComponent(String(args.path));
      if (target === 'local') {
        return apiCall('GET', `/api/local/read?path=${p}`);
      }
      return apiCall(
        'GET',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/read?path=${p}`
      );
    }
    case 'neoftp_write_file':
      return apiCall(
        'POST',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/write`,
        { path: args.path, content: args.content }
      );
    case 'neoftp_mkdir':
      return apiCall(
        'POST',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/mkdir`,
        { path: args.path }
      );
    case 'neoftp_rename':
      return apiCall(
        'POST',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/rename`,
        { oldPath: args.oldPath, newPath: args.newPath }
      );
    case 'neoftp_delete':
      return apiCall(
        'POST',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/delete`,
        { path: args.path, isDir: Boolean(args.isDir) }
      );
    case 'neoftp_chmod':
      return apiCall(
        'POST',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/chmod`,
        { path: args.path, mode: args.mode }
      );
    case 'neoftp_transfer':
      if (args.direction === 'upload') {
        return apiCall('POST', '/api/transfers/upload', {
          sessionId: args.sessionId,
          localPath: args.localPath,
          remoteDir: args.remotePath,
        });
      }
      return apiCall('POST', '/api/transfers/download', {
        sessionId: args.sessionId,
        remotePath: args.remotePath,
        localDir: args.localPath,
      });
    case 'neoftp_list_transfers':
      return apiCall('GET', '/api/transfers');
    case 'neoftp_compare_dirs':
      return apiCall('POST', '/api/sync/compare', {
        sessionId: args.sessionId,
        localDir: args.localDir,
        remoteDir: args.remoteDir,
      });
    case 'neoftp_exec':
      return apiCall(
        'POST',
        `/api/sessions/${encodeURIComponent(String(args.sessionId))}/exec`,
        { command: args.command }
      );
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(msg: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

async function handleMessage(req: JsonRpcRequest): Promise<void> {
  if (req.id === undefined) {
    // JSON-RPC notification (e.g. notifications/initialized) — no response
    return;
  }

  try {
    if (req.method === 'initialize') {
      return send({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'neoftp-mcp', version: '0.1.0' },
        },
      });
    }

    if (req.method === 'ping') {
      return send({ jsonrpc: '2.0', id: req.id, result: {} });
    }

    if (req.method === 'tools/list') {
      return send({ jsonrpc: '2.0', id: req.id, result: { tools: TOOLS } });
    }

    if (req.method === 'tools/call') {
      const params = req.params || {};
      const name = String(params.name || '');
      const args = (params.arguments as Record<string, unknown>) || {};
      try {
        const data = await callTool(name, args);
        return send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          },
        });
      } catch (err) {
        return send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: err instanceof Error ? err.message : String(err),
              },
            ],
          },
        });
      }
    }

    if (req.method === 'resources/list') {
      return send({
        jsonrpc: '2.0',
        id: req.id,
        result: { resources: RESOURCES },
      });
    }

    if (req.method === 'resources/read') {
      const uri = String(req.params?.uri || '');
      let data: unknown;
      if (uri === 'neoftp://sites') data = await apiCall('GET', '/api/sites');
      else if (uri === 'neoftp://sessions')
        data = await apiCall('GET', '/api/sessions');
      else if (uri === 'neoftp://transfers')
        data = await apiCall('GET', '/api/transfers');
      else throw new Error(`Unknown resource URI: ${uri}`);

      return send({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      });
    }

    send({
      jsonrpc: '2.0',
      id: req.id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    });
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id: req.id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed) as JsonRpcRequest;
    void handleMessage(req);
  } catch {
    send({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
  }
});
