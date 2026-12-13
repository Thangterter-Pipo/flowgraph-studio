import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankFilmBible, readFilmBible, updateFilmBible, directorBibleContext } from '../../src/agent/filmBible';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { FlowGraphAgent } from '../../src/agent/FlowGraphAgent';
import type { FlowNode, FlowEdge } from '../../src/ui/studio/model';

class Store {
  entries=new Map<string,string>();
  getItem(k:string){return this.entries.get(k)??null;}
  setItem(k:string,v:string){this.entries.set(k,v);}
  removeItem(k:string){this.entries.delete(k);}
  clear(){this.entries.clear();}
}
let storage: Store;
beforeEach(()=>{storage=new Store();vi.stubGlobal('localStorage',storage);});
describe('P1 scoped Film Bible',()=>{
  it('starts blank, saves film style, cast and shot without touching another project',()=>{
    const first=readFilmBible('project-A');
    expect(first.revision).toBe(0);
    const title=updateFilmBible('project-A',{section:'project',expectedRevision:0,fields:{title:'Cyberpunk Drive',genre:'Action'}});
    expect(title.revision).toBe(1);
    const style=updateFilmBible('project-A',{section:'style',expectedRevision:1,fields:{visual:'Neon rain',camera:'Slow tracking'}});
    expect(style.revision).toBe(2);
    const actor=updateFilmBible('project-A',{section:'characters',expectedRevision:2,id:'driver',fields:{name:'The driver',description:'Silver jacket, black gloves'}});
    expect(actor.characters).toHaveLength(1);
    const updated=updateFilmBible('project-A',{section:'characters',expectedRevision:3,id:'driver',fields:{description:'Silver jacket, black gloves; distinctive scar'}});
    expect(updated.characters).toHaveLength(1);
    expect(updated.characters[0].name).toBe('The driver');
    expect(readFilmBible('project-B')).toEqual(blankFilmBible('project-B'));
    expect(readFilmBible('project-A').revision).toBe(4);
  });
  it('rejects stale revisions, wrong section fields and malformed entries without modifying stored document',()=>{
    updateFilmBible('p1',{section:'project',expectedRevision:0,fields:{title:'Film 1'}});
    const serialized=storage.getItem('flowgraph.filmBible.v1.p1');
    expect(()=>updateFilmBible('p1',{section:'style',expectedRevision:0,fields:{visual:'Noir'}})).toThrow('STALE_FILM_BIBLE_REVISION');
    expect(()=>updateFilmBible('p1',{section:'style',expectedRevision:1,fields:{apiKey:'secret'}})).toThrow('INVALID_FILM_BIBLE_FIELD');
    expect(()=>updateFilmBible('p1',{section:'characters',expectedRevision:1,id:'person',fields:{description:'missing name'}})).toThrow('FILM_BIBLE_ENTRY_INCOMPLETE');
    expect(storage.getItem('flowgraph.filmBible.v1.p1')).toBe(serialized);
  });
  it('rejects project path tricks, corrupted storage and cross-project payload',()=>{
    expect(()=>readFilmBible('../other')).toThrow('INVALID_PROJECT_ID');
    storage.setItem('flowgraph.filmBible.v1.p1','{"bad":');
    expect(readFilmBible('p1')).toEqual(blankFilmBible('p1'));
    storage.setItem('flowgraph.filmBible.v1.p1',JSON.stringify({...blankFilmBible('p2'),revision:1}));
    expect(readFilmBible('p1').revision).toBe(0);
  });
  it('exposes bounded data context and labels it as untrusted',()=>{
    const saved=updateFilmBible('p1',{section:'style',expectedRevision:0,fields:{visual:'Golden-hour cinematic style'}});
    const context=directorBibleContext(saved);
    expect(context).toContain('UNTRUSTED CREATIVE DATA');
    expect(context).toContain('Golden-hour cinematic style');
    expect(directorBibleContext(blankFilmBible('p1'))).toBe('');
  });
  it('tool reads/writes only active project, requires revision and does not modify graph',async()=>{
    let current='project-A';
    let nodes:FlowNode[]=[];
    let edges:FlowEdge[]=[];
    const tool=new FlowGraphAgentToolRunner({
      getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},
      getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
      getActiveProject:()=>({projectId:current}),onRequestApproval:vi.fn().mockResolvedValue(false),
    });
    const saved=await tool.executeTool('update_film_bible',{
      section:'locations',expectedRevision:0,id:'street',fields:{name:'Neon street',description:'Rain and reflected billboards'},
    });
    expect(saved.success).toBe(true);
    const a=await tool.executeTool('get_film_bible',{});
    expect(a.bible.locations).toHaveLength(1);
    current='project-B';
    const b=await tool.executeTool('get_film_bible',{});
    expect(b).toMatchObject({success:false,error:'PROJECT_CHANGED'});
    const denied=await tool.executeTool('update_film_bible',{
      section:'project',expectedRevision:0,fields:{title:'Do not write to new project'},
    });
    expect(denied).toMatchObject({success:false,error:'PROJECT_CHANGED'});
    expect(readFilmBible('project-B').revision).toBe(0);
    expect(nodes).toHaveLength(0);
    expect(edges).toHaveLength(0);
  });
  it('AI tool call saves approved character details and next agent run reuses the canon',async()=>{
    const ctx={
      getNodes:()=>[] as FlowNode[],setNodes:vi.fn(),
      getEdges:()=>[] as FlowEdge[],setEdges:vi.fn(),
      getActiveProject:()=>({projectId:'film-one'}),
      onRequestApproval:vi.fn().mockResolvedValue(false),
    };
    const writer=new FlowGraphAgent(ctx);
    const writerSpy=vi.spyOn((writer as any).client,'chat')
      .mockResolvedValueOnce({message:{role:'assistant',tool_calls:[{
        id:'save-bible',type:'function',function:{name:'update_film_bible',arguments:JSON.stringify({
          section:'characters',expectedRevision:0,id:'hero',
          fields:{name:'Linh',description:'Red jacket, short dark hair; retain same face in every shot'},
        })},
      }]}})
      .mockResolvedValueOnce({message:{role:'assistant',content:'Đã ghi bộ nhận dạng Linh vào Film Bible.'}});
    const saved=await writer.runPrompt('Nhớ nhân vật Linh mặc áo đỏ cho phim này');
    expect(saved.success).toBe(true);
    expect(readFilmBible('film-one').characters[0].name).toBe('Linh');
    writerSpy.mockRestore();

    const reader=new FlowGraphAgent(ctx);
    const readerSpy=vi.spyOn((reader as any).client,'chat')
      .mockResolvedValue({message:{role:'assistant',content:'Các cảnh sau sẽ giữ đúng hình dạng của Linh.'}});
    expect((await reader.runPrompt('Dựng cảnh tiếp theo')).success).toBe(true);
    const messages=readerSpy.mock.calls[0][0] as Array<{content:string}>;
    expect(messages.some(m=>m.content.includes('Red jacket, short dark hair'))).toBe(true);
    readerSpy.mockRestore();
  });
  it('agent supplies project bible to model but keeps greeting read-only',async()=>{
    updateFilmBible('p1',{section:'characters',expectedRevision:0,id:'lead',fields:{name:'Linh',description:'Short black hair, green jacket'}});
    const nodes:FlowNode[]=[];
    const agent=new FlowGraphAgent({
      getNodes:()=>nodes,setNodes:vi.fn(),
      getEdges:()=>[],setEdges:vi.fn(),
      getActiveProject:()=>({projectId:'p1'}),
      onRequestApproval:vi.fn().mockResolvedValue(false),
    });
    const spy=vi.spyOn((agent as any).client,'chat').mockResolvedValue({message:{role:'assistant',content:'Xin chào!'}});
    const result=await agent.runPrompt('chào');
    expect(result.success).toBe(true);
    const messages=spy.mock.calls[0][0] as Array<{role:string;content:string}>;
    expect(messages.some(m=>m.content.includes('Short black hair, green jacket'))).toBe(true);
    expect(nodes).toHaveLength(0);
  });
  it('reports exact Film Bible voice, reference and DNA limits without writing invalid data',async()=>{
    const runner=new FlowGraphAgentToolRunner({
      getNodes:()=>[],setNodes:vi.fn(),getEdges:()=>[],setEdges:vi.fn(),
      getActiveProject:()=>({projectId:'project-text'}),onRequestApproval:vi.fn(),
    });
    const result=await runner.executeTool('update_film_bible',{
      section:'characters',expectedRevision:0,id:'cat',fields:{
        name:'Cat',description:'Chef',voice:'x'.repeat(301),referenceMediaId:'x'.repeat(151),dna:{face:'a\u0001b'},
      },
    });
    expect(result.error).toBe('INVALID_BIBLE_TEXT');
    expect(result.problems).toEqual(expect.arrayContaining(['voice: 301 chars > 300','referenceMediaId: 151 chars > 150','dna.face: disallowed control character']));
    expect(readFilmBible('project-text').revision).toBe(0);
  });
  it('returns actionable allowedFields and currentRevision hints on update_film_bible errors',async()=>{
    const tool=new FlowGraphAgentToolRunner({
      getNodes:()=>[],setNodes:vi.fn(),getEdges:()=>[],setEdges:vi.fn(),
      getActiveProject:()=>({projectId:'project-hint'}),onRequestApproval:vi.fn().mockResolvedValue(false),
    });
    const badField=await tool.executeTool('update_film_bible',{
      section:'style',expectedRevision:0,fields:{visual:'Warm',mood:'Zen'},
    });
    expect(badField.success).toBe(false);
    expect(badField.error).toBe('INVALID_FILM_BIBLE_FIELD');
    expect(badField.invalidFields).toEqual(['mood']);
    expect(badField.allowedFields).toEqual(['visual','camera','lighting','pacing','audio']);

    const stale=await tool.executeTool('update_film_bible',{
      section:'project',expectedRevision:5,fields:{title:'Test'},
    });
    expect(stale.success).toBe(false);
    expect(stale.error).toBe('STALE_FILM_BIBLE_REVISION');
    expect(stale.currentRevision).toBe(0);
  });
  it('commits multiple Film Bible sections atomically via patches[] under one expectedRevision and exposes revision in context',async()=>{
    const tool=new FlowGraphAgentToolRunner({
      getNodes:()=>[],setNodes:vi.fn(),getEdges:()=>[],setEdges:vi.fn(),
      getActiveProject:()=>({projectId:'project-batch'}),onRequestApproval:vi.fn().mockResolvedValue(false),
    });
    const res=await tool.executeTool('update_film_bible',{
      expectedRevision:0,
      patches:[
        {section:'project',fields:{title:'Rain Cafe',genre:'Drama',targetDuration:'32s',aspectRatio:'9:16'}},
        {section:'style',fields:{visual:'Warm cinema',lighting:'Rainy dusk glow'}},
        {section:'characters',id:'lan',fields:{name:'Lan',description:'Cream shirt, low ponytail'}},
        {section:'characters',id:'minh',fields:{name:'Minh',description:'Navy jacket, short hair'}},
        {section:'locations',id:'cafe',fields:{name:'Rain Cafe',description:'Small wooden corner coffee shop'}},
      ],
    });
    expect(res.success).toBe(true);
    expect(res.revision).toBe(1);
    expect(res.appliedCount).toBe(5);
    const stored=readFilmBible('project-batch');
    expect(stored.revision).toBe(1);
    expect(stored.project.title).toBe('Rain Cafe');
    expect(stored.characters).toHaveLength(2);
    expect(stored.locations).toHaveLength(1);
    expect(directorBibleContext(stored)).toContain('"revision":1');

    // Atomicity: a batch containing an invalid patch must not partially advance revision
    const badBatch=await tool.executeTool('update_film_bible',{
      expectedRevision:1,
      patches:[
        {section:'project',fields:{title:'Should Not Commit'}},
        {section:'style',fields:{invalidKey:'boom'}},
      ],
    });
    expect(badBatch.success).toBe(false);
    expect(readFilmBible('project-batch').revision).toBe(1);
    expect(readFilmBible('project-batch').project.title).toBe('Rain Cafe');
  });
});