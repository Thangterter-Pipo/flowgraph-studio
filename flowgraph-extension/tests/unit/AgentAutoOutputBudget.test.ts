import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/ui/studio/SettingsModal', () => ({
  loadSettings: () => ({ aiApiKey:'test-secret', aiGatewayUrl:'https://gateway.test/v1', aiModel:'test-model' }),
}));
import { AgentClient, GATEWAY_OVERLOAD_BACKOFF_MS } from '../../src/agent/AgentClient';

const completion = (finish_reason='stop') => ({
  choices:[{message:{role:'assistant',content:'Đã hoàn tất câu trả lời.'},finish_reason}],
  usage:{prompt_tokens:100,completion_tokens:100,total_tokens:200},
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('AI Director automatic response token budget',()=>{
  it('omits max_tokens and lets the gateway choose the model output limit', async()=>{
    vi.stubGlobal('chrome',undefined);
    const send=vi.fn(async (_url:string,init:RequestInit)=> {
      const body=JSON.parse(String(init.body));
      expect(Object.prototype.hasOwnProperty.call(body,'max_tokens')).toBe(false);
      return {ok:true,text:async()=>JSON.stringify(completion())};
    });
    vi.stubGlobal('fetch',send);
    const result=await new AgentClient({token:'test-secret'}).chat([{role:'user',content:'Chào'}],[]);
    expect(result.message.content).toBe('Đã hoàn tất câu trả lời.');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('negotiates a cap only if a gateway explicitly requires max_tokens',async()=>{
    vi.stubGlobal('chrome',undefined);
    const attempts:number[]=[];
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{
      const body=JSON.parse(String(init.body));
      attempts.push(body.max_tokens ?? 0);
      if(attempts.length===1)return {ok:false,status:400,statusText:'Bad Request',
        text:async()=>JSON.stringify({error:'max_tokens field required'})};
      if(attempts.length===2)return {ok:false,status:422,statusText:'Bad Request',
        text:async()=>JSON.stringify({error:'max_tokens exceeds token limit'})};
      return {ok:true,text:async()=>JSON.stringify(completion())};
    }));
    const reply=await new AgentClient({token:'test-secret'}).chat([{role:'user',content:'Lập phim'}],[]);
    expect(reply.message.content).toContain('Đã hoàn tất');
    expect(attempts).toEqual([0,32768,16384]);
  });
  it('never retries a timeout or server error as a token negotiation',async()=>{
    vi.stubGlobal('chrome',undefined);
    vi.useFakeTimers();
    const fetch=vi.fn(async (_url:string, init:RequestInit)=> {
      expect(JSON.parse(String(init.body))).not.toHaveProperty('max_tokens');
      return {ok:false,status:500,statusText:'Server Error',text:async()=> 'gateway unavailable'};
    });
    vi.stubGlobal('fetch',fetch);
    const rejected=expect(new AgentClient({token:'test-secret'}).chat([{role:'user',content:'Lập phim'}],[])).rejects.toThrow(/quá tải/);
    await vi.runAllTimersAsync();
    await rejected;
    expect(fetch).toHaveBeenCalledTimes(GATEWAY_OVERLOAD_BACKOFF_MS.length + 1);
    const timeoutFetch=vi.fn(async (_url:string, init:RequestInit)=> {
      expect(JSON.parse(String(init.body))).not.toHaveProperty('max_tokens');
      throw new Error('AI_GATEWAY_TIMEOUT');
    });
    vi.stubGlobal('fetch',timeoutFetch);
    await expect(new AgentClient({token:'test-secret'}).chat([{role:'user',content:'Lập phim'}],[])).rejects.toThrow('AI_GATEWAY_TIMEOUT');
    expect(timeoutFetch).toHaveBeenCalledTimes(1);
  });
});