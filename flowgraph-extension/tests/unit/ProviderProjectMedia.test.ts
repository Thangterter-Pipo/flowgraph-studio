import { describe, expect, it } from 'vitest';
import { parseProviderProjectMediaListing } from '../../src/ui/studio/providerProjectMedia';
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
});