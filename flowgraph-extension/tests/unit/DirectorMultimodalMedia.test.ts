// @vitest-environment happy-dom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {captureVisualFrames} from '../../src/agent/qcFrameCapture';
import {classifyDirectorMedia,DIRECTOR_MEDIA_LIMITS,prepareDirectorMedia} from '../../src/agent/directorMedia';
import {FlowGraphAgent} from '../../src/agent/FlowGraphAgent';
import {AgentClient} from '../../src/agent/AgentClient';
import type {AgentChatMessage,AgentContentPart} from '../../src/agent/types';
import {node,type FlowEdge} from '../../src/ui/studio/model';

vi.mock('../../src/agent/qcFrameCapture',()=>({captureVisualFrames:vi.fn()}));
const jpeg='data:image/jpeg;base64,/9j/2Q==';
const project='user-upload-test-project';
const input=(name:string,type:string,bytes=16)=>new File([new Uint8Array(bytes)],name,{type});
beforeEach(()=>{
  localStorage.clear();
  vi.stubGlobal('chrome',undefined);
  vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:flowgraph-upload-test');
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
  vi.mocked(captureVisualFrames).mockReset();
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('Director multimodal user media boundary',()=>{
 it('classifies real images/video/audio; rejects large files and unknown formats',()=>{
  expect(classifyDirectorMedia(input('photo.png','image/png'))?.kind).toBe('image');
  expect(classifyDirectorMedia(input('movie.mp4','video/mp4'))?.kind).toBe('video');
  expect(classifyDirectorMedia(input('speech.m4a','audio/mp4'))?.kind).toBe('audio');
  expect(classifyDirectorMedia(input('mic.webm','audio/webm'))?.kind).toBe('audio');
  expect(classifyDirectorMedia(input('movie.webm','video/webm'))?.kind).toBe('video');
  expect(classifyDirectorMedia(input('secret.exe','application/octet-stream'))).toBeUndefined();
  expect(classifyDirectorMedia({name:'huge.mp4',type:'video/mp4',size:120*1024*1024})?.error).toMatch(/quá lớn/);
 });
 it('sends actual captured image pixels, not filenames or signed URLs',async()=>{
  vi.mocked(captureVisualFrames).mockResolvedValueOnce([{label:'Ảnh đầu ra',dataUrl:jpeg}]);
  const parts=await prepareDirectorMedia([{kind:'image',file:input('car.png','image/png')}]);
  expect(parts).toContainEqual({type:'image_url',image_url:{url:jpeg,detail:'low'}});
  expect(parts.some(p=>p.type==='text'&&p.text.includes('car.png'))).toBe(true);
  expect(captureVisualFrames).toHaveBeenCalledWith('blob:flowgraph-upload-test','image',undefined);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:flowgraph-upload-test');
 });
 it('passes only 3 real video frames and explicitly discloses motion/audio limits',async()=>{
  vi.mocked(captureVisualFrames).mockResolvedValueOnce([
    {label:'Frame 1 @ 0.3s',dataUrl:jpeg},
    {label:'Frame 2 @ 1.5s',dataUrl:jpeg},
    {label:'Frame 3 @ 2.7s',dataUrl:jpeg},
  ]);
  const parts=await prepareDirectorMedia([{kind:'video',file:input('car.mp4','video/mp4')}]);
  expect(parts.filter(p=>p.type==='image_url')).toHaveLength(3);
  expect(parts.some(p=>p.type==='text'&&p.text.includes('KHÔNG có âm thanh'))).toBe(true);
  expect(captureVisualFrames).toHaveBeenCalledWith('blob:flowgraph-upload-test','video',undefined);
 });
 it('rejects too many media files before any decoding',async()=>{
  const files=Array.from({length:DIRECTOR_MEDIA_LIMITS.maxFiles+1},(_,i)=>({kind:'image' as const,file:input('photo'+i+'.png','image/png')}));
  await expect(prepareDirectorMedia(files)).rejects.toThrow(`tối đa ${DIRECTOR_MEDIA_LIMITS.maxFiles}`);
  expect(captureVisualFrames).not.toHaveBeenCalled();
 });
 it('sends real MP3 audio bytes in input_audio, not transcribed text',async()=>{
  const file=input('voice.mp3','audio/mpeg',128);
  const parts=await prepareDirectorMedia([{file,kind:'audio'}]);
  const payload=parts.find(p=>p.type==='input_audio');
  expect(payload?.type).toBe('input_audio');
  if(payload?.type==='input_audio'){
    expect(payload.input_audio.format).toBe('mp3');
    expect(atob(payload.input_audio.data)).toHaveLength(128);
  }
  expect(parts.some(p=>p.type==='text'&&p.text.includes('không tự bịa'))).toBe(true);
 });
 it('rejects audio above gateway payload limit',async()=>{
  const file=input('long.wav','audio/wav',8*1024*1024+1);
  await expect(prepareDirectorMedia([{file,kind:'audio'}])).rejects.toThrow('8 MB');
 });
 it('sends array content only in the first USER message of Director tool loop',async()=>{
  const nodes=[node('n','prompt',0,0)];const edges:FlowEdge[]=[];
  const agent=new FlowGraphAgent({
    getNodes:()=>nodes,setNodes:vi.fn(),getEdges:()=>edges,setEdges:vi.fn(),
    getActiveProject:()=>({projectId:project}),onRequestApproval:vi.fn().mockResolvedValue(true),
  });
  const messagesReceived:AgentChatMessage[][]=[];
  vi.spyOn((agent as any).client,'chat').mockImplementation(async (...args:any[])=>{
    const messages=args[0] as AgentChatMessage[];
    messagesReceived.push(structuredClone(messages));
    if(messagesReceived.length===1)return {message:{role:'assistant',content:'Đã nhận ảnh, sẽ kiểm tra graph.',tool_calls:[{
      id:'call-1',type:'function',function:{name:'get_current_graph',arguments:'{}'},
    }]}};
    return {message:{role:'assistant',content:'Ảnh có các vùng màu xanh.'}};
  });
  const res=await agent.runPrompt('Mô tả màu sắc. Không sửa graph.',[
    {type:'image_url',image_url:{url:jpeg,detail:'low'}},
  ]);
  expect(res.success).toBe(true);
  expect(messagesReceived).toHaveLength(2);
  const user=messagesReceived[0].find(x=>x.role==='user');
  expect(Array.isArray(user?.content)).toBe(true);
  expect((user?.content as AgentContentPart[])[1]).toEqual({type:'image_url',image_url:{url:jpeg,detail:'low'}});
  expect(messagesReceived[1].filter(x=>x.role==='user')).toHaveLength(1);
  expect(nodes).toHaveLength(1);
 });
 it('AgentClient transports multimodal image+audio through chat/completions without dropping blocks',async()=>{
  const bodies:any[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{
    bodies.push(JSON.parse(String(init.body)));
    return {ok:true,text:async()=>JSON.stringify({choices:[{message:{content:'Có ảnh và âm thanh.'},finish_reason:'stop'}]})};
  }));
  const agent=new AgentClient({baseUrl:'https://gateway.example/v1',token:'test-token',model:'vision-audio-test'});
  const parts:AgentContentPart[]=[
    {type:'text',text:'Mô tả ảnh và âm thanh'},
    {type:'image_url',image_url:{url:jpeg,detail:'low'}},
    {type:'input_audio',input_audio:{data:'YWJj',format:'mp3'}},
  ];
  const out=await agent.chat([{role:'user',content:parts}],[]);
  expect(out.message.content).toBe('Có ảnh và âm thanh.');
  expect(bodies).toHaveLength(1);
  expect(bodies[0].messages[0].content).toEqual(parts);
  expect(bodies[0].tools).toBeUndefined();
 });
 it('unsupported multimodal gateway error does NOT silently retry with text-only media loss',async()=>{
  const request=vi.fn(async()=>({ok:false,status:400,statusText:'Bad Request',
    text:async()=> 'unsupported image_url content type for this model'}));
  vi.stubGlobal('fetch',request);
  const client=new AgentClient({baseUrl:'https://gateway.example/v1',token:'test-token',model:'text-only'});
  await expect(client.chat([{role:'user',content:[{type:'text',text:'Look'},{
    type:'image_url',image_url:{url:jpeg},
  }]}],[])).rejects.toThrow(/không nhận được media/);
  expect(request).toHaveBeenCalledTimes(1);
 });
});
