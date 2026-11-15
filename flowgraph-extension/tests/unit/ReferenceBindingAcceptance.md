# Reference binding acceptance — 2026-11-15

Live Studio: 19 nodes, 28 edges. `FLOWGRAPH_SYNC_REFERENCE_MEDIA` returned `ok: true`, exact ordered match for reference nodes 6 and 8; independent composer inspection found two matching non-busy chips. No generation submitted. Node 10 retains its historical failed render status.

Metadata audit against the post-cleanup snapshot: all seven media IDs, project IDs, types and MIME types unchanged. Nodes 6 and 8 changed previewUrl and measured.height; node 12 changed position.x/y only; nodes 14, 16, 18 and 20 unchanged. No historical content SHA-256 available; byte integrity not verified. Raw URLs and identifiers intentionally omitted.

Regression: ReferenceMediaIdentity 3/3, FailClosedMediaBinding 12/12, WorkflowReconciler 7/7; TypeScript typecheck passed. Production build and extension reload passed. Source-level binding assertions updated to reflect atomic selection; live browser evidence is separate.
