import fs from 'node:fs';
import { evaluateContinueSafety, PAID_MEDIA_KINDS } from '../src/agent/policies/RecoveryPolicy';
const g=JSON.parse(fs.readFileSync('evidence/DIRECTOR_SCENE3_REAPPLIED_GRAPH.json','utf8'));
const p='9952965e-0f72-465c-be42-1bdf0a383bb7';
const safety=evaluateContinueSafety(p,g.nodes,g.edges);
const paid=safety.runtime.run.filter(id=>g.nodes.some(n=>n.id===id&&PAID_MEDIA_KINDS.has(n.data.kind)));
const result={...safety,paid};
console.log(JSON.stringify(result));fs.writeFileSync('evidence/DIRECTOR_SCENE3_ISOLATION_PREFLIGHT.json',JSON.stringify(result,null,2));
if(!safety.allowed||paid.length!==1||paid[0]!=='6')process.exitCode=1;
