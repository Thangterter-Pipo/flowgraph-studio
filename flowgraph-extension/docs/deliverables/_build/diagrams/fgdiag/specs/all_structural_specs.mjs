// Specifications for all 10 structural & architectural diagrams of FlowGraph Extension
// High-legibility, projection-safe layout with rounded pastel cards, distinct accent borders,
// minimum 16.5px fonts, clear functional labeled connectors and semantic grouping.

export const allStructuralSpecs = [
  // 1. bfd (Business Function Decomposition)
  {
    name: 'bfd',
    title: 'BUSINESS FUNCTION DECOMPOSITION (BFD) — FLOWGRAPH EXTENSION',
    subtitle: 'Hierarchical functional breakdown into 7 core architectural capabilities',
    layoutOptions: {
      rankdir: 'TB',
      nodesep: 32,
      ranksep: 56,
      padX: 40,
      padBottom: 36,
      minWidth: 1600
    },
    nodes: [
      {
        id: 'ROOT',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: 'FlowGraph Extension',
        subtitle: 'Chrome Manifest V3 Core Platform',
        width: 360,
        items: [
          { text: 'Visual workflow builder for Google Flow', icon: 'sparkles' },
          { text: 'Unified orchestration & media generation', icon: 'zap' }
        ]
      },
      {
        id: 'F1',
        kind: 'card',
        color: 'amber',
        icon: 'shield-check',
        title: '1. Workspace & Project Gate',
        subtitle: 'Scope & auth boundary',
        width: 280,
        items: [
          { text: 'Detect Google account status', icon: 'user' },
          { text: 'Query & bind Flow project', icon: 'folder' },
          { text: 'Lock canvas when unready', icon: 'lock' }
        ]
      },
      {
        id: 'F2',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: '2. Visual Workflow Editor',
        subtitle: 'React Flow Canvas',
        width: 280,
        items: [
          { text: 'Node palette & drag-and-drop', icon: 'plus-circle' },
          { text: 'Typed ports (PROMPT, MEDIA)', icon: 'git-merge' },
          { text: 'Live inspector & graph templates', icon: 'sliders' }
        ]
      },
      {
        id: 'F3',
        kind: 'card',
        color: 'teal',
        icon: 'zap',
        title: '3. Workflow Runtime',
        subtitle: 'DAG Execution Engine',
        width: 280,
        items: [
          { text: 'Graph topological validator', icon: 'check-circle-2' },
          { text: 'Step planner & node executors', icon: 'play' },
          { text: 'Runtime cache & smart retry', icon: 'refresh-cw' }
        ]
      },
      {
        id: 'F4',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: '4. Google Flow Integration',
        subtitle: 'Bridge & Automation',
        width: 280,
        items: [
          { text: 'Content script DOM driver', icon: 'terminal' },
          { text: 'Batch RPC & async tile polling', icon: 'refresh-cw' },
          { text: 'Exact media binding & claiming', icon: 'film' }
        ]
      },
      {
        id: 'F5',
        kind: 'card',
        color: 'purple',
        icon: 'sparkles',
        title: '5. AI Assistance',
        subtitle: 'Gateway & Director',
        width: 280,
        items: [
          { text: 'Gemini 2.5 Flash prompt rewrite', icon: 'sparkles' },
          { text: 'AI Director copilot dock', icon: 'bot' },
          { text: 'Human approval before execution', icon: 'shield-alert' }
        ]
      },
      {
        id: 'F6',
        kind: 'card',
        color: 'emerald',
        icon: 'film',
        title: '6. Media & Output',
        subtitle: 'Artifact Delivery',
        width: 280,
        items: [
          { text: 'In-app preview & inspector', icon: 'image' },
          { text: 'chrome.downloads safe delivery', icon: 'download' },
          { text: 'BrowserStitchEngine video concat', icon: 'scissors' }
        ]
      },
      {
        id: 'F7',
        kind: 'card',
        color: 'slate',
        icon: 'database',
        title: '7. Persistence & History',
        subtitle: 'Storage & Diagnostics',
        width: 280,
        items: [
          { text: 'Save & export workflow JSON', icon: 'save' },
          { text: 'Run history & per-node logs', icon: 'file-text' },
          { text: 'chrome.storage.local secure keys', icon: 'lock' }
        ]
      }
    ],
    edges: [
      { from: 'ROOT', to: 'F1', label: 'governs session scope', kind: 'auth' },
      { from: 'ROOT', to: 'F2', label: 'hosts design studio', kind: 'call' },
      { from: 'ROOT', to: 'F3', label: 'drives execution', kind: 'call' },
      { from: 'ROOT', to: 'F4', label: 'integrates provider', kind: 'data' },
      { from: 'ROOT', to: 'F5', label: 'assists creator', kind: 'media' },
      { from: 'ROOT', to: 'F6', label: 'delivers results', kind: 'return' },
      { from: 'ROOT', to: 'F7', label: 'persists state', kind: 'neutral' }
    ]
  },

  // 2. usecase (Use Case Diagram)
  {
    name: 'usecase',
    title: 'SYSTEM USE CASE OVERVIEW — FLOWGRAPH EXTENSION',
    subtitle: '15 primary use cases mapped to Human Creators and external platform actors',
    layoutOptions: {
      rankdir: 'LR',
      nodesep: 44,
      ranksep: 220,
      padX: 42,
      padBottom: 36,
      minWidth: 1650
    },
    nodes: [
      {
        id: 'ACT_CREATOR',
        kind: 'card',
        color: 'purple',
        icon: 'user',
        title: 'AI Content Creator',
        subtitle: 'Primary human actor',
        width: 280,
        items: [
          { text: 'Workflow visual authoring', icon: 'workflow' },
          { text: 'Multi-scene video direction', icon: 'clapperboard' },
          { text: 'Model parameter configuration', icon: 'sliders' },
          { text: 'Final creative approval', icon: 'check-circle-2' }
        ]
      },
      {
        id: 'UC_GROUP1',
        kind: 'card',
        color: 'amber',
        icon: 'shield-check',
        title: 'Workspace & Security (UC 1-2)',
        subtitle: 'Environment readiness',
        width: 320,
        items: [
          { text: 'UC-01: Check Google account & Flow status', icon: 'user-check' },
          { text: 'UC-02: Select / switch Flow target project', icon: 'folder' }
        ]
      },
      {
        id: 'UC_GROUP2',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: 'Graph Design & Validation (UC 3-5)',
        subtitle: 'Canvas authoring',
        width: 320,
        items: [
          { text: 'UC-03: Build visual DAG on React canvas', icon: 'workflow' },
          { text: 'UC-04: Load built-in pipeline templates', icon: 'copy' },
          { text: 'UC-05: Validate graph ports & cycles', icon: 'check-circle-2' }
        ]
      },
      {
        id: 'UC_GROUP3',
        kind: 'card',
        color: 'teal',
        icon: 'zap',
        title: 'Execution & Monitoring (UC 6-8)',
        subtitle: 'Workflow lifecycle',
        width: 320,
        items: [
          { text: 'UC-06: Execute workflow topologically', icon: 'play' },
          { text: 'UC-07: Stream live node progress & logs', icon: 'activity' },
          { text: 'UC-08: Retry failed node or cancel run', icon: 'refresh-cw' }
        ]
      },
      {
        id: 'UC_GROUP4',
        kind: 'card',
        color: 'emerald',
        icon: 'film',
        title: 'Media & Concat (UC 9-10)',
        subtitle: 'Output processing',
        width: 320,
        items: [
          { text: 'UC-09: Preview & download safe media', icon: 'download' },
          { text: 'UC-10: In-browser WebCodecs video stitch', icon: 'scissors' }
        ]
      },
      {
        id: 'UC_GROUP5',
        kind: 'card',
        color: 'purple',
        icon: 'sparkles',
        title: 'AI Copilot & Settings (UC 11-15)',
        subtitle: 'Intelligence & storage',
        width: 320,
        items: [
          { text: 'UC-11: Enhance prompts via Gemini 2.5', icon: 'sparkles' },
          { text: 'UC-12: AI Director graph editing copilot', icon: 'bot' },
          { text: 'UC-13: Save / load / export workflow JSON', icon: 'save' },
          { text: 'UC-14: Manage project media library drawer', icon: 'layers' },
          { text: 'UC-15: Store AI keys in chrome.storage', icon: 'lock' }
        ]
      },
      {
        id: 'ACT_FLOW',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: 'Google Flow Platform',
        subtitle: 'External creative backend',
        width: 290,
        items: [
          { text: 'Project workspace & DOM tiles', icon: 'folder' },
          { text: 'Veo video & Imagen media models', icon: 'video' },
          { text: 'reCAPTCHA & user session token', icon: 'shield-alert' }
        ]
      },
      {
        id: 'ACT_AI',
        kind: 'card',
        color: 'teal',
        icon: 'sparkles',
        title: 'Configured AI Gateway',
        subtitle: 'OpenAI-compatible facade',
        width: 290,
        items: [
          { text: 'Gemini prompt enhancement endpoint', icon: 'sparkles' },
          { text: 'Multi-turn agent tool-calling engine', icon: 'bot' }
        ]
      }
    ],
    edges: [
      { from: 'ACT_CREATOR', to: 'UC_GROUP1', label: 'authorizes & binds', kind: 'auth' },
      { from: 'ACT_CREATOR', to: 'UC_GROUP2', label: 'designs & validates', kind: 'call' },
      { from: 'ACT_CREATOR', to: 'UC_GROUP3', label: 'triggers & monitors', kind: 'call' },
      { from: 'ACT_CREATOR', to: 'UC_GROUP4', label: 'previews & stitches', kind: 'media' },
      { from: 'ACT_CREATOR', to: 'UC_GROUP5', label: 'configures & prompts', kind: 'call' },
      { from: 'UC_GROUP1', to: 'ACT_FLOW', label: 'verifies active project', kind: 'data' },
      { from: 'UC_GROUP3', to: 'ACT_FLOW', label: 'dispatches generation RPC', kind: 'data' },
      { from: 'UC_GROUP4', to: 'ACT_FLOW', label: 'fetches transient media URL', kind: 'media' },
      { from: 'UC_GROUP5', to: 'ACT_AI', label: 'proxies prompt & tool calls', kind: 'call' }
    ]
  },

  // 3. process (High-Level User Workflow Process)
  {
    name: 'process',
    title: 'HIGH-LEVEL END-TO-END WORKFLOW PROCESS',
    subtitle: 'From Project Gate validation to multi-scene generation, stitching and recovery',
    layoutOptions: {
      rankdir: 'LR',
      nodesep: 44,
      ranksep: 180,
      padX: 40,
      padBottom: 36,
      minWidth: 1680
    },
    nodes: [
      {
        id: 'P1',
        kind: 'card',
        color: 'amber',
        icon: 'folder',
        title: '1. Connect Project',
        subtitle: 'Stage 1: Gate',
        width: 220,
        items: [
          { text: 'Open Flow tab', icon: 'globe' },
          { text: 'Bind projectId', icon: 'shield-check' }
        ]
      },
      {
        id: 'P2',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: '2. Design Canvas',
        subtitle: 'Stage 2: Graph',
        width: 220,
        items: [
          { text: 'Add DAG nodes', icon: 'plus-circle' },
          { text: 'Connect typed ports', icon: 'git-merge' }
        ]
      },
      {
        id: 'P3',
        kind: 'card',
        color: 'teal',
        icon: 'sparkles',
        title: '3. AI Polish',
        subtitle: 'Stage 3: Director',
        width: 220,
        items: [
          { text: 'Enhance prompts', icon: 'sparkles' },
          { text: 'Director review', icon: 'bot' }
        ]
      },
      {
        id: 'P4',
        kind: 'card',
        color: 'navy',
        icon: 'check-circle-2',
        title: '4. Validate DAG',
        subtitle: 'Stage 4: Audit',
        width: 220,
        items: [
          { text: 'Detect graph cycles', icon: 'alert-triangle' },
          { text: 'Verify type rules', icon: 'check-circle-2' }
        ]
      },
      {
        id: 'P5',
        kind: 'card',
        color: 'rose',
        icon: 'play',
        title: '5. Dispatch Run',
        subtitle: 'Stage 5: Runtime',
        width: 220,
        items: [
          { text: 'Plan topological steps', icon: 'zap' },
          { text: 'Trigger generation', icon: 'video' }
        ]
      },
      {
        id: 'P6',
        kind: 'card',
        color: 'navy',
        icon: 'refresh-cw',
        title: '6. Poll Progress',
        subtitle: 'Stage 6: Monitor',
        width: 220,
        items: [
          { text: '3s poll interval', icon: 'activity' },
          { text: 'Catch errors / abort', icon: 'shield-alert' }
        ]
      },
      {
        id: 'P7',
        kind: 'card',
        color: 'emerald',
        icon: 'scissors',
        title: '7. Stitched Media',
        subtitle: 'Stage 7: Output',
        width: 230,
        items: [
          { text: 'WebCodecs concat', icon: 'scissors' },
          { text: 'Safe file download', icon: 'download' }
        ]
      }
    ],
    edges: [
      { from: 'P1', to: 'P2', label: 'Unlocks canvas', kind: 'auth' },
      { from: 'P2', to: 'P3', label: 'Draft graph ready', kind: 'call' },
      { from: 'P3', to: 'P4', label: 'Prompts finalized', kind: 'data' },
      { from: 'P4', to: 'P5', label: 'Zero graph errors', kind: 'return' },
      { from: 'P5', to: 'P6', label: 'Generation active', kind: 'data' },
      { from: 'P6', to: 'P7', label: 'All nodes finished', kind: 'media' },
      { from: 'P6', to: 'P2', label: 'Retry from failed node (cached outputs preserved)', kind: 'error', dashed: true }
    ]
  },

  // 4. devprocess (Engineering Methodology & Delivery Lifecycle)
  {
    name: 'devprocess',
    title: 'ENGINEERING & QUALITY ASSURANCE PROCESS',
    subtitle: 'Iterative delivery cycle balancing rapid iteration with strict safety protocols',
    layoutOptions: {
      rankdir: 'LR',
      nodesep: 44,
      ranksep: 180,
      padX: 40,
      padBottom: 36,
      minWidth: 1680
    },
    nodes: [
      {
        id: 'D1',
        kind: 'card',
        color: 'purple',
        icon: 'terminal',
        title: '1. Research & Analysis',
        subtitle: 'Reverse engineering',
        width: 210,
        items: [
          { text: 'Inspect Flow DOM RPC', icon: 'globe' },
          { text: 'Map capability routes', icon: 'git-merge' }
        ]
      },
      {
        id: 'D2',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: '2. Contract Design',
        subtitle: 'Architecture & schemas',
        width: 210,
        items: [
          { text: 'Schema v4 spec', icon: 'file-text' },
          { text: 'Bridge message types', icon: 'lock' }
        ]
      },
      {
        id: 'D3',
        kind: 'card',
        color: 'teal',
        icon: 'code-2',
        title: '3. Implementation',
        subtitle: 'Papi worker team',
        width: 210,
        items: [
          { text: 'React Studio UI', icon: 'layers' },
          { text: 'MV3 Service Worker', icon: 'server' }
        ]
      },
      {
        id: 'D4',
        kind: 'card',
        color: 'amber',
        icon: 'check-circle-2',
        title: '4. Offline Verification',
        subtitle: 'Unit & contract tests',
        width: 210,
        items: [
          { text: 'Vitest unit suite', icon: 'check-circle-2' },
          { text: 'Typecheck & linter', icon: 'terminal' }
        ]
      },
      {
        id: 'D5',
        kind: 'card',
        color: 'rose',
        icon: 'shield-alert',
        title: '5. Live Session Check',
        subtitle: 'Real browser testing',
        width: 220,
        items: [
          { text: 'Google Flow tab bind', icon: 'globe' },
          { text: 'Budget-controlled test', icon: 'dollar-sign' }
        ]
      },
      {
        id: 'D6',
        kind: 'card',
        color: 'navy',
        icon: 'file-text',
        title: '6. Review & Evidence',
        subtitle: 'Gigi independent check',
        width: 220,
        items: [
          { text: 'Task evidence file', icon: 'file-text' },
          { text: 'Fail closed validation', icon: 'shield-check' }
        ]
      },
      {
        id: 'D7',
        kind: 'card',
        color: 'emerald',
        icon: 'check',
        title: '7. Milestone Done',
        subtitle: 'Pipo acceptance',
        width: 200,
        items: [
          { text: 'Hermes Kanban done', icon: 'check' },
          { text: 'Handoff record', icon: 'save' }
        ]
      }
    ],
    edges: [
      { from: 'D1', to: 'D2', label: 'Technical findings', kind: 'data' },
      { from: 'D2', to: 'D3', label: 'Approved specs', kind: 'call' },
      { from: 'D3', to: 'D4', label: 'Code changes', kind: 'call' },
      { from: 'D4', to: 'D5', label: 'All tests pass', kind: 'return' },
      { from: 'D5', to: 'D6', label: 'Execution traces', kind: 'data' },
      { from: 'D6', to: 'D7', label: 'Pipo acceptance', kind: 'auth' },
      { from: 'D6', to: 'D3', label: 'Review corrections', kind: 'error', dashed: true }
    ]
  },

  // 5. integ_arch (Integration Architecture Diagram)
  {
    name: 'integ_arch',
    title: 'INTEGRATION ARCHITECTURE — FLOWGRAPH EXTENSION & HOST PLATFORMS',
    subtitle: 'Cross-boundary communication across Extension MV3, Google Flow and Host APIs',
    layoutOptions: {
      rankdir: 'TB',
      nodesep: 44,
      ranksep: 76,
      padX: 42,
      padBottom: 36,
      minWidth: 1550
    },
    nodes: [
      {
        id: 'EXT_STUDIO',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: 'Studio & Side Panel UI',
        subtitle: 'React 18 / Vite Client',
        width: 340,
        items: [
          { text: 'React Flow interactive node canvas', icon: 'workflow' },
          { text: 'WorkflowRuntime DAG scheduler', icon: 'zap' },
          { text: 'Client storage: localStorage, IndexedDB', icon: 'database' }
        ]
      },
      {
        id: 'EXT_SW',
        kind: 'card',
        color: 'navy',
        icon: 'server',
        title: 'Background Service Worker',
        subtitle: 'Manifest V3 Event Router',
        width: 360,
        items: [
          { text: 'FLOWGRAPH_* typed bridge dispatch', icon: 'terminal' },
          { text: 'FlowCapabilityRouter (RPC vs UI)', icon: 'git-merge' },
          { text: 'Allowlisted proxy fetch for AI Gateway', icon: 'lock' },
          { text: 'Media claiming & tile status tracker', icon: 'film' }
        ]
      },
      {
        id: 'FLOW_TAB',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: 'Google Flow Browser Tab',
        subtitle: 'labs.google/fx Context',
        width: 340,
        items: [
          { text: 'Content Script (flow-content-script.js)', icon: 'terminal' },
          { text: 'In-page reCAPTCHA & session cookies', icon: 'shield-alert' },
          { text: 'Google Flow workspace DOM & video tiles', icon: 'video' }
        ]
      },
      {
        id: 'EXT_API',
        kind: 'card',
        color: 'amber',
        icon: 'server',
        title: 'Google Flow Backend APIs',
        subtitle: 'aisandbox-pa.googleapis.com',
        width: 320,
        items: [
          { text: 'batchexecute RPC endpoints', icon: 'server' },
          { text: 'Media upload & generation services', icon: 'video' },
          { text: 'Transient signed CDN media URLs', icon: 'link' }
        ]
      },
      {
        id: 'EXT_GW',
        kind: 'card',
        color: 'teal',
        icon: 'sparkles',
        title: 'Configured AI Gateway',
        subtitle: 'OpenAI-Compatible Endpoint',
        width: 320,
        items: [
          { text: 'Gemini 2.5 Flash prompt rewrite', icon: 'sparkles' },
          { text: 'AI Director multi-turn tool calling', icon: 'bot' },
          { text: 'Bearer authentication via storage key', icon: 'lock' }
        ]
      },
      {
        id: 'CHROME_HOST',
        kind: 'card',
        color: 'slate',
        icon: 'download',
        title: 'Chrome Host APIs',
        subtitle: 'Browser Platform Subsystems',
        width: 320,
        items: [
          { text: 'chrome.downloads (safe media save)', icon: 'download' },
          { text: 'chrome.storage.local (secure secrets)', icon: 'lock' },
          { text: 'chrome.tabs & sidePanel APIs', icon: 'globe' }
        ]
      }
    ],
    edges: [
      { from: 'EXT_STUDIO', to: 'EXT_SW', label: 'BridgeRequest IPC & FLOWGRAPH_EVENT stream', kind: 'call' },
      { from: 'EXT_SW', to: 'FLOW_TAB', label: 'chrome.tabs.sendMessage (DOM driver & project query)', kind: 'call' },
      { from: 'FLOW_TAB', to: 'EXT_API', label: 'batchexecute RPC with in-page reCAPTCHA token', kind: 'data' },
      { from: 'EXT_SW', to: 'EXT_API', label: 'Direct HTTPS media download (in-memory token)', kind: 'data' },
      { from: 'EXT_SW', to: 'EXT_GW', label: 'FLOWGRAPH_PROXY_FETCH (allowlisted POST)', kind: 'call' },
      { from: 'EXT_SW', to: 'CHROME_HOST', label: 'Platform storage, downloads & tabs', kind: 'neutral' }
    ]
  },

  // 6. dataflow (Core Data Flow Diagram)
  {
    name: 'dataflow',
    title: 'CORE DATA FLOW — MULTI-MODAL PIPELINE & MEDIA REF LIFECYCLE',
    subtitle: 'From text prompt to image generation, video extension, browser concat and download',
    layoutOptions: {
      rankdir: 'LR',
      nodesep: 44,
      ranksep: 200,
      padX: 40,
      padBottom: 36,
      minWidth: 1720
    },
    nodes: [
      {
        id: 'DF_PROMPT',
        kind: 'card',
        color: 'blue',
        icon: 'file-text',
        title: 'Prompt Node',
        subtitle: 'PROMPT text',
        width: 220,
        items: [
          { text: 'Raw user prompt', icon: 'sparkles' },
          { text: 'Negative constraints', icon: 'sliders' }
        ]
      },
      {
        id: 'DF_GEMINI',
        kind: 'card',
        color: 'teal',
        icon: 'sparkles',
        title: 'Gemini Enhance',
        subtitle: 'PROMPT text',
        width: 230,
        items: [
          { text: 'Cinematic rewrite', icon: 'sparkles' },
          { text: 'Style & lighting rules', icon: 'sliders' }
        ]
      },
      {
        id: 'DF_T2I',
        kind: 'card',
        color: 'purple',
        icon: 'image',
        title: 'Text-to-Image',
        subtitle: 'IMAGE MediaRef',
        width: 240,
        items: [
          { text: 'Imagen 3 generation', icon: 'image' },
          { text: 'projectId bound ref', icon: 'shield-check' }
        ]
      },
      {
        id: 'DF_I2V',
        kind: 'card',
        color: 'rose',
        icon: 'video',
        title: 'Image-to-Video',
        subtitle: 'VIDEO MediaRef',
        width: 240,
        items: [
          { text: 'Veo motion synthesis', icon: 'video' },
          { text: '5-second video clip', icon: 'clapperboard' }
        ]
      },
      {
        id: 'DF_EXTEND',
        kind: 'card',
        color: 'navy',
        icon: 'scissors',
        title: 'Extend Video',
        subtitle: 'VIDEO MediaRef',
        width: 240,
        items: [
          { text: 'Appends 5s continuation', icon: 'film' },
          { text: '10s concatenated clip', icon: 'video' }
        ]
      },
      {
        id: 'DF_OUT',
        kind: 'card',
        color: 'emerald',
        icon: 'download',
        title: 'Download / Export',
        subtitle: 'Final Artifacts',
        width: 240,
        items: [
          { text: 'chrome.downloads safe save', icon: 'download' },
          { text: 'Local MP4 file on disk', icon: 'save' }
        ]
      }
    ],
    edges: [
      { from: 'DF_PROMPT', to: 'DF_GEMINI', label: 'raw text', kind: 'data' },
      { from: 'DF_GEMINI', to: 'DF_T2I', label: 'enhanced prompt', kind: 'data' },
      { from: 'DF_T2I', to: 'DF_I2V', label: 'start frame (IMAGE MediaRef)', kind: 'media' },
      { from: 'DF_I2V', to: 'DF_EXTEND', label: 'base video (VIDEO MediaRef)', kind: 'media' },
      { from: 'DF_EXTEND', to: 'DF_OUT', label: 'extended video (VIDEO MediaRef)', kind: 'media' }
    ]
  },

  // 7. architecture (4-Tier Architecture Diagram)
  {
    name: 'architecture',
    title: 'SYSTEM ARCHITECTURE — 4-TIER MODULAR DECOMPOSITION',
    subtitle: 'Clear separation of Presentation, Application Core, Integration Bridge and External Services',
    layoutOptions: {
      rankdir: 'LR',
      nodesep: 48,
      ranksep: 220,
      padX: 42,
      padBottom: 36,
      minWidth: 1720
    },
    nodes: [
      {
        id: 'TIER1',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: '1. Presentation Tier',
        subtitle: 'React 18 / Vite / Tailwind UI',
        width: 320,
        items: [
          { text: 'studio.html full-window canvas', icon: 'workflow' },
          { text: 'sidepanel.html companion dock', icon: 'layers' },
          { text: 'Custom React Flow node types', icon: 'box' },
          { text: 'AI Director dock & approval modal', icon: 'bot' }
        ]
      },
      {
        id: 'TIER2',
        kind: 'card',
        color: 'teal',
        icon: 'zap',
        title: '2. Application Core Tier',
        subtitle: 'Runtime & Orchestration',
        width: 330,
        items: [
          { text: 'WorkflowRuntime (DAG scheduler)', icon: 'zap' },
          { text: 'GraphValidator (cycle & port check)', icon: 'check-circle-2' },
          { text: 'NodeExecutors (T2I, I2V, Gemini, Stitch)', icon: 'cpu' },
          { text: 'RuntimeCache & Project Gate verifier', icon: 'shield-check' }
        ]
      },
      {
        id: 'TIER3',
        kind: 'card',
        color: 'navy',
        icon: 'server',
        title: '3. Integration Bridge Tier',
        subtitle: 'Chrome MV3 Background Worker',
        width: 330,
        items: [
          { text: 'Service Worker (service-worker.ts)', icon: 'server' },
          { text: 'FLOWGRAPH_* typed IPC handlers', icon: 'terminal' },
          { text: 'Content Script (flow-content-script.js)', icon: 'code-2' },
          { text: 'Media claiming & active tile polling', icon: 'film' }
        ]
      },
      {
        id: 'TIER4',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: '4. External & Platform Tier',
        subtitle: 'Providers & Host APIs',
        width: 320,
        items: [
          { text: 'Google Flow Platform (labs.google)', icon: 'globe' },
          { text: 'Configured AI Gateway (Gemini API)', icon: 'sparkles' },
          { text: 'chrome.storage.local (secret store)', icon: 'lock' },
          { text: 'chrome.downloads (safe media export)', icon: 'download' }
        ]
      }
    ],
    edges: [
      { from: 'TIER1', to: 'TIER2', label: 'User triggers execute / edit & receives state stream', kind: 'call' },
      { from: 'TIER2', to: 'TIER3', label: 'BridgeRequest IPC message & events', kind: 'call' },
      { from: 'TIER3', to: 'TIER4', label: 'DOM automation, RPC, proxy fetch & media IDs', kind: 'data' }
    ]
  },

  // 8. api_context (API & Protocol Context Diagram)
  {
    name: 'api_context',
    title: 'API & PROTOCOL CONTEXT — MESSAGE BUS & SECURITY ENVELOPE',
    subtitle: 'Protocol boundaries, token protection and allowlisted network routing',
    layoutOptions: {
      rankdir: 'TB',
      nodesep: 44,
      ranksep: 76,
      padX: 42,
      padBottom: 36,
      minWidth: 1550
    },
    nodes: [
      {
        id: 'API_UI',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: 'Studio & Side Panel Client',
        subtitle: 'React Window Context',
        width: 340,
        items: [
          { text: 'Sends BridgeRequest commands', icon: 'terminal' },
          { text: 'Receives FLOWGRAPH_EVENT stream', icon: 'activity' },
          { text: 'Zero access to raw Google cookies', icon: 'shield-check' }
        ]
      },
      {
        id: 'API_SW',
        kind: 'card',
        color: 'navy',
        icon: 'server',
        title: 'Service Worker Bridge Core',
        subtitle: 'Security Boundary',
        width: 360,
        items: [
          { text: 'Validates projectId on every request', icon: 'shield-check' },
          { text: 'Holds transient tokens in-memory only', icon: 'lock' },
          { text: 'Allowlists proxy fetch destinations', icon: 'globe' },
          { text: 'Strips sensitive credentials from errors', icon: 'shield-alert' }
        ]
      },
      {
        id: 'API_CS',
        kind: 'card',
        color: 'amber',
        icon: 'terminal',
        title: 'Content Script in Flow Tab',
        subtitle: 'Page DOM Bridge',
        width: 320,
        items: [
          { text: 'Extracts active projectId from URL', icon: 'folder' },
          { text: 'Selects start-frame image cards', icon: 'image' },
          { text: 'Monitors generation progress spinners', icon: 'activity' }
        ]
      },
      {
        id: 'API_GF',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: 'Google Flow Service Endpoints',
        subtitle: 'aisandbox-pa.googleapis.com',
        width: 330,
        items: [
          { text: 'batchexecute RPC endpoints', icon: 'server' },
          { text: 'reCAPTCHA enterprise verification', icon: 'shield-alert' },
          { text: 'Short-lived signed media CDN URLs', icon: 'link' }
        ]
      },
      {
        id: 'API_GW',
        kind: 'card',
        color: 'teal',
        icon: 'sparkles',
        title: 'Configured AI Gateway',
        subtitle: 'Prompt Enhancement Service',
        width: 330,
        items: [
          { text: 'POST /chat/completions', icon: 'sparkles' },
          { text: 'Gemini 2.5 Flash model endpoint', icon: 'bot' },
          { text: 'Bearer authentication header', icon: 'lock' }
        ]
      }
    ],
    edges: [
      { from: 'API_UI', to: 'API_SW', label: 'BridgeRequest IPC message & FLOWGRAPH_EVENT stream', kind: 'call' },
      { from: 'API_SW', to: 'API_CS', label: 'chrome.tabs.sendMessage & DOM status events', kind: 'call' },
      { from: 'API_CS', to: 'API_GF', label: 'Page RPC / UI automated interaction', kind: 'data' },
      { from: 'API_SW', to: 'API_GF', label: 'Direct media download (memory-only token)', kind: 'data' },
      { from: 'API_SW', to: 'API_GW', label: 'FLOWGRAPH_PROXY_FETCH (allowlisted POST)', kind: 'call' }
    ]
  },

  // 9. df_request (Detailed Request Generation Flow)
  {
    name: 'df_request',
    title: 'DETAILED REQUEST GENERATION FLOW — ROUTING & DISPATCH',
    subtitle: 'From NodeExecutor trigger to Capability Router, reCAPTCHA checks and Flow UI driver',
    layoutOptions: {
      rankdir: 'TB',
      nodesep: 44,
      ranksep: 76,
      padX: 42,
      padBottom: 36,
      minWidth: 1550
    },
    nodes: [
      {
        id: 'REQ_EXEC',
        kind: 'card',
        color: 'teal',
        icon: 'cpu',
        title: 'Node Executor',
        subtitle: 'T2I / I2V / Extend',
        width: 320,
        items: [
          { text: 'Constructs GeneratePayload', icon: 'file-text' },
          { text: 'Verifies input MediaRef projectId', icon: 'shield-check' },
          { text: 'Calls GoogleFlowAdapter.generate()', icon: 'play' }
        ]
      },
      {
        id: 'REQ_ADAPT',
        kind: 'card',
        color: 'blue',
        icon: 'workflow',
        title: 'GoogleFlowAdapter',
        subtitle: 'Client Bridge Wrapper',
        width: 320,
        items: [
          { text: 'Enforces timeout budgets (300s)', icon: 'clock' },
          { text: 'Dispatches FLOWGRAPH_GENERATE', icon: 'terminal' },
          { text: 'Listens for initial task acknowledgement', icon: 'check-circle-2' }
        ]
      },
      {
        id: 'REQ_SW',
        kind: 'card',
        color: 'navy',
        icon: 'server',
        title: 'Service Worker Dispatcher',
        subtitle: 'Background IPC Router',
        width: 340,
        items: [
          { text: 'Asserts Project Gate is READY', icon: 'shield-check' },
          { text: 'Queries FlowCapabilityRouter', icon: 'git-merge' },
          { text: 'Assigns unique clientRequestId', icon: 'tag' }
        ]
      },
      {
        id: 'REQ_ROUTER',
        kind: 'decision',
        color: 'purple',
        title: 'Capability Route?\n(RPC vs UI Automation)',
        w: 260,
        h: 120
      },
      {
        id: 'REQ_RPC',
        kind: 'card',
        color: 'amber',
        icon: 'zap',
        title: 'Batch RPC Route',
        subtitle: 'Fast path',
        width: 300,
        items: [
          { text: 'Extracts page reCAPTCHA token', icon: 'shield-alert' },
          { text: 'Dispatches batchexecute call', icon: 'server' }
        ]
      },
      {
        id: 'REQ_UI',
        kind: 'card',
        color: 'rose',
        icon: 'terminal',
        title: 'Content Script UI Route',
        subtitle: 'Fallback / UI automation',
        width: 300,
        items: [
          { text: 'Focuses Flow prompt textarea', icon: 'terminal' },
          { text: 'Selects start-frame image card', icon: 'image' },
          { text: 'Clicks Flow Generate button', icon: 'play' }
        ]
      },
      {
        id: 'REQ_GF',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: 'Google Flow Generation Queue',
        subtitle: 'Backend Task Manager',
        width: 320,
        items: [
          { text: 'Allocates generation task ID', icon: 'tag' },
          { text: 'Creates DOM tile in workspace', icon: 'video' },
          { text: 'Begins GPU video rendering', icon: 'cpu' }
        ]
      }
    ],
    edges: [
      { from: 'REQ_EXEC', to: 'REQ_ADAPT', label: 'generate(payload)', kind: 'call' },
      { from: 'REQ_ADAPT', to: 'REQ_SW', label: 'FLOWGRAPH_GENERATE', kind: 'call' },
      { from: 'REQ_SW', to: 'REQ_ROUTER', label: 'evaluate available route', kind: 'call' },
      { from: 'REQ_ROUTER', to: 'REQ_RPC', label: 'RPC capability verified', kind: 'data' },
      { from: 'REQ_ROUTER', to: 'REQ_UI', label: 'UI automation required', kind: 'call' },
      { from: 'REQ_RPC', to: 'REQ_GF', label: 'POST /batchexecute', kind: 'data' },
      { from: 'REQ_UI', to: 'REQ_GF', label: 'DOM click & input events', kind: 'call' }
    ]
  },

  // 10. df_result (Detailed Result Processing & Normalization Flow)
  {
    name: 'df_result',
    title: 'DETAILED RESULT PROCESSING & MEDIA REF NORMALIZATION',
    subtitle: 'From generation tile detection to media claiming, error attribution and event emission',
    layoutOptions: {
      rankdir: 'TB',
      nodesep: 44,
      ranksep: 76,
      padX: 42,
      padBottom: 36,
      minWidth: 1550
    },
    nodes: [
      {
        id: 'RES_GF',
        kind: 'card',
        color: 'rose',
        icon: 'globe',
        title: 'Google Flow DOM Tiles',
        subtitle: 'Generation progress UI',
        width: 320,
        items: [
          { text: 'Renders progress spinner (0-100%)', icon: 'activity' },
          { text: 'Finalizes video playback element', icon: 'video' },
          { text: 'Displays generation errors if failed', icon: 'alert-triangle' }
        ]
      },
      {
        id: 'RES_SW',
        kind: 'card',
        color: 'navy',
        icon: 'server',
        title: 'Service Worker Media Tracker',
        subtitle: 'Media Claiming Subsystem',
        width: 340,
        items: [
          { text: 'Observes tile transitions via Content Script', icon: 'terminal' },
          { text: 'Attributes mediaId to pending request', icon: 'tag' },
          { text: 'Verifies active projectId match', icon: 'shield-check' }
        ]
      },
      {
        id: 'RES_NORM',
        kind: 'card',
        color: 'emerald',
        icon: 'film',
        title: 'MediaRef Normalizer',
        subtitle: 'Safe In-Memory Entity',
        width: 320,
        items: [
          { text: 'Creates NormalizedMediaRef entity', icon: 'check-circle-2' },
          { text: 'Never persists transient signed URLs', icon: 'lock' },
          { text: 'Strictly binds to active projectId', icon: 'shield-check' }
        ]
      },
      {
        id: 'RES_POLL',
        kind: 'card',
        color: 'blue',
        icon: 'refresh-cw',
        title: 'PollManager & Adapter',
        subtitle: 'Runtime Polling Controller',
        width: 330,
        items: [
          { text: 'Evaluates state: ACTIVE vs SUCCESS', icon: 'refresh-cw' },
          { text: 'Emits node:progress event streams', icon: 'activity' },
          { text: 'Maps failures to retryable RuntimeError', icon: 'shield-alert' }
        ]
      },
      {
        id: 'RES_NODE',
        kind: 'card',
        color: 'teal',
        icon: 'cpu',
        title: 'Node Output Ports',
        subtitle: 'Canvas DAG Delivery',
        width: 320,
        items: [
          { text: 'Sets node outputs.video / image', icon: 'film' },
          { text: 'Unblocks downstream dependent nodes', icon: 'play' },
          { text: 'Triggers in-browser preview update', icon: 'image' }
        ]
      },
      {
        id: 'RES_EVT',
        kind: 'card',
        color: 'purple',
        icon: 'activity',
        title: 'FLOWGRAPH_EVENT Stream',
        subtitle: 'Studio Notification System',
        width: 320,
        items: [
          { text: 'node:result with completed MediaRef', icon: 'check-circle-2' },
          { text: 'run:error with diagnosticId on failure', icon: 'alert-triangle' },
          { text: 'Updates canvas UI status badges', icon: 'workflow' }
        ]
      }
    ],
    edges: [
      { from: 'RES_GF', to: 'RES_SW', label: 'Tile rendered: mediaId, status', kind: 'data' },
      { from: 'RES_SW', to: 'RES_NORM', label: 'Claim ID & project match confirmed', kind: 'auth' },
      { from: 'RES_NORM', to: 'RES_POLL', label: 'Safe NormalizedMediaRef', kind: 'return' },
      { from: 'RES_POLL', to: 'RES_NODE', label: 'Terminal SUCCESSFUL state', kind: 'media' },
      { from: 'RES_NODE', to: 'RES_EVT', label: 'node:result emitted to Studio', kind: 'call' },
      { from: 'RES_POLL', to: 'RES_EVT', label: 'run:error on timeout or failure', kind: 'error', dashed: true }
    ]
  }
];
