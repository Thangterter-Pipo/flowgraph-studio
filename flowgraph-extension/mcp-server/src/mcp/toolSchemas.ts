import { z, type ZodRawShape } from 'zod';

export const SKILL_IDS = [
  'intent-analysis',
  'screenwriting',
  'storytelling',
  'character-consistency',
  'shot-planning',
  'cinematography',
  'motion-continuity',
  'prompt-engineering',
  'model-selection',
  'transition-planning',
  'audio-design',
  'master-delivery',
  'workflow-planning',
  'graph-compilation',
  'graph-validation',
  'quality-control',
  'error-diagnosis',
  'self-healing',
] as const;

export interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface StudioToolDefinition {
  name: string;
  title: string;
  category: 'bridge' | 'graph' | 'render' | 'master' | 'qc' | 'bible';
  description: string;
  inputSchema: ZodRawShape;
  annotations: McpToolAnnotations;
}

function doc(parts: {
  what: string;
  when: string;
  params: string;
  returns: string;
}): string {
  return [
    `What it does: ${parts.what}`,
    `When to call: ${parts.when}`,
    `Parameters: ${parts.params}`,
    `Returns: ${parts.returns}`,
  ].join('\n');
}

const VideoIntentEntitySchema = z
  .object({
    id: z.string().min(1).describe('Stable entity identifier (e.g., "hero_alice").'),
    description: z.string().min(1).describe('Visual identity summary of the character, prop, or subject.'),
    consistency: z
      .enum(['strict', 'flexible', 'off'])
      .describe('strict for unchanged recurring characters/hero products; flexible/off for transforming subjects or B-roll.'),
    voice: z
      .string()
      .max(300)
      .optional()
      .describe('Optional Voice Bible profile (accent, age, gender, timbre, cadence) for Veo/Omni lip-sync.'),
    dna: z
      .object({
        ageGender: z.string().max(300).optional(),
        face: z.string().max(300).optional(),
        hair: z.string().max(300).optional(),
        wardrobe: z.string().max(300).optional(),
        proportions: z.string().max(300).optional(),
        accessories: z.string().max(300).optional(),
        personality: z.string().max(300).optional(),
        forbiddenDrift: z.string().max(300).optional(),
      })
      .strict()
      .optional()
      .describe('Structured Character/Prop DNA dossier for Stage-1 Look-Dev sheet generation.'),
    anchorMode: z
      .enum(['auto', 'single_hero', 'dna_sheet', 'dna_sheet_to_hero'])
      .optional()
      .describe('Look-Dev anchor pipeline strategy for recurring entities.'),
    referenceNodeId: z
      .string()
      .min(1)
      .max(128)
      .optional()
      .describe('Optional existing IMAGE node ID in current graph to reuse as anchor (never guess).'),
  })
  .strict();

const VideoIntentShotSchema = z
  .object({
    id: z.string().min(1).describe('Unique shot identifier (e.g., "shot_01").'),
    action: z.string().min(1).describe('Visual action happening during this shot.'),
    camera: z.string().optional().describe('Shot scale, lens perspective, and camera movement.'),
    lighting: z.string().optional().describe('Lighting direction, atmosphere, and natural palette words.'),
    environment: z.string().optional().describe('Spatial setting and recurring props in this shot.'),
    spatial: z.string().max(400).optional().describe('Left/Center/Right blocking and prop cardinality lock.'),
    dialogue: z.string().max(500).optional().describe('Verbatim spoken line(s) for Veo/Omni lip-sync.'),
    speakerIds: z.array(z.string()).optional().describe('Subset of entityIds speaking in this shot.'),
    audio: z.string().optional().describe('Diegetic SFX, Foley, or ambience cue.'),
    durationSeconds: z.number().min(1).max(15).describe('Shot duration in seconds (1..15).'),
    entityIds: z.array(z.string()).describe('Entity IDs appearing in this shot.'),
    boundary: z
      .enum([
        'initial',
        'hard_cut',
        'match_cut',
        'cut_on_action',
        'beat_cut',
        'whip_pan',
        'continuous',
        'extend',
        'morph',
        'crossfade',
      ])
      .describe('Transition from previous shot ("initial" for first shot).'),
    startFrame: z.string().optional().describe('Required visual description when boundary="morph".'),
    endFrame: z.string().optional().describe('Required visual description when boundary="morph".'),
    strategy: z
      .enum(['auto', 't2v', 'keyframe_i2v', 'reference'])
      .optional()
      .describe('Generation strategy per shot.'),
  })
  .strict();

