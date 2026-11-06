// Spec for seq_t2i: Text to Image sequence diagram
export const seqT2iSpec = {
  name: 'seq_t2i',
  title: 'SEQUENCE DIAGRAM — TEXT TO IMAGE GENERATION',
  subtitle: 'Workflow Runtime, Service Worker dispatch and Google Flow RPC transport',
  colWidth: 220,
  rowHeight: 52,
  participants: [
    { id: 'RT', name: 'Workflow Runtime', sub: 'DAG Orchestrator', color: 'blue' },
    { id: 'EX', name: 'T2I Executor', sub: 'Node Handler', color: 'teal' },
    { id: 'SW', name: 'Service Worker', sub: 'Background Core', color: 'navy' },
    { id: 'CS', name: 'Content Script', sub: 'Google Flow tab', color: 'amber' },
    { id: 'GF', name: 'Google Flow RPC', sub: 'batchexecute backend', color: 'rose' }
  ],
  items: [
    { from: 'RT', to: 'EX', num: 1, text: 'execute(prompt, model, ratio)', color: '#1e3a8a' },
    { from: 'EX', to: 'SW', num: 2, text: 'FLOWGRAPH_GENERATE (kind: t2i, projectId)', color: '#1e3a8a' },

    { kind: 'frame_start', type: 'alt', cond: 'Transport = BATCH_RPC (Direct)', from: 'SW', to: 'GF' },
    { from: 'SW', to: 'CS', num: '3a', text: 'executeBatchRpc(reCAPTCHA)', color: '#0369a1' },
    { from: 'CS', to: 'GF', num: '4a', text: 'batchexecute image request', color: '#be123c' },

    { kind: 'frame_split', cond: 'Fallback = FLOW_UI (DOM Automation)' },
    { from: 'SW', to: 'CS', num: '3b', text: 'fillPrompt & click Generate', color: '#b45309' },
    { from: 'CS', to: 'GF', num: '4b', text: 'Flow UI submits request', color: '#be123c' },
    { kind: 'frame_end' },

    { from: 'GF', to: 'CS', num: 5, text: 'new image mediaId created', type: 'return', color: '#15803d' },
    { from: 'CS', to: 'SW', num: 6, text: 'media attributed to active run', type: 'return', color: '#15803d' },
    { from: 'SW', to: 'EX', num: 7, text: 'NormalizedMediaRef (IMAGE)', type: 'return', color: '#15803d' },
    { from: 'EX', to: 'RT', num: 8, text: 'outputs.image (node success)', type: 'return', color: '#15803d' }
  ]
};
