// All remaining sequence diagram specifications for FlowGraph Extension
// Optimized for projector legibility: 16.5px+ labels, numbered pill steps,
// high-contrast participants and condition frames.

export const allSequenceSpecs = [
  // 1. seq_gate
  {
    name: 'seq_gate',
    title: 'SEQUENCE DIAGRAM — PROJECT GATE ACTIVATION & VERIFICATION',
    subtitle: 'Verification of Google account, Flow tab readiness and project binding scope',
    colWidth: 240,
    rowHeight: 52,
    participants: [
      { id: 'U', name: 'User / Creator', sub: 'Human actor', color: 'purple' },
      { id: 'UI', name: 'Studio UI', sub: 'React Canvas', color: 'blue' },
      { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
      { id: 'CS', name: 'Content Script', sub: 'Flow Tab Context', color: 'amber' },
      { id: 'GF', name: 'Google Flow Page', sub: 'labs.google/fx', color: 'rose' }
    ],
    items: [
      { from: 'U', to: 'UI', num: 1, text: 'Open FlowGraph Studio', color: '#1e3a8a' },
      { from: 'UI', to: 'SW', num: 2, text: 'FLOWGRAPH_ACCOUNT_STATUS', color: '#1e3a8a' },
      { from: 'SW', to: 'UI', num: 3, text: 'account state: CONNECTED', type: 'return', color: '#15803d' },
      { from: 'UI', to: 'SW', num: 4, text: 'FLOWGRAPH_FLOW_STATUS', color: '#1e3a8a' },
      { from: 'SW', to: 'CS', num: 5, text: 'query Flow tab URL & DOM state', color: '#0369a1' },
      { from: 'CS', to: 'GF', num: 6, text: 'read active project metadata', color: '#b45309' },
      { from: 'GF', to: 'CS', num: 7, text: 'projectId found in DOM/URL', type: 'return', color: '#15803d' },
      { from: 'CS', to: 'SW', num: 8, text: 'state: READY + active projectId', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'UI', num: 9, text: 'FlowStatus: READY, projectId', type: 'return', color: '#15803d' },
      { from: 'UI', to: 'UI', num: 10, text: 'Project Gate unlocks Canvas & Run button', color: '#0f766e' }
    ]
  },

  // 2. seq_project
  {
    name: 'seq_project',
    title: 'SEQUENCE DIAGRAM — PROJECT SELECTION & TAB NAVIGATION',
    subtitle: 'Side Panel discovery, selection and tab routing to target Google Flow workspace',
    colWidth: 240,
    rowHeight: 52,
    participants: [
      { id: 'U', name: 'User / Creator', sub: 'Human actor', color: 'purple' },
      { id: 'UI', name: 'Side Panel / UI', sub: 'Project Drawer', color: 'blue' },
      { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
      { id: 'GF', name: 'Google Flow Tab', sub: 'labs.google/fx', color: 'rose' }
    ],
    items: [
      { from: 'U', to: 'UI', num: 1, text: 'Click "Open Project List"', color: '#1e3a8a' },
      { from: 'UI', to: 'SW', num: 2, text: 'FLOWGRAPH_PROJECT_LIST', color: '#1e3a8a' },
      { from: 'SW', to: 'GF', num: 3, text: 'query project cards from DOM / RPC', color: '#0369a1' },
      { from: 'GF', to: 'SW', num: 4, text: 'return project array [id, title, updated]', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'UI', num: 5, text: 'render ProjectListData in drawer', type: 'return', color: '#15803d' },
      { from: 'U', to: 'UI', num: 6, text: 'Select target project card', color: '#1e3a8a' },
      { from: 'UI', to: 'SW', num: 7, text: 'FLOWGRAPH_PROJECT_SELECT (projectId)', color: '#1e3a8a' },
      { from: 'SW', to: 'GF', num: 8, text: 'navigate tab URL to project workspace', color: '#b45309' },
      { from: 'GF', to: 'SW', num: 9, text: 'project page rendered & ready', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'UI', num: 10, text: 'FlowStatus: READY + bound projectId', type: 'return', color: '#15803d' }
    ]
  },

  // 3. seq_i2v
  {
    name: 'seq_i2v',
    title: 'SEQUENCE DIAGRAM — IMAGE TO VIDEO (I2V) GENERATION',
    subtitle: 'Node execution with start-frame binding, motion prompt injection and polling dispatch',
    colWidth: 230,
    rowHeight: 52,
    participants: [
      { id: 'RT', name: 'Workflow Runtime', sub: 'DAG Orchestrator', color: 'blue' },
      { id: 'EX', name: 'I2V Executor', sub: 'Node Handler', color: 'teal' },
      { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
      { id: 'GF', name: 'Google Flow UI', sub: 'Veo Video Panel', color: 'rose' }
    ],
    items: [
      { from: 'RT', to: 'EX', num: 1, text: 'execute(startImage MediaRef, motionPrompt)', color: '#1e3a8a' },
      { from: 'EX', to: 'EX', num: 2, text: 'verify image.projectId === activeProject', color: '#0f766e' },
      { from: 'EX', to: 'SW', num: 3, text: 'FLOWGRAPH_GENERATE (kind: i2v, startImageId)', color: '#1e3a8a' },
      { from: 'SW', to: 'GF', num: 4, text: 'select exact start-frame image in UI', color: '#0369a1' },
      { from: 'SW', to: 'GF', num: 5, text: 'type motion prompt & click Generate Video', color: '#be123c' },
      { from: 'GF', to: 'SW', num: 6, text: 'video task queued, initial tile rendered', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'EX', num: 7, text: 'pending VIDEO MediaRef (status: ACTIVE)', type: 'return', color: '#15803d' },
      { from: 'EX', to: 'RT', num: 8, text: 'hand off to PollManager for completion', color: '#1e3a8a' }
    ]
  },

  // 4. seq_poll
  {
    name: 'seq_poll',
    title: 'SEQUENCE DIAGRAM — ASYNC VIDEO POLLING & COMPLETION',
    subtitle: 'Periodic status checks across active video tiles until terminal state or timeout budget',
    colWidth: 240,
    rowHeight: 52,
    participants: [
      { id: 'RT', name: 'PollManager', sub: 'Runtime Poller', color: 'blue' },
      { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
      { id: 'GF', name: 'Google Flow DOM', sub: 'Generation Tiles', color: 'rose' }
    ],
    items: [
      { kind: 'frame_start', type: 'loop', cond: 'Poll interval (3s) until terminal state or 300s timeout', from: 'RT', to: 'GF' },
      { from: 'RT', to: 'SW', num: 1, text: 'FLOWGRAPH_MEDIA_STATUS (mediaId)', color: '#1e3a8a' },
      { from: 'SW', to: 'GF', num: 2, text: 'inspect DOM tile progress & spinner', color: '#0369a1' },
      { from: 'GF', to: 'SW', num: 3, text: 'status: ACTIVE, progress: 45%', type: 'return', color: '#0284c7' },
      { from: 'SW', to: 'RT', num: 4, text: 'emit node:progress event (45%)', type: 'return', color: '#0284c7' },
      { kind: 'frame_end' },

      { from: 'SW', to: 'GF', num: 5, text: 'observe tile completion & duration', color: '#0369a1' },
      { from: 'GF', to: 'SW', num: 6, text: 'status: SUCCESSFUL, duration: 5.0s', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'RT', num: 7, text: 'terminal SUCCESSFUL + normalized MediaRef', type: 'return', color: '#15803d' },
      { from: 'RT', to: 'RT', num: 8, text: 'mark node SUCCESS, unblock dependent nodes', color: '#0f766e' }
    ]
  },

  // 5. seq_download
  {
    name: 'seq_download',
    title: 'SEQUENCE DIAGRAM — SAFE MEDIA DOWNLOAD PIPELINE',
    subtitle: 'Resolving transient signed URLs on-demand and saving artifacts via chrome.downloads',
    colWidth: 230,
    rowHeight: 52,
    participants: [
      { id: 'U', name: 'User / Creator', sub: 'Human actor', color: 'purple' },
      { id: 'UI', name: 'Studio UI', sub: 'Media Node', color: 'blue' },
      { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
      { id: 'GF', name: 'Google Flow Tab', sub: 'DOM URL Resolver', color: 'rose' },
      { id: 'DL', name: 'chrome.downloads', sub: 'Host Platform API', color: 'slate' }
    ],
    items: [
      { from: 'U', to: 'UI', num: 1, text: 'Click "Download" on Media node', color: '#1e3a8a' },
      { from: 'UI', to: 'SW', num: 2, text: 'FLOWGRAPH_MEDIA_DOWNLOAD (mediaId, projectId)', color: '#1e3a8a' },
      { from: 'SW', to: 'GF', num: 3, text: 'query fresh signed CDN URL for mediaId', color: '#0369a1' },
      { from: 'GF', to: 'SW', num: 4, text: 'transient signed media URL returned', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'DL', num: 5, text: 'download(url, filename, saveAs: false)', color: '#334155' },
      { from: 'DL', to: 'SW', num: 6, text: 'downloadId created, onComplete fired', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'UI', num: 7, text: 'download complete (URL immediately discarded)', type: 'return', color: '#15803d' },
      { from: 'UI', to: 'U', num: 8, text: 'Show saved file notification to user', color: '#0f766e' }
    ]
  },

  // 6. seq_gemini
  {
    name: 'seq_gemini',
    title: 'SEQUENCE DIAGRAM — AI GATEWAY & GEMINI PROMPT ENHANCEMENT',
    subtitle: 'Secure API key retrieval from chrome.storage.local, allowlisted proxy fetch and prompt rewrite',
    colWidth: 245,
    rowHeight: 52,
    participants: [
      { id: 'RT', name: 'Workflow Runtime', sub: 'DAG Orchestrator', color: 'blue' },
      { id: 'EX', name: 'Gemini Executor', sub: 'Node Handler', color: 'teal' },
      { id: 'AD', name: 'Gateway Adapter', sub: 'AI Client', color: 'purple' },
      { id: 'SS', name: 'chrome.storage', sub: 'Local Secret Store', color: 'amber' },
      { id: 'SW', name: 'Service Worker', sub: 'Proxy Router', color: 'navy' },
      { id: 'GW', name: 'Configured AI Gateway', sub: 'Gemini Endpoint', color: 'rose' }
    ],
    items: [
      { from: 'RT', to: 'EX', num: 1, text: 'execute(rawPrompt, style, creativity)', color: '#1e3a8a' },
      { from: 'EX', to: 'AD', num: 2, text: 'enhance(prompt, cinematic_style)', color: '#1e3a8a' },
      { from: 'AD', to: 'SS', num: 3, text: 'read AI key from flowgraph.secrets.v1', color: '#b45309' },
      { from: 'SS', to: 'AD', num: 4, text: 'return stored Bearer key (fail closed if missing)', type: 'return', color: '#15803d' },
      { from: 'AD', to: 'SW', num: 5, text: 'FLOWGRAPH_PROXY_FETCH (chat/completions)', color: '#1e3a8a' },
      { from: 'SW', to: 'SW', num: 6, text: 'verify URL against host allowlist', color: '#0f766e' },
      { from: 'SW', to: 'GW', num: 7, text: 'POST request with Bearer header & prompt payload', color: '#be123c' },
      { from: 'GW', to: 'SW', num: 8, text: 'choices[0].message.content (enhanced prompt)', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'AD', num: 9, text: 'proxy response payload', type: 'return', color: '#15803d' },
      { from: 'AD', to: 'EX', num: 10, text: 'validated enhanced prompt text', type: 'return', color: '#15803d' },
      { from: 'EX', to: 'RT', num: 11, text: 'outputs.enhancedPrompt (node success)', type: 'return', color: '#15803d' }
    ]
  },

  // 7. seq_concat
  {
    name: 'seq_concat',
    title: 'SEQUENCE DIAGRAM — IN-BROWSER VIDEO CONCATENATION',
    subtitle: 'Client-side frame decoding, crossfade transitions and MP4 muxing via BrowserStitchEngine',
    colWidth: 230,
    rowHeight: 52,
    participants: [
      { id: 'RT', name: 'Workflow Runtime', sub: 'DAG Orchestrator', color: 'blue' },
      { id: 'EX', name: 'Concat Executor', sub: 'Node Handler', color: 'teal' },
      { id: 'SW', name: 'Service Worker', sub: 'Media Bridge', color: 'navy' },
      { id: 'SE', name: 'BrowserStitchEngine', sub: 'WebCodecs / Muxer', color: 'emerald' },
      { id: 'IDB', name: 'IndexedDB Store', sub: 'Blob Storage', color: 'amber' }
    ],
    items: [
      { from: 'RT', to: 'EX', num: 1, text: 'execute(ordered video clips [C1, C2, ...])', color: '#1e3a8a' },
      { from: 'EX', to: 'SW', num: 2, text: 'FLOWGRAPH_STITCH_CAPTURE (clip mediaIds)', color: '#1e3a8a' },
      { from: 'SW', to: 'EX', num: 3, text: 'stream raw ArrayBuffer clip bytes', type: 'return', color: '#15803d' },
      { from: 'EX', to: 'SE', num: 4, text: 'stitch(clips, transition: "crossfade", duration: 1.0s)', color: '#0f766e' },
      { from: 'SE', to: 'SE', num: 5, text: 'WebCodecs decode frames -> WebGL blend -> MP4 mux', color: '#15803d' },
      { from: 'SE', to: 'IDB', num: 6, text: 'store resulting MP4 blob under artifactId', color: '#b45309' },
      { from: 'IDB', to: 'SE', num: 7, text: 'storage confirmed', type: 'return', color: '#15803d' },
      { from: 'SE', to: 'EX', num: 8, text: 'StitchArtifact [blobRef, duration, resolution]', type: 'return', color: '#15803d' },
      { from: 'EX', to: 'RT', num: 9, text: 'outputs.video (stitched MP4 complete)', type: 'return', color: '#15803d' }
    ]
  },

  // 8. seq_copilot
  {
    name: 'seq_copilot',
    title: 'SEQUENCE DIAGRAM — AI DIRECTOR COPILOT & HUMAN APPROVAL',
    subtitle: 'Goal parsing, multi-turn tool calling, credit estimate calculation and user confirmation gate',
    colWidth: 230,
    rowHeight: 52,
    participants: [
      { id: 'U', name: 'User / Creator', sub: 'Human actor', color: 'purple' },
      { id: 'DK', name: 'AI Director Dock', sub: 'Copilot Panel', color: 'blue' },
      { id: 'AG', name: 'FlowGraphAgent', sub: 'Agent Core', color: 'teal' },
      { id: 'GW', name: 'Configured AI Gateway', sub: 'Tool Calling LLM', color: 'rose' },
      { id: 'CV', name: 'React Flow Canvas', sub: 'Graph Model', color: 'emerald' }
    ],
    items: [
      { from: 'U', to: 'DK', num: 1, text: 'Enter natural language prompt: "Build sci-fi teaser"', color: '#1e3a8a' },
      { from: 'DK', to: 'AG', num: 2, text: 'run(goal, serializedGraphSummary)', color: '#1e3a8a' },

      { kind: 'frame_start', type: 'loop', cond: 'Multi-turn agent loop (up to 15 turns)', from: 'AG', to: 'CV' },
      { from: 'AG', to: 'GW', num: 3, text: 'POST messages + tool schemas [add_node, connect]', color: '#be123c' },
      { from: 'GW', to: 'AG', num: 4, text: 'model returns tool_calls', type: 'return', color: '#15803d' },
      { from: 'AG', to: 'CV', num: 5, text: 'execute non-destructive canvas edits (add_node, connect)', color: '#0f766e' },
      { kind: 'frame_end' },

      { from: 'AG', to: 'DK', num: 6, text: 'request_render_approval (estimatedCredits: 40)', color: '#b45309' },
      { from: 'DK', to: 'U', num: 7, text: 'Display approval modal: 3 nodes, 40 estimated credits', color: '#b45309' },
      { from: 'U', to: 'DK', num: 8, text: 'Click "Approve Plan & Changes"', color: '#15803d' },
      { from: 'DK', to: 'AG', num: 9, text: 'approval granted: true', type: 'return', color: '#15803d' },
      { from: 'AG', to: 'DK', num: 10, text: 'finish agent run & display summary report', type: 'return', color: '#15803d' }
    ]
  },

  // 9. seq_cancel
  {
    name: 'seq_cancel',
    title: 'SEQUENCE DIAGRAM — WORKFLOW EXECUTION CANCELLATION',
    subtitle: 'Graceful abort signal propagation, in-flight RPC termination and canvas state cleanup',
    colWidth: 230,
    rowHeight: 52,
    participants: [
      { id: 'U', name: 'User / Creator', sub: 'Human actor', color: 'purple' },
      { id: 'UI', name: 'Studio UI', sub: 'Stop Button', color: 'blue' },
      { id: 'RT', name: 'Workflow Runtime', sub: 'Abort Controller', color: 'teal' },
      { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
      { id: 'GF', name: 'Google Flow Tab', sub: 'Active Jobs', color: 'rose' }
    ],
    items: [
      { from: 'U', to: 'UI', num: 1, text: 'Click "Cancel Run" button', color: '#be123c' },
      { from: 'UI', to: 'RT', num: 2, text: 'cancel() invoked on active execution', color: '#be123c' },
      { from: 'RT', to: 'RT', num: 3, text: 'fire AbortController, halt topological scheduler', color: '#0f766e' },
      { from: 'RT', to: 'SW', num: 4, text: 'FLOWGRAPH_CANCEL (active mediaIds)', color: '#1e3a8a' },
      { from: 'SW', to: 'GF', num: 5, text: 'attempt best-effort cancel RPC / DOM stop', color: '#0369a1' },
      { from: 'GF', to: 'SW', num: 6, text: 'acknowledge job cancelled or already finalized', type: 'return', color: '#15803d' },
      { from: 'SW', to: 'RT', num: 7, text: 'cancellation confirmed', type: 'return', color: '#15803d' },
      { from: 'RT', to: 'UI', num: 8, text: 'mark in-flight nodes as CANCELLED, pending as SKIPPED', color: '#be123c' },
      { from: 'UI', to: 'U', num: 9, text: 'Update UI: Run Cancelled by User', color: '#0b1220' }
    ]
  },

  // 10. seq_retry
  {
    name: 'seq_retry',
    title: 'SEQUENCE DIAGRAM — RUN RETRY & CACHED RECOVERY',
    subtitle: 'Re-running from failed node while preserving upstream cached outputs for same project',
    colWidth: 230,
    rowHeight: 52,
    participants: [
      { id: 'U', name: 'User / Creator', sub: 'Human actor', color: 'purple' },
      { id: 'UI', name: 'Studio UI', sub: 'Error Banner', color: 'blue' },
      { id: 'RT', name: 'Workflow Runtime', sub: 'DAG Orchestrator', color: 'teal' },
      { id: 'RC', name: 'RuntimeCache', sub: 'Project Scope Store', color: 'amber' }
    ],
    items: [
      { from: 'U', to: 'UI', num: 1, text: 'Click "Retry from Failed Node"', color: '#1e3a8a' },
      { from: 'UI', to: 'RT', num: 2, text: 'run(resumeFrom: failedNodeId)', color: '#1e3a8a' },
      { from: 'RT', to: 'RC', num: 3, text: 'query cached outputs for upstream nodes', color: '#b45309' },
      { from: 'RC', to: 'RT', num: 4, text: 'return valid cached MediaRefs (same projectId)', type: 'return', color: '#15803d' },
      { from: 'RT', to: 'RT', num: 5, text: 'reuse upstream outputs; re-execute failed node only', color: '#0f766e' },
      { from: 'RT', to: 'UI', num: 6, text: 'stream node:start and node:success events', type: 'return', color: '#15803d' },
      { from: 'UI', to: 'U', num: 7, text: 'Canvas reflects resumed execution & updated outputs', color: '#0b1220' }
    ]
  }
];
