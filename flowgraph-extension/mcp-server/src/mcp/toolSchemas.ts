import { z, type ZodRawShape } from 'zod';
import {
  SKILL_IDS,
  STUDIO_TOOL_CATALOG,
  formatMcpDoc,
  type JsonObjectSchema,
  type JsonSchemaNode,
  type McpToolAnnotations,
} from './studioToolCatalog.js';

export { SKILL_IDS, type McpToolAnnotations };

export interface StudioToolDefinition {
  name: string;
  title: string;
  category: 'bridge' | 'graph' | 'render' | 'master' | 'qc' | 'bible';
  description: string;
  inputSchema: ZodRawShape;
  annotations: McpToolAnnotations;
}

function jsonSchemaNodeToZod(node: JsonSchemaNode): z.ZodTypeAny {
  let schema: z.ZodTypeAny;

  if (node.anyOf && node.anyOf.length >= 2) {
    const [first, second, ...rest] = node.anyOf.map((sub) => jsonSchemaNodeToZod(sub));
    schema = z.union([first!, second!, ...rest]);
  } else if (node.enum && node.enum.length > 0) {
    const allStrings = node.enum.every((v): v is string => typeof v === 'string');
    if (allStrings) {
      const [first, ...rest] = node.enum as readonly [string, ...string[]];
      schema = z.enum([first, ...rest]);
    } else if (node.enum.length >= 2) {
      const literals = node.enum.map((v) => z.literal(v)) as unknown as [
        z.ZodLiteral<string | number>,
        z.ZodLiteral<string | number>,
        ...Array<z.ZodLiteral<string | number>>,
      ];
      schema = z.union(literals);
    } else {
      schema = z.literal(node.enum[0]!);
    }
  } else {
    switch (node.type) {
      case 'string': {
        let s = z.string();
        if (node.minLength !== undefined) s = s.min(node.minLength);
        if (node.maxLength !== undefined) s = s.max(node.maxLength);
        if (node.pattern !== undefined) s = s.regex(new RegExp(node.pattern));
        schema = s;
        break;
      }
      case 'integer': {
        let n = z.number().int();
        if (node.minimum !== undefined) n = n.min(node.minimum);
        if (node.maximum !== undefined) n = n.max(node.maximum);
        schema = n;
        break;
      }
      case 'number': {
        let n = z.number();
        if (node.minimum !== undefined) n = n.min(node.minimum);
        if (node.maximum !== undefined) n = n.max(node.maximum);
        schema = n;
        break;
      }
      case 'boolean':
        schema = z.boolean();
        break;
      case 'array': {
        let a = z.array(node.items ? jsonSchemaNodeToZod(node.items) : z.unknown());
        if (node.minItems !== undefined) a = a.min(node.minItems);
        if (node.maxItems !== undefined) a = a.max(node.maxItems);
        schema = a;
        break;
      }
      case 'object': {
        if (!node.properties) {
          schema = z.record(z.string(), z.unknown());
        } else {
          const shape = jsonSchemaToZodShape({
            type: 'object',
            properties: node.properties,
            required: node.required,
          });
          const obj = z.object(shape);
          schema =
            node.additionalProperties === false
              ? obj.strict()
              : node.additionalProperties === true
                ? obj.passthrough()
                : obj;
        }
        break;
      }
      default:
        schema = z.unknown();
        break;
    }
  }

  return node.description ? schema.describe(node.description) : schema;
}

export function jsonSchemaToZodShape(params: JsonObjectSchema): ZodRawShape {
  const requiredSet = new Set(params.required ?? []);
  const shape: ZodRawShape = {};
  for (const [key, propNode] of Object.entries(params.properties)) {
    const zType = jsonSchemaNodeToZod(propNode);
    shape[key] = requiredSet.has(key) ? zType : zType.optional();
  }
  return shape;
}

export const CONNECTION_STATUS_TOOL: StudioToolDefinition = {
  name: 'get_studio_connection_status',
  title: 'Get Studio Connection Status',
  category: 'bridge',
  description: formatMcpDoc({
    what: 'Inspects the live connection status between this MCP server and the FlowGraph Studio Chrome extension.',
    when: 'Call first before mutating Studio workflows if you want to verify Studio is open, connected over WebSocket, and switched to MCP mode.',
    params: 'Takes no parameters.',
    returns: 'JSON object with bridgeConnected, controlMode ("chat" | "mcp" | "unknown"), projectId, nodeCount, edgeCount, runStatus, and toolCount.',
  }),
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
};

