// Spec for ERD diagram: FlowGraph Extension runtime and storage entities
// Sized with wide cards (340-380px) and generous column spacing (1600px canvas)
// so table headers never wrap and relationship labels have clear corridors.

export const erdSpec = {
  name: 'erd',
  title: 'ENTITY RELATIONSHIP DIAGRAM — FLOWGRAPH EXTENSION',
  subtitle: 'Chrome Extension storage, workflow schema, run history and media artifacts',
  width: 1840,
  height: 980,
  entities: [
    // Row 1: Project & Workflow canvas
    {
      id: 'PROJECT_BINDING',
      name: 'PROJECT_BINDING',
      sub: 'Session scope',
      color: 'amber',
      x: 40, y: 40, w: 370,
      fields: [
        { name: 'projectId', type: 'string', pk: true },
        { name: 'projectName', type: 'string' }
      ]
    },
    {
      id: 'SAVED_WORKFLOW',
      name: 'SAVED_WORKFLOW',
      sub: 'Canvas schema',
      color: 'blue',
      x: 480, y: 30, w: 390,
      fields: [
        { name: 'workflowId', type: 'string', pk: true },
        { name: 'schemaVersion', type: 'int' },
        { name: 'name', type: 'string' },
        { name: 'savedAt', type: 'datetime' },
        { name: 'projectId', type: 'string', fk: true }
      ]
    },
    {
      id: 'WORKFLOW_NODE',
      name: 'WORKFLOW_NODE',
      sub: 'Node instance',
      color: 'purple',
      x: 940, y: 30, w: 390,
      fields: [
        { name: 'id', type: 'string', pk: true },
        { name: 'kind', type: 'string' },
        { name: 'position', type: 'json' },
        { name: 'config', type: 'json' },
        { name: 'status', type: 'string' }
      ]
    },
    {
      id: 'WORKFLOW_EDGE',
      name: 'WORKFLOW_EDGE',
      sub: 'DAG connection',
      color: 'purple',
      x: 1400, y: 30, w: 370,
      fields: [
        { name: 'id', type: 'string', pk: true },
        { name: 'source', type: 'string', fk: true },
        { name: 'sourceHandle', type: 'string' },
        { name: 'target', type: 'string', fk: true },
        { name: 'targetHandle', type: 'string' }
      ]
    },

    // Row 2: Runs & Runtime state
    {
      id: 'RUN_RECORD',
      name: 'RUN_RECORD',
      sub: 'Execution instance',
      color: 'teal',
      x: 480, y: 360, w: 390,
      fields: [
        { name: 'runId', type: 'string', pk: true },
        { name: 'workflowId', type: 'string', fk: true },
        { name: 'status', type: 'string' },
        { name: 'projectId', type: 'string', fk: true },
        { name: 'startedAt', type: 'datetime' }
      ]
    },
    {
      id: 'NODE_RUN',
      name: 'NODE_RUN',
      sub: 'Per-node execution log',
      color: 'teal',
      x: 940, y: 360, w: 390,
      fields: [
        { name: 'nodeId', type: 'string', pk: true },
        { name: 'status', type: 'string' },
        { name: 'errorCode', type: 'string' },
        { name: 'diagnosticId', type: 'string' },
        { name: 'creditsUsed', type: 'int' }
      ]
    },
    {
      id: 'RUNTIME_RESULT',
      name: 'RUNTIME_RESULT',
      sub: 'Live canvas value',
      color: 'navy',
      x: 1400, y: 360, w: 370,
      fields: [
        { name: 'nodeId', type: 'string', pk: true },
        { name: 'type', type: 'string' },
        { name: 'mediaId', type: 'string', fk: true },
        { name: 'mimeType', type: 'string' },
        { name: 'fileName', type: 'string' }
      ]
    },

    // Row 3: Media artifacts & Stitching
    {
      id: 'MEDIA_LIBRARY_ITEM',
      name: 'MEDIA_LIBRARY_ITEM',
      sub: 'Side Panel drawer',
      color: 'emerald',
      x: 40, y: 680, w: 410,
      fields: [
        { name: 'mediaId', type: 'string', fk: true },
        { name: 'label', type: 'string' }
      ]
    },
    {
      id: 'MEDIA_REF',
      name: 'MEDIA_REF',
      sub: 'Normalized artifact',
      color: 'emerald',
      x: 640, y: 670, w: 410,
      fields: [
        { name: 'mediaId', type: 'string', pk: true },
        { name: 'type', type: 'string' },
        { name: 'projectId', type: 'string', fk: true },
        { name: 'mimeType', type: 'string' }
      ]
    },
    {
      id: 'STITCH_ARTIFACT',
      name: 'STITCH_ARTIFACT',
      sub: 'In-browser MP4 blob',
      color: 'rose',
      x: 1240, y: 670, w: 390,
      fields: [
        { name: 'artifactId', type: 'string', pk: true },
        { name: 'data', type: 'blob' },
        { name: 'duration', type: 'float' },
        { name: 'width', type: 'int' },
        { name: 'height', type: 'int' }
      ]
    }
  ],
  relationships: [
    { from: 'PROJECT_BINDING', to: 'SAVED_WORKFLOW', label: '1 : N scopes', color: '#b45309' },
    { from: 'SAVED_WORKFLOW', to: 'WORKFLOW_NODE', label: '1 : N contains', color: '#0284c7' },
    { from: 'WORKFLOW_NODE', to: 'WORKFLOW_EDGE', label: '1 : N edges', color: '#7e22ce' },
    { from: 'SAVED_WORKFLOW', to: 'RUN_RECORD', label: '1 : N is run as', color: '#0f766e' },
    { from: 'RUN_RECORD', to: 'NODE_RUN', label: '1 : N records', color: '#0f766e' },
    { from: 'WORKFLOW_NODE', to: 'RUNTIME_RESULT', label: '1 : 1 last result', color: '#3730a3' },
    { from: 'NODE_RUN', to: 'MEDIA_REF', label: 'produces', color: '#15803d' },
    { from: 'RUNTIME_RESULT', to: 'MEDIA_REF', label: 'references', color: '#15803d' },
    { from: 'MEDIA_LIBRARY_ITEM', to: 'MEDIA_REF', label: 'wraps', color: '#15803d' },
    { from: 'STITCH_ARTIFACT', to: 'MEDIA_REF', label: 'built from', color: '#be123c' }
  ]
};
