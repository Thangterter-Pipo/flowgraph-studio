// Spec for SYSTEM CONTEXT DIAGRAM — FLOWGRAPH EXTENSION
// Matches the reference layout: 3 columns, pastel cards with strong borders,
// bullet items, clear labeled functional connectors.

export const contextSpec = {
  name: 'context',
  title: 'SYSTEM CONTEXT DIAGRAM — FLOWGRAPH EXTENSION',
  subtitle: 'Visual Workflow Builder for Google Flow (Chrome MV3 Extension)',
  layoutOptions: {
    rankdir: 'LR',
    nodesep: 64,
    ranksep: 260,
    padX: 44,
    padBottom: 36,
    minWidth: 1680
  },
  nodes: [
    // Column 1: Users & Credentials
    {
      id: 'creator',
      kind: 'card',
      color: 'purple',
      icon: 'user',
      title: 'AI Content Creator',
      subtitle: 'Primary human actor',
      width: 320,
      items: [
        { text: 'Visual workflow design on React canvas', icon: 'workflow' },
        { text: 'Prompt engineering & iteration', icon: 'sparkles' },
        { text: 'Multi-scene video composition', icon: 'clapperboard' },
        { text: 'Review & approve AI Director changes', icon: 'check-circle-2' }
      ]
    },
    {
      id: 'google_session',
      kind: 'card',
      color: 'amber',
      icon: 'key',
      title: 'Google Account & Flow Session',
      subtitle: 'Authentication boundary',
      width: 320,
      items: [
        { text: 'Authorized Google Flow web session', icon: 'shield-check' },
        { text: 'Session cookies held by browser', icon: 'lock' },
        { text: 'Account credits & provider quotas', icon: 'layers' }
      ]
    },

    // Column 2: Centerpiece — FlowGraph Extension
    {
      id: 'flowgraph',
      kind: 'card',
      color: 'blue',
      icon: 'workflow',
      title: 'FlowGraph Extension',
      subtitle: 'Chrome Manifest V3 Core',
      width: 500,
      itemLayout: 'grid',
      items: [
        { text: 'React Studio (canvas & node graph)', icon: 'workflow' },
        { text: 'Side Panel (project & media dock)', icon: 'layers' },
        { text: 'Service Worker (dispatch & polling)', icon: 'server' },
        { text: 'Workflow Runtime (DAG executor)', icon: 'zap' },
        { text: 'Project Gate (scope protection)', icon: 'shield-check' },
        { text: 'Media Normalizer & Claiming', icon: 'film' },
        { text: 'AI Director Agent (copilot dock)', icon: 'bot' },
        { text: 'Browser Stitch (in-tab MP4 concat)', icon: 'scissors' }
      ]
    },

    // Column 3: External Platforms & Output
    {
      id: 'google_flow',
      kind: 'card',
      color: 'rose',
      icon: 'globe',
      title: 'Google Flow Web Platform',
      subtitle: 'Target creative tool (labs.google)',
      width: 320,
      items: [
        { text: 'Project management & canvas', icon: 'folder' },
        { text: 'Veo video & Imagen generation', icon: 'video' },
        { text: 'reCAPTCHA enterprise protection', icon: 'shield-alert' },
        { text: 'Batchexecute RPC backend', icon: 'server' }
      ]
    },
    {
      id: 'media_output',
      kind: 'card',
      color: 'emerald',
      icon: 'film',
      title: 'Generated Media Artifacts',
      subtitle: 'Outputs & local downloads',
      width: 320,
      items: [
        { text: 'High-res images (JPEG / PNG)', icon: 'image' },
        { text: 'Veo video clips (MP4)', icon: 'video' },
        { text: 'Stitched multi-scene video (MP4)', icon: 'clapperboard' },
        { text: 'Coverage & execution reports', icon: 'file-text' }
      ]
    },
    {
      id: 'gemini_gateway',
      kind: 'card',
      color: 'teal',
      icon: 'sparkles',
      title: 'AI Gateway / Gemini Service',
      subtitle: 'Prompt enhancement & Director',
      width: 320,
      items: [
        { text: 'Gemini 2.5 Flash prompt rewrite', icon: 'sparkles' },
        { text: 'AI Director multi-turn tool calling', icon: 'bot' },
        { text: 'Bearer-authenticated proxy fetch', icon: 'lock' }
      ]
    },
    {
      id: 'chrome_platform',
      kind: 'card',
      color: 'slate',
      icon: 'server',
      title: 'Chrome Browser Platform',
      subtitle: 'Host environment APIs',
      width: 320,
      items: [
        { text: 'chrome.tabs & content scripts', icon: 'globe' },
        { text: 'chrome.storage.local (secure keys)', icon: 'database' },
        { text: 'chrome.downloads (safe save)', icon: 'download' }
      ]
    }
  ],
  edges: [
    {
      from: 'creator',
      to: 'flowgraph',
      label: 'Designs workflows, triggers runs, approves changes',
      kind: 'call'
    },
    {
      from: 'google_session',
      to: 'flowgraph',
      label: 'Supplies authorized browser session & cookies',
      kind: 'auth'
    },
    {
      from: 'flowgraph',
      to: 'google_flow',
      label: 'Batch RPC / UI automation to generate media & receive events',
      kind: 'call'
    },
    {
      from: 'flowgraph',
      to: 'gemini_gateway',
      label: 'Prompt enhancement & AI Director RPC',
      kind: 'call'
    },
    {
      from: 'flowgraph',
      to: 'media_output',
      label: 'Assembles stitched MP4 & delivers media',
      kind: 'media'
    },
    {
      from: 'flowgraph',
      to: 'chrome_platform',
      label: 'Storage, downloads, tabs & message bus',
      kind: 'neutral'
    }
  ]
};
