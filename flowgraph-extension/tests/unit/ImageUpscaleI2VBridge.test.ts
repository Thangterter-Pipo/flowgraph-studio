import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageToVideoExecutor, resolveFlowUpscaleInput } from '../../src/runtime/executors/ImageToVideoExecutor';
import { mediaRefFromPayload, textValue } from '../../src/runtime/RuntimeValue';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

vi.mock('../../src/runtime/image/ImageArtifactStore', () => ({
  isImageArtifact: (id: string) => id.startsWith('image-idb:'),
  loadImageArtifact: vi.fn(async () => new Blob(['verified-image'], { type: 'image/jpeg' })),
  linkedFlowImageArtifact: vi.fn(async () => undefined),
  linkFlowImageArtifact: vi.fn(async () => undefined),
}));
import { linkedFlowImageArtifact, linkFlowImageArtifact, loadImageArtifact } from '../../src/runtime/image/ImageArtifactStore';

const project = '9952965e-0f72-465c-be42-1bdf0a383bb7';
const artifact = 'image-idb:750d88dc-c903-4558-b72f-419dc689e3a8';
const verifiedId = '35410e62-92d6-42aa-a244-2caa9bbad86d';
const context = (prompt='Pan right into the skyline', imageId=artifact): NodeExecutionContext => ({
  runId:'test-run', nodeId:'i2v-node', config:{model:'Omni 1.2 Flash'},
  inputs:{image:mediaRefFromPayload({type:'IMAGE',mediaId:imageId,projectId:project}),prompt:textValue(prompt)},
  context:{activeProject:{projectId:project},qualityMode:'DRAFT',throwIfAborted:vi.fn()} as any,
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(linkedFlowImageArtifact).mockResolvedValue(undefined);
  vi.mocked(loadImageArtifact).mockResolvedValue(new Blob(['verified-image'],{type:'image/jpeg'}));
  vi.stubGlobal('FileReader', class {
    result: string | null = null;
    onload?: () => void;
    onerror?: () => void;
    readAsDataURL() { this.result='data:image/jpeg;base64,'+btoa('verified-image'); queueMicrotask(()=>this.onload?.()); }
  });
});
describe('Image Upscale → Image to Video verified provider handoff', () => {
  it('accepts local IMAGE media at validation, defers upload to execution', () => {
    const adapter={uploadImage:vi.fn(),generate:vi.fn()} as any;
    expect(new ImageToVideoExecutor({adapter}).validate(context()).valid).toBe(true);
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });
  it('uploads the local artifact once and persists a verified Flow IMAGE id', async () => {
    const adapter={uploadImage:vi.fn().mockResolvedValue({type:'IMAGE',mediaId:verifiedId,projectId:project})};
    const id=await resolveFlowUpscaleInput(adapter as any, artifact,project,context());
    expect(id).toBe(verifiedId);
    expect(adapter.uploadImage).toHaveBeenCalledTimes(1);
    expect(adapter.uploadImage.mock.calls[0][0]).toMatchObject({projectId:project,mimeType:'image/jpeg'});
    expect(linkFlowImageArtifact).toHaveBeenCalledWith(artifact,project,verifiedId);
  });
  it('reuses persisted provider media without reupload', async () => {
    vi.mocked(linkedFlowImageArtifact).mockResolvedValue(verifiedId);
    const adapter={uploadImage:vi.fn()};
    expect(await resolveFlowUpscaleInput(adapter as any,artifact,project,context())).toBe(verifiedId);
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });
  it('rejects mismatched provider project without saving a link', async () => {
    const adapter={uploadImage:vi.fn().mockResolvedValue({type:'IMAGE',mediaId:verifiedId,projectId:'another-project'})};
    await expect(resolveFlowUpscaleInput(adapter as any,artifact,project,context())).rejects.toThrow(/did not confirm an IMAGE/);
    expect(linkFlowImageArtifact).not.toHaveBeenCalled();
  });
  it('does not submit an image if prompt is missing', async () => {
    const adapter={uploadImage:vi.fn(),generate:vi.fn()} as any;
    await expect(new ImageToVideoExecutor({adapter}).execute(context(''))).rejects.toThrow(/no prompt/);
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });
  it('returns a valid provider media id to generate startImage', async () => {
    const adapter={uploadImage:vi.fn().mockResolvedValue({type:'IMAGE',mediaId:verifiedId,projectId:project}),generate:vi.fn().mockResolvedValue({type:'VIDEO',mediaId:'88888888-8888-4888-8888-888888888888',projectId:project,completedViaUi:true})} as any;
    await new ImageToVideoExecutor({adapter}).execute(context());
    expect(adapter.generate).toHaveBeenCalledWith(expect.objectContaining({startImage:{mediaId:verifiedId}}),expect.anything());
  });
});
