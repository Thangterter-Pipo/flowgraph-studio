// Activity diagram specifications for FlowGraph Extension
// Optimized for projection clarity: wide step cards (260-320px), distinct decisions,
// clear YES/NO labels, high contrast borders.

export const allActivitySpecs = [
  // 1. act_gate
  {
    name: 'act_gate',
    title: 'ACTIVITY DIAGRAM — PROJECT GATE VERIFICATION FLOW',
    subtitle: 'Step-by-step gate verification: Google account, Flow tab readiness, and workspace project binding',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 980 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'Open Side Panel or Studio Canvas', subtitle: 'User triggers extension action', color: 'blue', badge: '1' },
      { id: 'B', kind: 'decision', title: 'Google account\nconnected?', w: 200, h: 100, color: 'amber' },
      { id: 'B1', kind: 'step', title: 'Display "Sign in to Google" screen', subtitle: 'Halt until browser profile is authenticated', color: 'rose', badge: 'ERR' },
      { id: 'C', kind: 'decision', title: 'Google Flow tab\nREADY?', w: 200, h: 100, color: 'amber' },
      { id: 'C1', kind: 'step', title: 'Offer "Open Flow Page" action', subtitle: 'Opens https://labs.google/fx in active window', color: 'slate', badge: 'ACTION' },
      { id: 'D', kind: 'decision', title: 'Active project\ndetected?', w: 200, h: 100, color: 'amber' },
      { id: 'D1', kind: 'step', title: 'List Flow projects or create new', subtitle: 'User selects target workspace from drawer', color: 'purple', badge: 'NAV' },
      { id: 'F', kind: 'step', title: 'Bind workflow session to projectId', subtitle: 'Scope all executions and media claiming', color: 'teal', badge: '2' },
      { id: 'G', kind: 'step', title: 'Unlock canvas & enable Run button', subtitle: 'System transitions to operational READY state', color: 'emerald', badge: '3' },
      { id: 'H', kind: 'decision', title: 'Project changed\nin Flow tab?', w: 200, h: 100, color: 'amber' },
      { id: 'I', kind: 'step', title: 'Lock canvas & invalidate state', subtitle: 'Fail closed to prevent cross-project media leakage', color: 'rose', badge: 'SEC' },
      { id: 'E', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'B1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'B1', to: 'E' },
      { from: 'B', to: 'C', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'C', to: 'C1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'C1', to: 'E' },
      { from: 'C', to: 'D', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'D', to: 'D1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'D1', to: 'D', label: 'Select' },
      { from: 'D', to: 'F', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'F', to: 'G' },
      { from: 'G', to: 'H' },
      { from: 'H', to: 'I', label: 'Yes', class: 'yes', color: '#b91c1c' },
      { from: 'I', to: 'D' },
      { from: 'H', to: 'E', label: 'No (Idle)', class: 'yes', color: '#15803d' }
    ]
  },

  // 2. act_design
  {
    name: 'act_design',
    title: 'ACTIVITY DIAGRAM — VISUAL WORKFLOW DESIGN & VALIDATION',
    subtitle: 'Authoring DAG workflows, type-checked edge creation, cycle detection and auto-save',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 980 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'Drag node from palette or load template', subtitle: 'Instantiate prompt, image, video or stitch node', color: 'blue', badge: '1' },
      { id: 'B', kind: 'step', title: 'Configure node properties in Inspector', subtitle: 'Set prompt text, aspect ratio, duration, model', color: 'teal', badge: '2' },
      { id: 'C', kind: 'step', title: 'Drag connection from output to input port', subtitle: 'Attempt edge creation between nodes', color: 'purple', badge: '3' },
      { id: 'D', kind: 'decision', title: 'Port types\ncompatible?', w: 190, h: 96, color: 'amber' },
      { id: 'D1', kind: 'step', title: 'Reject edge & display type hint', subtitle: 'e.g. Cannot connect IMAGE to PROMPT', color: 'rose', badge: 'HINT' },
      { id: 'E', kind: 'step', title: 'Create typed edge in graph model', subtitle: 'Edge stored in active React Flow canvas', color: 'emerald', badge: '4' },
      { id: 'F', kind: 'decision', title: 'More nodes\nto add?', w: 180, h: 90, color: 'slate' },
      { id: 'G', kind: 'step', title: 'Execute GraphValidator.validate()', subtitle: 'Comprehensive structural analysis', color: 'navy', badge: '5' },
      { id: 'H', kind: 'decision', title: 'Validation\nerrors found?', w: 190, h: 96, color: 'amber' },
      { id: 'H1', kind: 'step', title: 'Highlight nodes & display error badges', subtitle: 'CYCLE_DETECTED or MISSING_REQUIRED_INPUT', color: 'rose', badge: 'ERR' },
      { id: 'I', kind: 'step', title: 'Autosave workflow to IndexedDB / local', subtitle: 'Persist schema v4 state under active projectId', color: 'emerald', badge: '6' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'D' },
      { from: 'D', to: 'D1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'D1', to: 'C' },
      { from: 'D', to: 'E', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'E', to: 'F' },
      { from: 'F', to: 'A', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'F', to: 'G', label: 'No', class: 'no', color: '#475569' },
      { from: 'G', to: 'H' },
      { from: 'H', to: 'H1', label: 'Yes', class: 'no', color: '#b91c1c' },
      { from: 'H1', to: 'B', label: 'Refine' },
      { from: 'H', to: 'I', label: 'No (Valid)', class: 'yes', color: '#15803d' },
      { from: 'I', to: 'X' }
    ]
  },

  // 3. act_run
  {
    name: 'act_run',
    title: 'ACTIVITY DIAGRAM — TOPOLOGICAL WORKFLOW EXECUTION',
    subtitle: 'Staged execution lifecycle: validation, caching, async polling, error handling and run history',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 1040 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Run' },
      { id: 'V', kind: 'step', title: 'Validate graph and Project Gate', subtitle: 'Ensure DAG validity and matching workspace', color: 'blue', badge: '1' },
      { id: 'V1', kind: 'decision', title: 'Gate & Graph\nvalid?', w: 180, h: 90, color: 'amber' },
      { id: 'F1', kind: 'step', title: 'Mark run FAILED & report diagnostics', subtitle: 'Show visual error banner on invalid nodes', color: 'rose', badge: 'ERR' },
      { id: 'P', kind: 'step', title: 'Compute topological execution stages', subtitle: 'Partition independent branches for scheduling', color: 'teal', badge: '2' },
      { id: 'N', kind: 'step', title: 'Pick next ready node in active stage', subtitle: 'Resolve upstream input dependencies', color: 'purple', badge: '3' },
      { id: 'C', kind: 'decision', title: 'Cache hit\n(same inputs)?', w: 180, h: 90, color: 'amber' },
      { id: 'R', kind: 'step', title: 'Reuse cached output MediaRef', subtitle: 'Fast-forward node without spending credits', color: 'emerald', badge: 'CACHE' },
      { id: 'E', kind: 'step', title: 'Dispatch NodeExecutor execution', subtitle: 'Execute T2I, I2V, Gemini, Concat or Download', color: 'navy', badge: '4' },
      { id: 'W', kind: 'decision', title: 'Async provider\njob (Veo)?', w: 180, h: 90, color: 'slate' },
      { id: 'PL', kind: 'step', title: 'Poll tile status via PollManager', subtitle: 'Periodically check DOM status until terminal state', color: 'blue', badge: 'POLL' },
      { id: 'O', kind: 'decision', title: 'Execution\nsuccessful?', w: 180, h: 90, color: 'amber' },
      { id: 'NF', kind: 'step', title: 'Mark node FAILED & skip downstream', subtitle: 'Preserve upstream partial results', color: 'rose', badge: 'FAIL' },
      { id: 'M', kind: 'decision', title: 'More stages\nremaining?', w: 180, h: 90, color: 'slate' },
      { id: 'D', kind: 'step', title: 'Persist RunRecord & update history', subtitle: 'Save node execution logs and credit metrics', color: 'emerald', badge: '5' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'V' },
      { from: 'V', to: 'V1' },
      { from: 'V1', to: 'F1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'F1', to: 'X' },
      { from: 'V1', to: 'P', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'P', to: 'N' },
      { from: 'N', to: 'C' },
      { from: 'C', to: 'R', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'C', to: 'E', label: 'No', class: 'no', color: '#475569' },
      { from: 'E', to: 'W' },
      { from: 'W', to: 'PL', label: 'Yes', class: 'yes', color: '#0284c7' },
      { from: 'W', to: 'O', label: 'No' },
      { from: 'PL', to: 'O' },
      { from: 'O', to: 'NF', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'O', to: 'R', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'NF', to: 'M' },
      { from: 'R', to: 'M' },
      { from: 'M', to: 'N', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'M', to: 'D', label: 'No (Done)', class: 'no', color: '#475569' },
      { from: 'D', to: 'X' }
    ]
  },

  // 4. act_retry
  {
    name: 'act_retry',
    title: 'ACTIVITY DIAGRAM — PARTIAL RETRY & RECOVERY LIFECYCLE',
    subtitle: 'Safety-checked recovery from node failures without re-running successful upstream operations',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 920 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'User opens failed workflow run', subtitle: 'Inspect node error code & diagnostic report', color: 'blue', badge: '1' },
      { id: 'B', kind: 'decision', title: 'Is error\nretryable?', w: 180, h: 90, color: 'amber' },
      { id: 'B1', kind: 'step', title: 'Display fix hint & require config edit', subtitle: 'e.g. INVALID_PROMPT or QUOTA_EXCEEDED', color: 'rose', badge: 'ERR' },
      { id: 'C', kind: 'decision', title: 'Provider state\nunknown (TIMEOUT)?', w: 200, h: 96, color: 'amber' },
      { id: 'C1', kind: 'step', title: 'Block blind resubmit & warn user', subtitle: 'Prevent double-billing of Veo credits', color: 'amber', badge: 'WARN' },
      { id: 'D', kind: 'step', title: 'Initiate retry from failed node', subtitle: 'Invoke run({ resumeFrom: failedNodeId })', color: 'teal', badge: '2' },
      { id: 'E', kind: 'step', title: 'Reuse cached outputs of upstream nodes', subtitle: 'Keep valid MediaRefs from previous execution', color: 'emerald', badge: '3' },
      { id: 'F', kind: 'step', title: 'Re-execute failed node & downstream DAG', subtitle: 'Update canvas status badges in real-time', color: 'navy', badge: '4' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'B1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'B1', to: 'X' },
      { from: 'B', to: 'C', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'C', to: 'C1', label: 'Yes', class: 'no', color: '#b45309' },
      { from: 'C1', to: 'X' },
      { from: 'C', to: 'D', label: 'No', class: 'yes', color: '#15803d' },
      { from: 'D', to: 'E' },
      { from: 'E', to: 'F' },
      { from: 'F', to: 'X' }
    ]
  },

  // 5. act_download
  {
    name: 'act_download',
    title: 'ACTIVITY DIAGRAM — SECURE MEDIA DOWNLOAD FLOW',
    subtitle: 'Zero-persistence artifact download through chrome.downloads with project isolation checks',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 920 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'Select node containing IMAGE / VIDEO MediaRef', subtitle: 'User triggers download on completed node', color: 'blue', badge: '1' },
      { id: 'B', kind: 'decision', title: 'projectId equals\nactive project?', w: 190, h: 96, color: 'amber' },
      { id: 'B1', kind: 'step', title: 'Fail closed: PROJECT_ISOLATION_ERROR', subtitle: 'Reject request to prevent cross-project exfiltration', color: 'rose', badge: 'SEC' },
      { id: 'C', kind: 'step', title: 'Request fresh transient signed URL from Flow tab', subtitle: 'Direct DOM / RPC query via Service Worker', color: 'teal', badge: '2' },
      { id: 'D', kind: 'decision', title: 'Signed URL\nresolved?', w: 180, h: 90, color: 'amber' },
      { id: 'D1', kind: 'step', title: 'Report PREVIEW_FAILED / MEDIA_EXPIRED', subtitle: 'Prompt user to refresh Flow tab', color: 'rose', badge: 'ERR' },
      { id: 'E', kind: 'step', title: 'Invoke chrome.downloads.download()', subtitle: 'Save file with sanitized project-scoped filename', color: 'navy', badge: '3' },
      { id: 'F', kind: 'step', title: 'Monitor download item progress via Chrome API', subtitle: 'Listen to chrome.downloads.onChanged', color: 'slate', badge: '4' },
      { id: 'G', kind: 'decision', title: 'Download\ncomplete?', w: 180, h: 90, color: 'amber' },
      { id: 'G1', kind: 'step', title: 'Report download error to user', subtitle: 'Disk full or user cancelled save dialog', color: 'rose', badge: 'ERR' },
      { id: 'H', kind: 'step', title: 'Display saved confirmation & discard URL', subtitle: 'Keep only immutable MediaRef in memory', color: 'emerald', badge: '5' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'B1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'B1', to: 'X' },
      { from: 'B', to: 'C', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'C', to: 'D' },
      { from: 'D', to: 'D1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'D1', to: 'X' },
      { from: 'D', to: 'E', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'E', to: 'F' },
      { from: 'F', to: 'G' },
      { from: 'G', to: 'G1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'G1', to: 'X' },
      { from: 'G', to: 'H', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'H', to: 'X' }
    ]
  },

  // 6. act_concat
  {
    name: 'act_concat',
    title: 'ACTIVITY DIAGRAM — IN-BROWSER VIDEO STITCHING FLOW',
    subtitle: 'Zero-backend multi-clip assembly: WebCodecs frame decode, crossfade blending and MP4 muxing',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 920 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'Collect ordered VIDEO inputs into Concat node', subtitle: 'Validate input clip sequence [C1, C2, ...]', color: 'blue', badge: '1' },
      { id: 'B', kind: 'decision', title: 'All clips match\nactive project?', w: 190, h: 96, color: 'amber' },
      { id: 'B1', kind: 'step', title: 'Fail closed: PROJECT_MISMATCH', subtitle: 'Reject cross-project video clips', color: 'rose', badge: 'SEC' },
      { id: 'C', kind: 'step', title: 'Capture clip bytes via FLOWGRAPH_STITCH_CAPTURE', subtitle: 'Fetch raw video stream from Flow tab', color: 'teal', badge: '2' },
      { id: 'D', kind: 'step', title: 'Decode frames using browser WebCodecs API', subtitle: 'Hardware-accelerated video decoding', color: 'purple', badge: '3' },
      { id: 'E', kind: 'step', title: 'Apply cut or crossfade visual transition', subtitle: 'Blend overlapping frames in WebGL canvas', color: 'navy', badge: '4' },
      { id: 'F', kind: 'step', title: 'Encode and mux MP4 stream via mediabunny', subtitle: 'Assemble compliant H.264 / AAC video container', color: 'slate', badge: '5' },
      { id: 'G', kind: 'decision', title: 'Output duration &\nframes consistent?', w: 200, h: 96, color: 'amber' },
      { id: 'G1', kind: 'step', title: 'Reject output & report stitch failure', subtitle: 'Frame drop or encoding corruption detected', color: 'rose', badge: 'ERR' },
      { id: 'H', kind: 'step', title: 'Store MP4 in IndexedDB & emit output MediaRef', subtitle: 'Publish stitched video artifact to downstream nodes', color: 'emerald', badge: '6' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'B1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'B1', to: 'X' },
      { from: 'B', to: 'C', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'C', to: 'D' },
      { from: 'D', to: 'E' },
      { from: 'E', to: 'F' },
      { from: 'F', to: 'G' },
      { from: 'G', to: 'G1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'G1', to: 'X' },
      { from: 'G', to: 'H', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'H', to: 'X' }
    ]
  },

  // 7. act_copilot
  {
    name: 'act_copilot',
    title: 'ACTIVITY DIAGRAM — AI DIRECTOR COPILOT & APPROVAL GATE',
    subtitle: 'Autonomous graph editing loop, credit impact estimation and mandatory human confirmation',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 980 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'User describes goal in AI Director dock', subtitle: 'Natural language workflow instruction', color: 'blue', badge: '1' },
      { id: 'K', kind: 'decision', title: 'AI API key\nconfigured?', w: 180, h: 90, color: 'amber' },
      { id: 'K1', kind: 'step', title: 'Fail closed & prompt user to open Settings', subtitle: 'Missing Gemini / Gateway authorization', color: 'rose', badge: 'KEY' },
      { id: 'B', kind: 'step', title: 'Agent loop sends graph summary to AI Gateway', subtitle: 'Serialized canvas nodes, edges and user goal', color: 'teal', badge: '2' },
      { id: 'C', kind: 'step', title: 'Model returns structured tool calls', subtitle: 'add_node, connect_nodes, update_node_config', color: 'purple', badge: '3' },
      { id: 'D', kind: 'decision', title: 'Destructive change\nor render request?', w: 200, h: 96, color: 'amber' },
      { id: 'E', kind: 'step', title: 'Apply non-destructive changes to canvas', subtitle: 'Add helper nodes or adjust prompt parameters', color: 'emerald', badge: 'EDIT' },
      { id: 'F', kind: 'step', title: 'Show Approval Card to user', subtitle: 'Display node count & estimated credit cost', color: 'amber', badge: 'GATE' },
      { id: 'G', kind: 'decision', title: 'User approves\nchanges?', w: 180, h: 90, color: 'amber' },
      { id: 'G1', kind: 'step', title: 'Stop agent run & revert pending plan', subtitle: 'User declined credit expenditure', color: 'slate', badge: 'STOP' },
      { id: 'M', kind: 'decision', title: 'More turns &\nunder 15 turns?', w: 190, h: 96, color: 'slate' },
      { id: 'V', kind: 'step', title: 'Validate modified graph & report summary', subtitle: 'Verify DAG integrity after copilot edits', color: 'emerald', badge: '4' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'K' },
      { from: 'K', to: 'K1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'K1', to: 'X' },
      { from: 'K', to: 'B', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'D' },
      { from: 'D', to: 'E', label: 'No (Safe)', class: 'yes', color: '#15803d' },
      { from: 'D', to: 'F', label: 'Yes (Costly)', class: 'no', color: '#b45309' },
      { from: 'F', to: 'G' },
      { from: 'G', to: 'G1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'G1', to: 'X' },
      { from: 'G', to: 'E', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'E', to: 'M' },
      { from: 'M', to: 'B', label: 'Yes', class: 'yes', color: '#0284c7' },
      { from: 'M', to: 'V', label: 'No (Done)', class: 'no', color: '#475569' },
      { from: 'V', to: 'X' }
    ]
  },

  // 8. act_save
  {
    name: 'act_save',
    title: 'ACTIVITY DIAGRAM — WORKFLOW PERSISTENCE & MIGRATION',
    subtitle: 'Sanitized storage lifecycle: stripping transient secrets, schema v4 validation and migration',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 980 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'decision', title: 'User Action\ntriggered?', w: 180, h: 90, color: 'blue' },
      { id: 'B', kind: 'step', title: 'Strip transient signed URLs and AI secrets', subtitle: 'Ensure pure immutable state before serialization', color: 'teal', badge: '1' },
      { id: 'C', kind: 'step', title: 'Write SavedWorkflow schema v4 to storage', subtitle: 'Key scoped by projectId and workflowId', color: 'emerald', badge: '2' },
      { id: 'D', kind: 'decision', title: 'Storage quota\nexceeded?', w: 180, h: 90, color: 'amber' },
      { id: 'D1', kind: 'step', title: 'Drop local data URLs & retry write', subtitle: 'Prune cached thumbnails to fit quota', color: 'amber', badge: 'RETRY' },
      { id: 'E', kind: 'step', title: 'Read SavedWorkflow from local store', subtitle: 'Lookup record by projectId and workflowId', color: 'navy', badge: '3' },
      { id: 'F', kind: 'decision', title: 'Schema payload\nreadable?', w: 190, h: 96, color: 'amber' },
      { id: 'F1', kind: 'step', title: 'Back up corrupted key & start fresh', subtitle: 'Prevent unhandled JSON parse crashes', color: 'rose', badge: 'REC' },
      { id: 'G', kind: 'step', title: 'Execute schema migration v0-v3 -> v4', subtitle: 'Upgrade legacy node formats transparently', color: 'purple', badge: '4' },
      { id: 'H', kind: 'decision', title: 'Bound project equals\nactive project?', w: 200, h: 96, color: 'amber' },
      { id: 'H1', kind: 'step', title: 'Restore graph topology only (clear results)', subtitle: 'Prevent cross-project media contamination', color: 'amber', badge: 'WARN' },
      { id: 'I', kind: 'step', title: 'Restore nodes, edges and valid results', subtitle: 'Populate React Flow canvas completely', color: 'emerald', badge: '5' },
      { id: 'J', kind: 'step', title: 'Download sanitized JSON export file', subtitle: 'Workflow export without sensitive tokens', color: 'slate', badge: '6' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B', label: 'Save' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'D' },
      { from: 'D', to: 'D1', label: 'Yes', class: 'no', color: '#b91c1c' },
      { from: 'D1', to: 'X' },
      { from: 'D', to: 'X', label: 'No (OK)', class: 'yes', color: '#15803d' },
      { from: 'A', to: 'E', label: 'Load' },
      { from: 'E', to: 'F' },
      { from: 'F', to: 'F1', label: 'No', class: 'no', color: '#b91c1c' },
      { from: 'F1', to: 'X' },
      { from: 'F', to: 'G', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'G', to: 'H' },
      { from: 'H', to: 'H1', label: 'No', class: 'no', color: '#b45309' },
      { from: 'H1', to: 'X' },
      { from: 'H', to: 'I', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'I', to: 'X' },
      { from: 'A', to: 'J', label: 'Export' },
      { from: 'J', to: 'X' }
    ]
  },

  // 9. act_settings
  {
    name: 'act_settings',
    title: 'ACTIVITY DIAGRAM — SECURE SETTINGS MANAGEMENT',
    subtitle: 'Separation of sensitive AI keys in chrome.storage.local from general UI preferences',
    layoutOptions: { rankdir: 'TB', nodesep: 36, ranksep: 42, minWidth: 920 },
    nodes: [
      { id: 'S', kind: 'start', title: 'Start' },
      { id: 'A', kind: 'step', title: 'User opens Settings modal dialog', subtitle: 'Access configuration tabs in Studio UI', color: 'blue', badge: '1' },
      { id: 'B', kind: 'step', title: 'Edit AI & Gateway, Flow defaults, Theme & Runtime', subtitle: 'Modify endpoint URLs, poll interval, canvas theme', color: 'teal', badge: '2' },
      { id: 'C', kind: 'decision', title: 'AI API key\nmodified?', w: 180, h: 90, color: 'amber' },
      { id: 'C1', kind: 'step', title: 'Write key to chrome.storage.local', subtitle: 'Store in flowgraph.secrets.v1 (isolated storage)', color: 'emerald', badge: 'SEC' },
      { id: 'D', kind: 'step', title: 'Write general settings to localStorage', subtitle: 'Store in flowgraph.settings.v1 (exportable)', color: 'purple', badge: '3' },
      { id: 'E', kind: 'step', title: 'Verify AI key is never bundled in export', subtitle: 'Security boundary enforced on all backups', color: 'slate', badge: '4' },
      { id: 'X', kind: 'end', title: 'End' }
    ],
    edges: [
      { from: 'S', to: 'A' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'C1', label: 'Yes', class: 'yes', color: '#15803d' },
      { from: 'C', to: 'D', label: 'No' },
      { from: 'C1', to: 'D' },
      { from: 'D', to: 'E' },
      { from: 'E', to: 'X' }
    ]
  }
];
