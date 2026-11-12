import React from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '../../src/ui/theme.css';
import '../../src/ui/studio/professional-workspace.css';
import '../../src/ui/studio/flowgraph-light.css';
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import { NodeInspector } from '../../src/ui/studio/VideoNodeInspector';
import { NODE_PRESENTATION_SPECS } from '../../src/ui/studio/nodePresentationSpec';
import { paletteSpecForKind, node, type FlowNode } from '../../src/ui/studio/model';

const allKinds = Object.keys(NODE_PRESENTATION_SPECS).filter(kind => paletteSpecForKind(kind));
const nodeTypes: NodeTypes = { flowNode: WorkflowNode };
function Gallery() {
  const [kind, setKind] = React.useState(allKinds[0] || 't2v');
  const [theme, setTheme] = React.useState('modern-minimal-dark');
  const [locked, setLocked] = React.useState(false);
  const [view, setView] = React.useState<FlowNode>(() => node('audit-node',allKinds[0] || 't2v', 80, 80));
  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme',theme);
  },[theme]);
  const choose = (next: string) => {
    setKind(next);setView(node('audit-node',next,80,80));
  };
  const update = (key:string,value:string) => setView(previous => ({
    ...previous,
    data: {...previous.data,config:{...previous.data.config,[key]:value}}
  }));
  return <div className="studio-app" id="audit-app" style={{minHeight:'100dvh',background:'var(--bg)',color:'var(--text)',padding:12}}>
    <div id="audit-toolbar" style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginBottom:8}}>
      <label>Node <select data-testid="node-kind" value={kind} onChange={e=>choose(e.target.value)}>
        {allKinds.map(k=><option key={k} value={k}>{k}</option>)}
      </select></label>
      <label>Theme <select data-testid="theme" value={theme} onChange={e=>setTheme(e.target.value)}>
        <option value="modern-minimal-dark">Dark</option><option value="modern-minimal-light">Light</option>
      </select></label>
      <label><input type="checkbox" data-testid="locked" checked={locked} onChange={e=>setLocked(e.target.checked)}/> Locked</label>
      <span data-testid="catalog-count">{allKinds.length} kinds</span>
    </div>
    <div id="audit-canvas" style={{height:'calc(100dvh - 85px)',minHeight:350,position:'relative',overflow:'hidden'}}>
      <ReactFlow nodes={[view]} edges={[]} nodeTypes={nodeTypes}
        fitView={false} defaultViewport={{x:30,y:35,zoom:.4}}
        nodesDraggable={false} nodesConnectable={false} zoomOnScroll={false} zoomOnPinch={false}
        panOnDrag={false} elementsSelectable={true} onNodesChange={()=>{}}>
        <Background color="var(--canvas-dot)" />
      </ReactFlow>
      <NodeInspector key={kind} node={view} locked={locked} onChange={update} onClose={()=>{}}/>
    </div>
    <output data-testid="config" style={{display:'none'}}>{JSON.stringify(view.data.config)}</output>
  </div>;
}
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><Gallery/></ReactFlowProvider>);
