import {describe,it,expect} from 'vitest';
import {explicitMasterSignoff,hasCompleteReviewEvidence,masterQualityAuthorized} from '../../src/agent/MasterSignoff';
const request='Phê duyệt nghiệm thu bản dựng hiện tại với Scene 3 đã cải thiện. Tiến hành prepare_master, verify_master và download_master ngay lập tức.';
const item={evidence:'CURRENT',mediaId:'clip',briefIncomplete:false,missingRefs:false,verdict:'needs_regeneration',high:4};
const quality={success:true,totalShots:1,currentReviews:1,shots:[item],finals:[{...item,mediaId:'stitch-idb:source'}],sampleGate:'NOT_CLEARED',renderSafety:{allowed:true}};
describe('Current-build explicit sign-off',()=>{
 it('accepts direct authorization only',()=>{expect(explicitMasterSignoff(request)).toBe(true);expect(explicitMasterSignoff('Lịch sử: '+request)).toBe(false);expect(explicitMasterSignoff('Không '+request)).toBe(false);expect(explicitMasterSignoff('Xuất master')).toBe(false);});
 it('allows acknowledged creative defects without relabeling QC',()=>{expect(masterQualityAuthorized(quality,false)).toBe(false);expect(masterQualityAuthorized(quality,true)).toBe(true);expect(quality.sampleGate).toBe('NOT_CLEARED');});
 it('never waives missing or stale evidence, source ambiguity or runtime safety',()=>{for(const q of [{...quality,currentReviews:0},{...quality,shots:[{...item,evidence:'UNVERIFIED'}]},{...quality,finals:[]},{...quality,finals:[item,item]},{...quality,shots:[{...item,briefIncomplete:true}]},{...quality,shots:[{...item,missingRefs:true}]},{...quality,renderSafety:{allowed:false}}]){expect(hasCompleteReviewEvidence(q)).toBe(false);expect(masterQualityAuthorized(q,true)).toBe(false);}});
});