const VideoIntentSchema = z
  .object({
    genre: z.string().min(1).describe('Video genre/theme (e.g., "sci-fi short", "cooking asmr").'),
    durationSeconds: z.number().min(1).max(180).describe('Target total runtime in seconds (1..180).'),
    aspectRatio: z.enum(['9:16', '16:9', '1:1']).describe('Target frame aspect ratio.'),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).optional(),
    style: z.string().optional().describe('Visual style anchor across all shots.'),
    serviceTier: z
      .enum(['SERVICE_TIER_ENTRY', 'SERVICE_TIER_INTERMEDIATE', 'SERVICE_TIER_ADVANCED'])
      .optional(),
    qualityTarget: z.enum(['draft', 'standard', 'master']).optional(),
    entities: z.array(VideoIntentEntitySchema).max(12),
    shots: z.array(VideoIntentShotSchema).min(1).max(24),
    crossfadeSeconds: z.number().min(0).max(2).optional(),
  })
  .strict();

export const CONNECTION_STATUS_TOOL: StudioToolDefinition = {
  name: 'get_studio_connection_status',
  title: 'Get Studio Connection Status',
  category: 'bridge',
  description: doc({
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
  description: doc({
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
    description: doc({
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
    description: doc({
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
    description: doc({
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
    description: doc({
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

export const STUDIO_TOOL_DEFINITIONS: readonly StudioToolDefinition[] = [
  // === Graph & Workflow Planning Tools (15) ===
  {
    name: 'plan_video_workflow',
    title: 'Plan Video Workflow',
    category: 'graph',
    description: doc({
      what: 'Compiles a structured multi-shot video intent into a validated FlowGraph DAG plan without modifying the canvas or spending credits.',
      when: 'Call when designing a new multi-shot video or commercial before applying nodes onto the canvas.',
      params: 'intent (object): genre, durationSeconds, aspectRatio ("9:16"|"16:9"|"1:1"), entities[] (Character DNA/voice/consistency), shots[] (action, durationSeconds, entityIds, boundary, strategy).',
      returns: 'JSON plan summary containing planId, compiled node/edge counts, validation warnings, and credit/capability analysis.',
    }),
    inputSchema: {
      intent: VideoIntentSchema.describe('Complete structured video intent with entities and shots.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'build_planned_video',
    title: 'Build Planned Video',
    category: 'graph',
    description: doc({
      what: 'Materializes a previously compiled planId from plan_video_workflow onto the live FlowGraph Studio canvas.',
      when: 'Call immediately after plan_video_workflow succeeds; run validate_graph afterwards. Never renders automatically.',
      params: 'planId (string, required) from plan_video_workflow; mode ("reconcile"|"append"|"replace", optional, default reconcile).',
      returns: 'JSON summary with applied nodes, edges, and validation result.',
    }),
    inputSchema: {
      planId: z.string().min(1).describe('Plan ID returned by plan_video_workflow.'),
      mode: z
        .enum(['reconcile', 'append', 'replace'])
        .optional()
        .describe('replace replaces existing canvas; reconcile updates/cleans branch; append adds parallel branch.'),
    },
    annotations: { destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'get_available_nodes',
    title: 'Get Available Nodes',
    category: 'graph',
    description: doc({
      what: 'Lists all 31 FlowGraph Studio node types along with exact input/output handle names and default config keys.',
      when: 'Call before calling add_node or build_workflow manually so handle names and node kinds are exact.',
      params: 'Takes no parameters.',
      returns: 'JSON array of supported node schemas with kind, handles, and config defaults.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_current_graph',
    title: 'Get Current Graph',
    category: 'graph',
    description: doc({
      what: 'Reads the current FlowGraph canvas snapshot including every node ID, kind, title, config, runtime status, and edge wiring.',
      when: 'Call to inspect existing workflow topology before updating nodes, diagnosing errors, or checking render readiness.',
      params: 'Takes no parameters.',
      returns: 'JSON object with nodes[] and edges[] currently present on the active project canvas.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'build_workflow',
    title: 'Build Workflow',
    category: 'graph',
    description: doc({
      what: 'Builds or reconciles multiple canvas nodes and connections atomically in one transaction without rendering.',
      when: 'Use when building custom node topologies manually (for standard multi-shot videos, prefer plan_video_workflow + build_planned_video).',
      params: 'nodes[] ({alias, kind, title?, config?, x?, y?}), edges[] ({source, sourceHandle, target, targetHandle}), optional mode ("reconcile"|"append"|"replace").',
      returns: 'JSON mapping aliases to created node IDs, edge count, and graph validation status.',
    }),
    inputSchema: {
      mode: z.enum(['reconcile', 'append', 'replace']).optional(),
      nodes: z.array(
        z
          .object({
            alias: z.string().min(1),
            kind: z.string().min(1),
            title: z.string().optional(),
            config: z.record(z.string(), z.unknown()).optional(),
            x: z.number().optional(),
            y: z.number().optional(),
          })
          .passthrough(),
      ),
      edges: z.array(
        z
          .object({
            source: z.string().min(1),
            sourceHandle: z.string().min(1),
            target: z.string().min(1),
            targetHandle: z.string().min(1),
          })
          .passthrough(),
      ),
    },
    annotations: { destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'add_node',
    title: 'Add Node',
    category: 'graph',
    description: doc({
      what: 'Adds a single FlowGraph node onto the active canvas.',
      when: 'Use for small incremental additions (like adding a note, delay, download, or single generator node) to an existing graph.',
      params: 'kind (string, required — one of 31 FlowGraph node kinds), optional title, x, y, and config object.',
      returns: 'JSON object containing success and newly created nodeId/title.',
    }),
    inputSchema: {
      kind: z.string().min(1).describe('Supported FlowGraph node kind from get_available_nodes.'),
      title: z.string().optional().describe('Optional display title on canvas.'),
      x: z.number().optional(),
      y: z.number().optional(),
      config: z.record(z.string(), z.unknown()).optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'import_chat_image',
    title: 'Import Chat Image',
    category: 'graph',
    description: doc({
      what: 'Imports a user-attached image from the Studio chat tray into IndexedDB and creates/populates an uploadImage node.',
      when: 'Call when the user attached reference image(s) inside Studio chat and asked to wire them into the workflow.',
      params: 'Optional attachmentId, 1-based index, title, targetNodeId, targetHandle, x, y.',
      returns: 'JSON object with local media reference and created/connected node IDs.',
    }),
    inputSchema: {
      attachmentId: z.string().optional(),
      index: z.number().int().min(1).optional(),
      title: z.string().optional(),
      targetNodeId: z.string().optional(),
      targetHandle: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'generate_reference_image',
    title: 'Generate Reference Image',
    category: 'graph',
    description: doc({
      what: 'Generates a full-bleed character/setting/prop reference image via the configured AI Image Gateway and wires an uploadImage node.',
      when: 'Call when Stage-1 visual anchor image generation is requested and AI Gateway image generation is enabled in Studio Settings.',
      params: 'prompt (string, required), optional title, aspectRatio ("16:9"|"9:16"|"1:1"), targetNodeId, targetHandle, x, y.',
      returns: 'JSON object with created uploadImage node ID, dimensions, and connection outcome.',
    }),
    inputSchema: {
      prompt: z.string().min(1).describe('Detailed full-bleed English image prompt (no frames/borders/watermarks).'),
      title: z.string().optional(),
      aspectRatio: z.enum(['16:9', '9:16', '1:1']).optional(),
      targetNodeId: z.string().optional(),
      targetHandle: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'update_node_config',
    title: 'Update Node Config',
    category: 'graph',
    description: doc({
      what: 'Updates the title or config key-value fields of an existing node on the canvas.',
      when: 'Call to edit prompts, model variants, aspect ratios, durations, or transition settings on an existing node.',
      params: 'nodeId (string, required), config (object, required), optional title and expectedPrompt guard.',
      returns: 'JSON confirmation with updated node ID and merged config fields.',
    }),
    inputSchema: {
      nodeId: z.string().min(1),
      title: z.string().optional(),
      expectedPrompt: z.string().optional(),
      config: z.record(z.string(), z.unknown()),
    },
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'connect_nodes',
    title: 'Connect Nodes',
    category: 'graph',
    description: doc({
      what: 'Creates a validated typed edge between an output handle of sourceNodeId and an input handle of targetNodeId.',
      when: 'Call after adding nodes manually to wire prompt/image/video data flow.',
      params: 'sourceNodeId, sourceHandle, targetNodeId, targetHandle (all required strings).',
      returns: 'JSON confirmation with created edgeId or port mismatch explanation.',
    }),
    inputSchema: {
      sourceNodeId: z.string().min(1),
      sourceHandle: z.string().min(1),
      targetNodeId: z.string().min(1),
      targetHandle: z.string().min(1),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'disconnect_edge',
    title: 'Disconnect Edge',
    category: 'graph',
    description: doc({
      what: 'Removes an existing connection edge from the canvas by edgeId.',
      when: 'Call when rewiring connections between nodes.',
      params: 'edgeId (string, required) obtained from get_current_graph.',
      returns: 'JSON confirmation of removal.',
    }),
    inputSchema: {
      edgeId: z.string().min(1),
    },
    annotations: { destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'remove_node',
    title: 'Remove Node',
    category: 'graph',
    description: doc({
      what: 'Removes a node and all attached edges from the active canvas.',
      when: 'Call to delete redundant or broken nodes.',
      params: 'nodeId (string, required) obtained from get_current_graph.',
      returns: 'JSON confirmation of removed node and edges.',
    }),
    inputSchema: {
      nodeId: z.string().min(1),
    },
    annotations: { destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'clear_canvas',
    title: 'Clear Canvas',
    category: 'graph',
    description: doc({
      what: 'Requests explicit interactive confirmation in FlowGraph Studio UI before wiping all nodes and edges from the canvas.',
      when: 'Call ONLY when starting an entirely fresh workflow and user confirmation in Studio UI is acceptable.',
      params: 'Takes no parameters.',
      returns: 'JSON outcome showing whether the user approved or cancelled clearing and counts removed.',
    }),
    inputSchema: {},
    annotations: { destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'auto_layout',
    title: 'Auto Layout',
    category: 'graph',
    description: doc({
      what: 'Recomputes clean visual x/y coordinates for all nodes on the canvas.',
      when: 'Call after manual node additions/removals so the graph looks tidy and readable.',
      params: 'Optional strategy ("pipeline" | "diamond" | "grid"), defaults to "pipeline".',
      returns: 'JSON summary of repositioned node count.',
    }),
    inputSchema: {
      strategy: z.enum(['pipeline', 'diamond', 'grid']).optional(),
    },
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'validate_graph',
    title: 'Validate Graph',
    category: 'graph',
    description: doc({
      what: 'Runs GraphValidator across the active canvas to detect cycles, disconnected required ports, or dangling edges.',
      when: 'ALWAYS call after building/modifying a workflow and before request_render_approval or trigger_render.',
      params: 'Takes no parameters.',
      returns: 'JSON report with valid (boolean), errors[], and warnings[].',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },

  // === Render & Execution Control Tools (4) ===
  {
    name: 'request_render_approval',
    title: 'Request Render Approval',
    category: 'render',
    description: doc({
      what: 'Displays an interactive confirmation card inside FlowGraph Studio AI Director summarizing scenes and estimated cost.',
      when: 'Call after validate_graph succeeds and BEFORE calling trigger_render when credits/video generation are about to run.',
      params: 'title (string), summary (string), scenes[] ({index, title, prompt, model?, duration?}), optional estimatedCredits and mode ("continue"|"restart").',
      returns: 'JSON indicating whether the user approved or rejected the render plan.',
    }),
    inputSchema: {
      title: z.string().min(1),
      summary: z.string().min(1),
      scenes: z.array(
        z.object({
          index: z.number(),
          title: z.string(),
          prompt: z.string(),
          model: z.string().optional(),
          duration: z.string().optional(),
        }),
      ),
      estimatedCredits: z.string().optional(),
      mode: z.enum(['continue', 'restart']).optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'trigger_render',
    title: 'Trigger Render',
    category: 'render',
    description: doc({
      what: 'Starts live workflow execution on Google Flow runtime (consumes generation credits for uncached nodes).',
      when: 'Call ONLY after validate_graph passes with 0 errors AND render approval is obtained (or user explicitly commanded render).',
      params: 'Optional mode ("continue" to reuse valid cached results, default; "restart" to re-render everything).',
      returns: 'JSON confirmation of workflow execution launch or blocking validation reason.',
    }),
    inputSchema: {
      mode: z.enum(['continue', 'restart']).optional(),
    },
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  {
    name: 'get_run_status',
    title: 'Get Run Status',
    category: 'render',
    description: doc({
      what: 'Reads current Google Flow execution progress, per-node status, completed outputs, and runtime feedback.',
      when: 'Call to monitor active renders or verify completion before running QC or master export.',
      params: 'Takes no parameters.',
      returns: 'JSON snapshot with runStatus, feedback, and node-level status summaries.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'cancel_render',
    title: 'Cancel Render',
    category: 'render',
    description: doc({
      what: 'Signals FlowGraph Studio to cancel the currently running Google Flow render job.',
      when: 'Call when the user asks to abort an active render run.',
      params: 'Takes no parameters.',
      returns: 'JSON confirmation that cancellation was dispatched.',
    }),
    inputSchema: {},
    annotations: { destructiveHint: true, openWorldHint: false },
  },

  // === Master Delivery & Audio Mix Tools (4) ===
  {
    name: 'get_master_sources',
    title: 'Get Master Sources',
    category: 'master',
    description: doc({
      what: 'Lists verified stitched video sources and user audio stem attachments available for mastering without spending credits.',
      when: 'Call before prepare_master when checking which rendered final video and audio stems are ready.',
      params: 'Takes no parameters.',
      returns: 'JSON list of available stitch video nodes and attached audio files.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'prepare_master',
    title: 'Prepare Master',
    category: 'master',
    description: doc({
      what: 'Muxes and loudness-normalizes a verified stitched video with optional audio stems into a local WebM master (0 credits).',
      when: 'Call after final render quality is authorized and the user requests mastered output.',
      params: 'Optional nodeId and stems[] (up to 4 items: {attachmentId, role: voice|music|ambience|foley, gainDb, loop}).',
      returns: 'JSON containing masterId, duration, loudness telemetry, and byte size.',
    }),
    inputSchema: {
      nodeId: z.string().optional(),
      stems: z
        .array(
          z
            .object({
              attachmentId: z.string(),
              role: z.enum(['voice', 'music', 'ambience', 'foley']),
              gainDb: z.number(),
              loop: z.boolean(),
            })
            .strict(),
        )
        .max(4)
        .optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'verify_master',
    title: 'Verify Master',
    category: 'master',
    description: doc({
      what: 'Verifies exact bytes, cryptographic hash, and recorded loudness of a prepared masterId.',
      when: 'Call after prepare_master and before download_master.',
      params: 'masterId (string, required) returned by prepare_master.',
      returns: 'JSON verification receipt including byte size, hash, and loudness stats.',
    }),
    inputSchema: {
      masterId: z.string().min(1),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'download_master',
    title: 'Download Master',
    category: 'master',
    description: doc({
      what: 'Triggers browser download of a verified master WebM artifact into the user Downloads directory.',
      when: 'Call ONLY when export was explicitly requested and verify_master succeeded in the same turn.',
      params: 'masterId (string, required), optional filename.',
      returns: 'JSON download receipt with Chrome download ID or failure reason.',
    }),
    inputSchema: {
      masterId: z.string().min(1),
      filename: z.string().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },

  // === Visual QC & Selective Repair Tools (6) ===
  {
    name: 'get_quality_action_plan',
    title: 'Get Quality Action Plan',
    category: 'qc',
    description: doc({
      what: 'Produces a read-only production quality gate report ranking stale/missing QC evidence and repair candidates.',
      when: 'Call after video generation finishes or when deciding what shots need QC or repair.',
      params: 'Takes no parameters.',
      returns: 'JSON quality gate report with next recommended QC/repair steps.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'run_autonomous_qc',
    title: 'Run Autonomous QC',
    category: 'qc',
    description: doc({
      what: 'Inspects sampled video/image frames of rendered nodes using the configured Vision model (up to 4 nodes per call).',
      when: 'Call when visual quality inspection is requested on rendered clips.',
      params: 'Optional nodeIds[] filter, limit (integer 1..4), fresh (boolean to force rescan).',
      returns: 'JSON sampled-frame vision review findings and remaining QC turn budget.',
    }),
    inputSchema: {
      nodeIds: z.array(z.string()).optional(),
      limit: z.number().int().min(1).max(4).optional(),
      fresh: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'plan_selective_repair',
    title: 'Plan Selective Repair',
    category: 'qc',
    description: doc({
      what: 'Builds a read-only prompt repair proposal for one shot from fresh QC evidence without editing or rendering.',
      when: 'Call when QC identifies a specific shot prompt defect and you want to compute exact downstream invalidation.',
      params: 'nodeId (string, required), optional revisedPrompt (max 1150 chars).',
      returns: 'JSON repair plan with planId, originalPrompt, proposedPrompt, preserveNodeIds, and regenerateNodeIds.',
    }),
    inputSchema: {
      nodeId: z.string().min(1),
      revisedPrompt: z.string().max(1150).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'apply_selective_repair',
    title: 'Apply Selective Repair',
    category: 'qc',
    description: doc({
      what: 'Applies a planId from plan_selective_repair after obtaining separate user confirmation inside Studio UI (never starts render).',
      when: 'Call after plan_selective_repair when applying an approved selective prompt fix.',
      params: 'planId (string, required) created by plan_selective_repair.',
      returns: 'JSON update result with ledgerConfirmed, preserveNodeIds, and regenerateNodeIds.',
    }),
    inputSchema: {
      planId: z.string().min(1),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'get_qc_repair_plan',
    title: 'Get QC Repair Plan',
    category: 'qc',
    description: doc({
      what: 'Builds a prompt repair plan for a specific media node based on current Vision QC review evidence.',
      when: 'Call when inspecting legacy/direct QC repair guidance for a single rendered node.',
      params: 'nodeId (string, required) of the rendered image/video node.',
      returns: 'JSON repair suggestion or rejection code if evidence is stale.',
    }),
    inputSchema: {
      nodeId: z.string().min(1),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_visual_qc_report',
    title: 'Get Visual QC Report',
    category: 'qc',
    description: doc({
      what: 'Checks technical metadata (node statuses, media IDs, project ownership, Film Bible revision) without invoking vision AI.',
      when: 'Call for fast technical readiness audit of rendered nodes before deep vision QC.',
      params: 'Takes no parameters.',
      returns: 'JSON report summarizing node technical evidence and items needing visual review.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },

  // === Film Bible, Skills, Templates, Research & Story DNA Tools (15) ===
  {
    name: 'get_production_state',
    title: 'Get Production State',
    category: 'bible',
    description: doc({
      what: 'Reads active project checkpoint state, modified nodes, cached run receipts, and downstream impact.',
      when: 'Call to inspect project resume state or check what would rerun under Continue mode.',
      params: 'Takes no parameters.',
      returns: 'JSON production memory snapshot for the currently open project.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'load_director_skills',
    title: 'Load Director Skills',
    category: 'bible',
    description: doc({
      what: 'Loads one or more built-in AI Director filmmaking skills from the FlowGraph skill registry.',
      when: 'Call when domain guidance is needed on cinematography, shot-planning, character-consistency, prompt-engineering, etc.',
      params: 'skillIds (array of valid SkillId names, required).',
      returns: 'JSON map of skillId -> detailed filmmaking instruction markdown.',
    }),
    inputSchema: {
      skillIds: z.array(z.enum(SKILL_IDS)),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_film_bible',
    title: 'Get Film Bible',
    category: 'bible',
    description: doc({
      what: 'Reads the creative memory (Film Bible) of the open project including characters, DNA, locations, style, shots, and decisions.',
      when: 'Always call before update_film_bible (to obtain expectedRevision) or when checking recurring character definitions.',
      params: 'Takes no parameters.',
      returns: 'JSON Film Bible object with revision number and sections.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'update_film_bible',
    title: 'Update Film Bible',
    category: 'bible',
    description: doc({
      what: 'Updates one section of the project Film Bible using optimistic concurrency control (expectedRevision).',
      when: 'Call after get_film_bible to save confirmed character DNA, style, locations, shots, or project metadata.',
      params: 'section (project|style|characters|locations|shots|decisions), expectedRevision (integer from get_film_bible), optional id, fields (object with section-specific keys).',
      returns: 'JSON updated Film Bible revision receipt or conflict error.',
    }),
    inputSchema: {
      section: z.enum(['project', 'style', 'characters', 'locations', 'shots', 'decisions']),
      expectedRevision: z.number().int(),
      id: z.string().optional(),
      fields: z.record(z.string(), z.unknown()),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'list_custom_skills',
    title: 'List Custom Skills',
    category: 'bible',
    description: doc({
      what: 'Lists all user-saved/imported reusable skills in the custom:* AI Skills store.',
      when: 'Call when checking custom instructions or installed GitHub video skills.',
      params: 'Takes no parameters.',
      returns: 'JSON array of custom skill records.',
    }),
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_workflow_templates',
    title: 'List Workflow Templates',
    category: 'bible',
    description: doc({
      what: 'Lists built-in and custom FlowGraph workflow templates with summaries of scenes, models, and editable variable slots.',
      when: 'Call when searching for ready-made templates before inspecting or remixing one.',
      params: 'Optional category (all|character|video|workflow|custom) and query keyword.',
      returns: 'JSON count and array of matching workflow templates.',
    }),
    inputSchema: {
      category: z.enum(['all', 'character', 'video', 'workflow', 'custom']).optional(),
      query: z.string().optional(),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'inspect_workflow_template',
    title: 'Inspect Workflow Template',
    category: 'bible',
    description: doc({
      what: 'Inspects full node topology, edges, sample prompt, defaults, and editable variables of a single templateId.',
      when: 'Call after list_workflow_templates before remixing or saving a variation.',
      params: 'templateId (string, required).',
      returns: 'JSON template detail structure.',
    }),
    inputSchema: {
      templateId: z.string().min(1),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'save_workflow_template',
    title: 'Save Workflow Template',
    category: 'bible',
    description: doc({
      what: 'Creates a new custom template (category=custom) from the current canvas (sanitized of runtime URLs/IDs) or clones sourceTemplateId.',
      when: 'Call when saving a reusable workflow pattern into My Templates.',
      params: 'title (string, required), optional description, templateKind (workflow|character|video), tags[], sourceTemplateId, defaultValues, promptTemplate.',
      returns: 'JSON created template metadata including assigned templateId.',
    }),
    inputSchema: {
      title: z.string().min(1),
      description: z.string().optional(),
      templateKind: z.enum(['workflow', 'character', 'video']).optional(),
      tags: z.array(z.string()).optional(),
      sourceTemplateId: z.string().optional(),
      defaultValues: z.record(z.string(), z.unknown()).optional(),
      promptTemplate: z.string().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'update_workflow_template',
    title: 'Update Workflow Template',
    category: 'bible',
    description: doc({
      what: 'Updates metadata, prompt template, default values, or canvas topology of an existing custom template (built-in templates remain protected).',
      when: 'Call when refining an existing user custom template.',
      params: 'templateId (string, required), optional title, description, templateKind, tags[], defaultValues, promptTemplate, syncFromCanvas (boolean).',
      returns: 'JSON updated template metadata.',
    }),
    inputSchema: {
      templateId: z.string().min(1),
      title: z.string().optional(),
      description: z.string().optional(),
      templateKind: z.enum(['workflow', 'character', 'video']).optional(),
      tags: z.array(z.string()).optional(),
      defaultValues: z.record(z.string(), z.unknown()).optional(),
      promptTemplate: z.string().optional(),
      syncFromCanvas: z.boolean().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'delete_workflow_template',
    title: 'Delete Workflow Template',
    category: 'bible',
    description: doc({
      what: 'Deletes a user custom template by templateId (built-in system templates cannot be deleted).',
      when: 'Call only when explicitly requested to remove a custom template.',
      params: 'templateId (string, required).',
      returns: 'JSON deletion confirmation.',
    }),
    inputSchema: {
      templateId: z.string().min(1),
    },
    annotations: { destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'save_custom_skill',
    title: 'Save Custom Skill',
    category: 'bible',
    description: doc({
      what: 'Saves or updates a reusable filmmaking instruction into the custom:* skill store (max 1200 chars).',
      when: 'Call when persisting a user-requested style rule or reusable AI Director skill.',
      params: 'title (string, required), instruction (string <= 1200 chars, required), optional slug, extends (core SkillId), triggers[].',
      returns: 'JSON confirmation with stored skill slug.',
    }),
    inputSchema: {
      slug: z.string().optional(),
      title: z.string().min(1),
      extends: z.enum(SKILL_IDS).optional(),
      triggers: z.array(z.string()).optional(),
      instruction: z.string().min(1).max(1200),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'import_github_skill',
    title: 'Import GitHub Skill',
    category: 'bible',
    description: doc({
      what: 'Inspects a GitHub repo/blob/raw URL, validates safety and video-skill relevance, and optionally installs it as a custom skill.',
      when: 'Call when the user supplies a GitHub skill link to import into FlowGraph Studio.',
      params: 'url (string, required), optional autoInstall (boolean, default true).',
      returns: 'JSON analysis and installation status.',
    }),
    inputSchema: {
      url: z.string().min(1),
      autoInstall: z.boolean().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'analyze_youtube_video',
    title: 'Analyze YouTube Video',
    category: 'bible',
    description: doc({
      what: 'Analyzes a YouTube Video/Shorts URL (title, duration, aspect ratio, transcript, buildability verdict CANNOT_BUILD/PARTIAL_BUILD/CAN_BUILD).',
      when: 'ALWAYS call first before remaking or adapting a YouTube video link into FlowGraph workflows.',
      params: 'url (string, required) pointing to youtube.com or youtu.be.',
      returns: 'JSON structured analysis including buildability verdict and scene/transcript breakdown.',
    }),
    inputSchema: {
      url: z.string().min(1),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'save_story_dna',
    title: 'Save Story DNA',
    category: 'bible',
    description: doc({
      what: 'Saves a Universal Story DNA blueprint (universal_story_v1) with narrative components, structure beats, and causal variation rules.',
      when: 'Call when structuring an extensible story or cooking/process series before generating variations.',
      params: 'story (object with theme, genre, setting, characters[], initial_state, outcome), structure ({type, beats[] min 2}), optional id, enabled_components, disabled_components, presentation, variation.',
      returns: 'JSON confirmation with saved Story DNA ID.',
    }),
    inputSchema: {
      id: z.string().optional(),
      enabled_components: z.array(z.string()).optional(),
      disabled_components: z.array(z.string()).optional(),
      story: z
        .object({
          theme: z.string(),
          genre: z.string(),
          setting: z.string(),
          world: z.string().optional(),
          time: z.string().optional(),
          initial_state: z.string(),
          motivation: z.string().optional(),
          goal: z.string().optional(),
          trigger: z.string().optional(),
          climax: z.string().optional(),
          outcome: z.string(),
          final_state: z.string().optional(),
          characters: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              role: z.string(),
              traits: z.string(),
            }),
          ),
          actions: z.array(z.string()).optional(),
          objects: z.array(z.string()).optional(),
          interactions: z.array(z.string()).optional(),
          obstacles: z.array(z.string()).optional(),
          turning_points: z.array(z.string()).optional(),
        })
        .passthrough(),
      structure: z.object({
        type: z.enum([
          'linear',
          'three_act',
          'loop',
          'hero_journey',
          'slice_of_life',
          'twist',
          'process_asmr',
        ]),
        beats: z
          .array(
            z.object({
              id: z.string(),
              phase: z.enum([
                'initial',
                'trigger',
                'progression',
                'obstacle',
                'turning_point',
                'climax',
                'outcome',
                'final_state',
              ]),
              summary: z.string(),
              characterIds: z.array(z.string()).optional(),
              transitionHint: z.enum(['cut', 'continuous', 'morph', 'crossfade']).optional(),
            }),
          )
          .min(2),
      }),
      presentation: z.record(z.string(), z.unknown()).optional(),
      variation: z.record(z.string(), z.unknown()).optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'clone_story_variation',
    title: 'Clone Story Variation',
    category: 'bible',
    description: doc({
      what: 'Generates 1 or a batch (up to 10) of causally consistent, deduplicated Story DNA variations from a saved baseId.',
      when: 'Call after save_story_dna to produce episode variations while respecting locked_fields and causal rules.',
      params: 'baseId (string, required), optional id, story, beats, presentation, enabled/disabled components, batchAxes, count (1..10), similarityThreshold, strictCausalCheck.',
      returns: 'JSON single variation or batch of validated Story DNA variations.',
    }),
    inputSchema: {
      baseId: z.string().min(1),
      id: z.string().optional(),
      story: z.record(z.string(), z.unknown()).optional(),
      beats: z.array(z.record(z.string(), z.unknown())).optional(),
      presentation: z.record(z.string(), z.unknown()).optional(),
      enabled_components: z.array(z.string()).optional(),
      disabled_components: z.array(z.string()).optional(),
      batchAxes: z.record(z.string(), z.unknown()).optional(),
      count: z.number().int().min(1).max(10).optional(),
      similarityThreshold: z.number().optional(),
      strictCausalCheck: z.boolean().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  },
];

export const ALL_MCP_TOOL_DEFINITIONS: readonly StudioToolDefinition[] = [
  CONNECTION_STATUS_TOOL,
  UPLOAD_MEDIA_TOOL,
  ...COOP_AUDIT_TOOLS,
  ...STUDIO_TOOL_DEFINITIONS,
];