export const UPLOAD_MEDIA_TOOL: StudioToolDefinition = {
  name: 'upload_media_to_canvas',
  title: 'Upload Local or Remote Media to Studio Canvas',
  category: 'graph',
  description: formatMcpDoc({
    what: 'Reads a local file (filePath), public HTTPS URL (url), or inline base64 dataUrl and ingests it into FlowGraph Studio. Images (PNG/JPEG/WEBP/GIF <= 20MB) are stored in Studio IndexedDB, placed as an uploadImage node (or updated on targetNodeId if uploadImage/imageInput), and auto-wired into targetNodeId. Audio files (MP3/WAV/OGG/M4A/AAC/FLAC <= 35MB) are staged as Studio audio stems usable by get_master_sources and prepare_master. Local video files are rejected because Google Flow requires generated or project-bound videos.',
    when: 'Call when an external AI agent wants to push a real image from disk/URL onto the FlowGraph Canvas (e.g., character/setting reference or i2v start frame) or stage background music/voiceover audio for mastering.',
    params: 'Provide exactly one of filePath, url, or dataUrl; optional fileName, mimeType, title, targetNodeId (auto-wires uploadImage output to targetNodeId or updates target uploadImage/imageInput node), targetHandle, x, y, attachmentId (for audio stem naming).',
    returns: 'JSON receipt: for images, { success, mediaKind: "image", nodeId, kind, title, mediaId, fileName, byteSize, connectedTo? }; for audio, { success, mediaKind: "audio", attachmentId, fileName, mimeType, byteSize }.',
  }),
  inputSchema: {
    filePath: z
      .string()
      .min(1)
      .optional()
      .describe('Absolute path to a local image or audio file readable by the MCP server host.'),
    url: z
      .string()
      .min(1)
      .optional()
      .describe('Public http:// or https:// URL of an image or audio file (private/loopback IPs blocked).'),
    dataUrl: z
      .string()
      .min(1)
      .optional()
      .describe('Inline RFC 2397 base64 data URL (e.g. data:image/png;base64,...).'),
    fileName: z.string().min(1).optional().describe('Optional override filename displayed on Studio node/stem.'),
    mimeType: z.string().min(1).optional().describe('Optional MIME type hint if file lacks extension.'),
    title: z.string().optional().describe('Optional node display title on canvas (images only).'),
    targetNodeId: z
      .string()
      .optional()
      .describe('Optional canvas node ID: updates existing uploadImage/imageInput node in place, or connects new uploadImage to this downstream node (i2v, t2i, reference, interpolation, etc.).'),
    targetHandle: z
      .string()
      .optional()
      .describe('Optional target input handle when connecting to targetNodeId (e.g. "image", "references", "startImage", "endImage").'),
    x: z.number().optional().describe('Optional canvas X coordinate.'),
    y: z.number().optional().describe('Optional canvas Y coordinate.'),
    attachmentId: z.string().optional().describe('Optional stable attachment ID when staging an audio stem for prepare_master.'),
  },
  annotations: { destructiveHint: false, openWorldHint: true },
};

