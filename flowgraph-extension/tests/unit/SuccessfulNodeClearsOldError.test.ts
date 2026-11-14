import { describe, expect, it } from 'vitest';
import { migrateSavedWorkflow, WORKFLOW_SCHEMA_VERSION } from '../../src/ui/studio/workflowPersistence';

describe('completed node clears historical provider error metadata', () => {
  it('removes stale HTTP 400 error from completed T2I without dropping media receipt', () => {
    const receipt = { signature: 'exact', outputs: { image: {
      type: 'image', value: { mediaId: 'verified-id', projectId: 'p', provider: 'GOOGLE_FLOW', type: 'IMAGE' },
    } } };
    const migrated = migrateSavedWorkflow({
      schemaVersion: WORKFLOW_SCHEMA_VERSION, name:'Existing project',
      savedAt:'2026-11-13', edges:[], nodes:[{ id:'t2i',data:{
        kind:'t2i',status:'success', errorMessage:'Flow batch RPC ogiZ0b returned HTTP 400.',
        errorCode:'BATCH_HTTP_ERROR',errorRetryable:false,diagnosticId:'old',
        result:{ type:'image',mediaId:'verified-id',previewUrl:'' },
        runReceipt:receipt,
      } }],
    });
    expect(migrated?.nodes[0].data.status).toBe('success');
    expect(migrated?.nodes[0].data.errorMessage).toBeUndefined();
    expect(migrated?.nodes[0].data.errorCode).toBeUndefined();
    expect(migrated?.nodes[0].data.runReceipt).toEqual(receipt);
    expect(migrated?.nodes[0].data.result?.mediaId).toBe('verified-id');
  });
});
