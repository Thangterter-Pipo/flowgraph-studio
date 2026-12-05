import { describe, expect, it } from 'vitest';
import {
  extractProviderProjectMediaIndex,
  parseProviderProjectMediaListing,
} from '../../src/ui/studio/providerProjectMedia';
const pid='9952965e-0f72-465c-be42-1bdf0a383bb7';
const image='3b93d517-ff84-4e9c-b2ee-8b268bb4dd18';
const operation='0414435b-c8de-48cc-9498-45a7e0e00782';
const video='f5e7caee-fa25-4d8d-9c7f-3ec89f952331';
const videoRecord = () => {
  const r:any[]=[video,pid,null,null,null,[]];
  r[5][6]=[null,[['macaron_cookie_t2v_3s',1]],null,null,1];
  return r;
};
describe('Google Flow project media listing',()=>{
  it('deduplicates operation and asset records, extracts the actual video id',()=>{
    const payload=[null,[[operation,null,null,['Sports car',null,null,null,video],pid]],
      [videoRecord(),[image,pid,null,null,null,[null,null,null,null,null,'https://lh3.googleusercontent.com/asb/test']]],
      [['achernar',1,'Model']],null,null,null,[null,null,null,null,2]];
    const result=parseProviderProjectMediaListing(payload,pid);
    expect(result.videoCount).toBe(1);expect(result.imageCount).toBe(1);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({mediaId:video,mediaType:'VIDEO',projectId:pid,fileName:'Sports car'});
    expect(result.items[1]).toMatchObject({mediaId:image,mediaType:'IMAGE',projectId:pid,
      previewUrl:'https://lh3.googleusercontent.com/asb/test'});
    expect(result.items.some(x=>x.mediaId===operation)).toBe(false);
  });
  it('extracts the real image prompt as a searchable display name',()=>{
    const imageRecord:any[]=[image,pid,null,null,null,[]];
    imageRecord[5][6]=[null,null,[['A futuristic sports car driving on a wet street']]];
    const result=parseProviderProjectMediaListing([null,[],[imageRecord]],pid);
    expect(result.items[0].fileName).toBe('A futuristic sports car driving on a wet street');
  });
  it('shows a separate upscaled rendition without pretending it is a UUID asset',()=>{
    const id=video+'_upsampled';
    const row:any[]=[id,pid,null,null,null,[]];
    row[5][6]=[null,[['veo_3_1_upsampler_1080p',4]]];
    const result=parseProviderProjectMediaListing([null,[],[row]],pid);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].mediaType).toBe('VIDEO');
    expect(result.items[0].fileName).toBe('Video Upscaled');
  });
  it('rejects other-project and invalid records',()=>{
    const payload=[null,[[operation,null,null,['Sport',null,null,null,video],'other-project']],
      [[image,'other-project']],[],null,null,null,null];
    expect(parseProviderProjectMediaListing(payload,pid).items).toEqual([]);
    expect(()=>parseProviderProjectMediaListing([],pid)).toThrow('unexpected schema');
  });
  it('extracts full untruncated prompts and UUID assets for zero-click attribution',()=>{
    const longPrompt = 'Cinematic wide tracking shot through a neon-lit cyberpunk market in pouring rain, '
      + 'reflections shimmering on wet asphalt, volumetric fog, 35mm anamorphic lens, warm tungsten lanterns '
      + 'contrasting against deep cyan shadows, slow steady dolly push toward the main character at the noodle stall.';
    const imageRecord:any[]=[image,pid,null,null,null,[]];
    imageRecord[5][6]=[null,null,[[longPrompt]]];
    const upscaledRow:any[]=[video+'_upsampled',pid,null,null,null,[]];
    upscaledRow[5][6]=[null,[['veo_3_1_upsampler_1080p',4]]];
    const payload=[
      null,
      [[operation,null,null,[longPrompt,null,null,null,video],pid]],
      [videoRecord(),imageRecord,upscaledRow],
    ];
    const entries = extractProviderProjectMediaIndex(payload, pid);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ mediaId: video, mediaType: 'VIDEO', prompt: longPrompt });
    expect(entries[1]).toMatchObject({ mediaId: image, mediaType: 'IMAGE', prompt: longPrompt });
    expect(entries[0].prompt.length).toBeGreaterThan(250);
  });
  it('classifies Omni 1.2 Flash abra_* models as VIDEO and prefers fuller raw prompt over truncated operation title',()=>{
    const fullPrompt = 'Ultra-detailed close-up of golden maple syrup pouring smoothly in slow motion onto a warm fluffy stack of buttermilk pancakes held by the chef kitten, cinematic studio rim light, crispy batter texture, subtle steam rising.';
    const abraThumb = 'https://flow.google.com/asb/AbraVideoThumbFingerprint123456';
    const abraRecord:any[]=[video,pid,null,null,null,[null,null,null,null,null,abraThumb]];
    abraRecord[5][6]=[null,[['abra_r2v_4s',1]],[[fullPrompt]]];
    const listing=parseProviderProjectMediaListing([null,[[operation,null,null,[fullPrompt.slice(0,80),null,null,null,video],pid]],[abraRecord]],pid);
    expect(listing.videoCount).toBe(1);
    expect(listing.items[0].mediaType).toBe('VIDEO');
    const index=extractProviderProjectMediaIndex([null,[[operation,null,null,[fullPrompt.slice(0,80),null,null,null,video],pid]],[abraRecord]],pid);
    expect(index).toHaveLength(1);
    expect(index[0]).toMatchObject({mediaId:video,mediaType:'VIDEO',prompt:fullPrompt,thumbnailUrl:abraThumb});
    expect(index[0].previewUrl).toBeUndefined();
  });
  it('classifies SceneBuilder Extend videos (models/omni_1p5_pro_flow and macaron_cookie_extend_4s) as VIDEO',()=>{
    const extendId='1c597d76-8a60-40d9-a820-e05c82dbe5b7';
    const extendPrompt='Same medium frontal composition, subtle push-in. Direct Extend Forward continuation from the prior 8s clip.';
    const thumb='https://lh3.googleusercontent.com/asb/ExtendVideoThumbFingerprint123456';
    const extendRecord:unknown[]=[
      extendId,pid,'0a19719c-d3fc-4118-a178-fe319c512832',null,null,
      [[1796495305,612179000],extendPrompt,null,null,null,thumb,[null,[['models/omni_1p5_pro_flow',5,[4],null,2,1]],[[extendPrompt]]]],
      null,
      [[null,526395,null,null,null,null,null,extendPrompt,thumb,null,null,null,'macaron_cookie_extend_4s']],
    ];
    const secondaryOnlyRecord:unknown[]=[
      video,pid,null,null,null,
      [[1796495305,0],extendPrompt,null,null,null,thumb,[null,[['custom_pipeline_v2']]]],
      null,
      [[null,1,null,null,null,null,null,extendPrompt,thumb,null,null,null,'macaron_cookie_extend_4s']],
    ];
    const listing=parseProviderProjectMediaListing([null,[],[extendRecord,secondaryOnlyRecord]],pid);
    expect(listing.videoCount).toBe(2);
    expect(listing.imageCount).toBe(0);
    expect(listing.items.map(x=>x.mediaType)).toEqual(['VIDEO','VIDEO']);
    const index=extractProviderProjectMediaIndex([null,[],[extendRecord,secondaryOnlyRecord]],pid);
    expect(index).toHaveLength(2);
    expect(index[0]).toMatchObject({mediaId:extendId,mediaType:'VIDEO',prompt:extendPrompt,thumbnailUrl:thumb});
    expect(index[1]).toMatchObject({mediaId:video,mediaType:'VIDEO'});
  });
});