export const COOP_AUDIT_TOOLS: readonly StudioToolDefinition[] = [
  {
    name: 'audit_post_message',
    title: 'Post Message to Co-op Audit Bus',
    category: 'bridge',
    description: formatMcpDoc({
      what: 'Posts a structured message (mission, test report, question, hotfix, or completion notice) to the shared two-agent Co-op Audit Bus, waking any peer currently waiting on audit_wait_message.',
      when: 'Call when coordinating multi-phase audit testing between external AI agents (e.g. Muse AI) and local engineering agents (e.g. Antigravity) without user copy-paste.',
      params: 'sender (string, required), message (string, required), optional recipient ("all"|"antigravity"|"muse-ai", default "all"), kind ("mission"|"report"|"question"|"answer"|"hotfix"|"finding"|"complete"), phase (string), data (object), resetBoard (boolean).',
      returns: 'JSON receipt { success, posted, latestSeq } with redacted secrets/base64.',
    }),
    inputSchema: {
      sender: z.string().min(1).describe('Sender identifier (e.g. "muse-ai" or "antigravity").'),
      recipient: z.string().min(1).optional().describe('Target peer identifier or "all" (default "all").'),
      kind: z
        .enum(['mission', 'report', 'question', 'answer', 'hotfix', 'finding', 'complete'])
        .optional()
        .describe('Message classification.'),
      phase: z.string().optional().describe('Optional audit phase label (e.g. "Phase 1/4").'),
      message: z.string().min(1).describe('Message text (tokens and base64 blobs are automatically redacted).'),
      data: z.record(z.string(), z.unknown()).optional().describe('Optional structured payload attached to the message.'),
      resetBoard: z.boolean().optional().describe('Clears previous board messages/findings before posting seq=1.'),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'audit_wait_message',
    title: 'Wait for Peer Message on Co-op Audit Bus',
    category: 'bridge',
    description: formatMcpDoc({
      what: 'Long-polls the shared Co-op Audit Bus and returns immediately as soon as a new message with seq > afterSeq arrives (or cleanly returns timedOut=true at timeoutMs).',
      when: 'Call after posting an audit report or question to receive the peer agent next mission, hotfix confirmation, or answer in real time.',
      params: 'afterSeq (integer >= 0, default 0), optional excludeSender (string, usually your own sender name), forRecipient (string), timeoutMs (integer 1000..45000, default 25000).',
      returns: 'JSON object { success, timedOut, latestSeq, messages[], findingsSummary }.',
    }),
    inputSchema: {
      afterSeq: z.number().int().min(0).default(0).describe('Only match messages with seq strictly greater than afterSeq.'),
      excludeSender: z.string().optional().describe('Ignore messages from this sender (pass your own sender ID).'),
      forRecipient: z.string().optional().describe('Only match messages addressed to this recipient or "all".'),
      timeoutMs: z.number().int().min(1000).max(45000).optional().describe('Max wait duration in ms (1000..45000, default 25000).'),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'audit_read_board',
    title: 'Read Co-op Audit Board & Findings',
    category: 'bridge',
    description: formatMcpDoc({
      what: 'Reads chronological messages since sinceSeq and the structured PASS/FAIL/WARN/BLOCKED findings ledger from the shared Co-op Audit Bus.',
      when: 'Call at audit start or recovery to inspect past instructions, status transitions, and logged findings.',
      params: 'optional sinceSeq (integer >= 0, default 0), limit (1..200, default 50), includeFindings (boolean, default true).',
      returns: 'JSON object { success, latestSeq, totalMessages, messages[], findingsSummary?, findings? }.',
    }),
    inputSchema: {
      sinceSeq: z.number().int().min(0).optional().describe('Return messages strictly after this sequence number (default 0).'),
      limit: z.number().int().min(1).max(200).optional().describe('Max number of messages to return (default 50).'),
      includeFindings: z.boolean().optional().describe('Include structured findings list and summary (default true).'),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'audit_log_finding',
    title: 'Log Audit Finding Verdict',
    category: 'bridge',
    description: formatMcpDoc({
      what: 'Records a structured verification verdict (PASS, FAIL, WARN, or BLOCKED) into the Co-op Audit ledger and optionally broadcasts it to wake waiting peers.',
      when: 'Call after verifying each subsystem or edge case during collaborative audit testing.',
      params: 'reporter (string), area (string), testCase (string), verdict ("PASS"|"FAIL"|"WARN"|"BLOCKED"), optional severity ("critical"|"high"|"medium"|"low"|"info"), details (string), evidence (object), announceOnBoard (boolean, default true).',
      returns: 'JSON object { success, finding, findingsSummary, latestSeq }.',
    }),
    inputSchema: {
      reporter: z.string().min(1).describe('Reporter identifier (e.g. "muse-ai" or "antigravity").'),
      area: z.string().min(1).describe('Subsystem under test (e.g. "auth", "graph", "provenance", "media", "bible").'),
      testCase: z.string().min(1).describe('Concise name of the verification case.'),
      verdict: z.enum(['PASS', 'FAIL', 'WARN', 'BLOCKED']).describe('Observed test verdict.'),
      severity: z.enum(['critical', 'high', 'medium', 'low', 'info']).optional().describe('Severity level (default "info").'),
      details: z.string().default('').describe('Observed result details (sanitized automatically).'),
      evidence: z.record(z.string(), z.unknown()).optional().describe('Optional sanitized evidence object.'),
      announceOnBoard: z.boolean().optional().describe('Post summary to the message board to wake waiting peers (default true).'),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
];

export const STUDIO_TOOL_DEFINITIONS: readonly StudioToolDefinition[] = STUDIO_TOOL_CATALOG.map((entry) => ({
  name: entry.name,
  title: entry.title,
  category: entry.category,
  description: entry.description,
  inputSchema: jsonSchemaToZodShape(entry.parameters),
  annotations: entry.annotations,
}));

export const ALL_MCP_TOOL_DEFINITIONS: readonly StudioToolDefinition[] = [
  CONNECTION_STATUS_TOOL,
  UPLOAD_MEDIA_TOOL,
  ...COOP_AUDIT_TOOLS,
  ...STUDIO_TOOL_DEFINITIONS,
];
