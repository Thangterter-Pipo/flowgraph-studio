import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const requireSource = () => readFileSync(resolve(process.cwd(), 'src/background/service-worker.ts'), 'utf8');
import { asbFingerprint, sameReferenceThumbnail, chipReferenceIdentity } from '../../src/background/referenceMediaIdentity';
import { extractProviderProjectMediaIndex } from '../../src/ui/studio/providerProjectMedia';

describe('Reference Media: exact source identity', () => {
  const hero = 'b01ea02a-b033-4b25-a2a8-ab5f221acb9f';
  const token = 'ANqvLOYAKy5G4p4Xe7tTyFvDeZaDchtLAtRCr72D-B';
  it('matches the provider thumbnail independently of resizing', () => {
    expect(asbFingerprint('https://flow-content.google/asb/'+token+'=s1600-rw')).toBe(token);
    expect(sameReferenceThumbnail('https://flow-content.google/asb/'+token+'=s1600-rw', 'https://flow-content.google/asb/'+token+'=s240')).toBe(true);
    expect(sameReferenceThumbnail('https://flow-content.google/asb/'+token+'=s1600-rw', 'https://flow-content.google/asb/DIFFERENT_ID_012345678901=s240')).toBe(false);
    expect(sameReferenceThumbnail('', 'https://flow-content.google/asb/'+token+'=s240')).toBe(false);
  });
  it('uses the gallery title control rather than favorite or rerun buttons', () => {
    const source = requireSource();
    expect(source).toContain("button.footer-left[aria-label]");
    expect(source).not.toContain("tile?.querySelector('button[aria-label]')");
    expect(source).toContain("flow-add-menu-asset-item");
  });
  it('reads the actual media identity in a bound composer chip', () => {
    expect(chipReferenceIdentity('https://flow-content.google/image/'+hero+'?foo=1')).toBe(hero);
    expect(chipReferenceIdentity('https://flow-content.google/image/'+hero)).toBe(hero);
    expect(chipReferenceIdentity('https://flow-content.google/asb/'+token)).toBeUndefined();
    expect(chipReferenceIdentity('', hero)).toBe(hero);
    expect(chipReferenceIdentity('https://flow-content.google/image/'+hero, 'other')).toBe(hero);
    expect(chipReferenceIdentity('', '')).toBeUndefined();
  });
  it('resolves off-screen or untitled uploaded reference media via PROJECT_MEDIA RPC and picker scrolling', () => {
    const source = requireSource();
    expect(source).toContain('lookupProjectMediaViaRpc');
    expect(source).toContain('FLOW_BATCH_RPC.PROJECT_MEDIA');
    expect(source).toContain('cdk-virtual-scroll-viewport');
    expect(source).not.toContain('Exact Reference Media was not found in the project gallery.');

    const projectId = '08628f12-f493-45b4-b2da-b26dc8ce0dac';
    const mediaId = '11111111-2222-3333-4444-555555555555';
    const asbUrl = `https://flow-content.google/asb/${token}=s1600-rw`;
    const entries = extractProviderProjectMediaIndex([null, [], [[mediaId, projectId, null, null, null, [asbUrl]]]], projectId);
    expect(entries).toHaveLength(1);
    expect(entries[0].thumbnailUrl).toBe(asbUrl);
  });

  it('invalidates cached Zzl0ze index on reload, refreshes missing /asb/ fingerprints mid-loop, clears over-filtered picker search, and wraps vertical scroll', () => {
    const source = requireSource();
    const scope = source.slice(
      source.indexOf('async function bindRealtimeReferenceMedia('),
      source.indexOf('async function bindRealtimeMode('),
    );
    expect(scope).toContain('if (!tile?.found || !asbFingerprint(tile.thumbnail))');
    expect(scope).toContain('cachedRpcMediaIndex = null;');
    expect(scope).toContain('await resetPickerSearchAndScroll();');
    expect(scope).toContain('if (!asbFingerprint(gallery.thumbnail) && attempt > 0 && attempt % 4 === 0)');
    expect(scope).toContain('clearedAfterSearch = true;');
    expect(scope).toContain('if(scroller.scrollTop<=before&&before>0)scroller.scrollTop=0;');
    expect(scope).toContain('Exact Reference Media thumbnail missing from picker (id=');
  });

  it('guards multi-reference picker commits against exiting overlays, descendant edit buttons, stale row-0 confirm races, and accidental /edit/ navigation', () => {
    const source = requireSource();
    const scope = source.slice(
      source.indexOf('async function bindRealtimeReferenceMedia('),
      source.indexOf('async function bindRealtimeMode('),
    );
    expect(scope).toContain("cls.includes('exit-animation')");
    expect(scope).toContain("row.scrollIntoView?.({block:'center',inline:'center'})");
    expect(scope).toContain("const clickTarget=row.closest?.('button')||row;");
    expect(scope).not.toContain("const innerBtn=row.querySelector('button,[role=\"button\"]')");
    expect(scope).toContain('FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC');
    expect(scope).toContain('staleDetailFps = selection.wasActive ? [] : (selection.priorDetailFps ?? [])');
    expect(scope).toContain('if(selection.matchedFp)recordUnambiguousAsbFp(mediaId, selection.matchedFp);');
    expect(scope).toContain('for (let bindAttempt = 0; bindAttempt < 2 && !directCommit && !confirmClicked; bindAttempt += 1)');
    expect(scope).toContain('await ensureProjectGalleryRoute();');
    expect(scope).toContain("if (lastApplied.includes('__unverified__') && !refreshedRpcForUnverified)");
    expect(scope).toContain('Flow Add to prompt unavailable and no exact media chip was committed (ref=');
    expect(scope).toContain('Flow did not commit the exact media ID in its reference chip (ref=');
  });

  it('tries direct gallery tile more_vert -> Add to prompt with virtual-grid scrolling before falling back to the picker', () => {
    const source = requireSource();
    const scope = source.slice(
      source.indexOf('async function bindRealtimeReferenceMedia('),
      source.indexOf('async function bindRealtimeMode('),
    );
    expect(scope).toContain('const tryBindReferenceFromGalleryTile = async ()');
    expect(scope).toContain('FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC');
    expect(scope).toContain('FLOW_SCROLL_GALLERY_STEP_SRC');
    expect(scope).toContain('FLOW_FIND_TILE_MORE_BUTTON_SRC');
    expect(scope).toContain('FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC');
    expect(scope).toContain('if (await tryBindReferenceFromGalleryTile()) {');
  });
});
