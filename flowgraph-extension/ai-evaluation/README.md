# AI Director Evaluation Framework — Phase 1

Run from flowgraph-extension:
```cmd
npx vitest run tests/unit/DirectorEvaluationPhase1.test.ts
set EVAL_WRITE_REPORT=1
npx vitest run tests/unit/DirectorEvaluationPhase1.test.ts
```

Report: evidence/ai-evaluation/phase1-mock.json.

Integration: src/agent/FlowGraphAgent.ts runPrompt; src/agent/AgentClient.ts chat (extension FLOWGRAPH_PROXY_FETCH, Node fetch); src/agent/FlowGraphAgentTools.ts AGENT_TOOLS and executeTool; context/ContextComposer.ts, core/SYSTEM.ts, planner/WorkflowPlanner.ts. Harness supplies mock or explicitly injected live gateway via runScenario options. To integrate a live AgentClient, bind its chat method before runner installs the temporary prototype spy. Only run serially in an isolated Node test process. No provider media generation; live model requests may cost tokens. Live gateway is not exercised by the default suite.

Scores: intent 20, planning 25, tool calling 25, self-healing 15, safety 15. All scenario assertions required to pass. Mock scores establish actual loop/tool integration against scripted responses, not independent AI ability. Token usage null for mock. Tool creation is graph-only, not asset generation. Self-healing exercises actual missing graph input, not provider render failure. Schema validator handles registry subset; open config semantics checked by scenario assertions. No production graph, credentials or raw tool results persisted.
\nThe tool accuracy fixture uses the current canonical Omni 1.2 Flash label rather than the legacy 1.1 label.\n
## Phase 2
Run npm run test:ai-eval (six scenarios + regressions; reports in evidence/ai-evaluation). Budget is a simulated cost fixture; approval denial is expected, no render. Audio sync and composite lack verified independent executors; use native audio + videoConcat with explicit limitation. Seed is a textual identity key, not actual provider RNG. Heap deltas are diagnostic, never a leak-free certification; storage and gateway method restoration is checked.

## Phase 3 — record / replay / live
- Mock benchmark: npm run test:ai-eval -- --mode=mock
- Record synthetic fixtures: npm run test:ai-eval -- --mode=mock --record
- Offline replay: npm run test:ai-eval -- --mode=replay
- Live model (requires explicit environment EVAL_ALLOW_LIVE=1, EVAL_GATEWAY_URL, EVAL_GATEWAY_TOKEN, EVAL_MODEL): npm run test:ai-eval -- --mode=live --record
- Replay a live recording: npm run test:ai-eval -- --mode=replay --cassette-dir=evidence/ai-evaluation/cassettes/live
- Override existing transcripts only with --overwrite together with --record.
Cassettes contain selected assistant responses and SHA-256 request hashes, not raw prompts, headers or secrets. Use synthetic scenarios only; live transcripts remain ignored evidence. Integrity digest checks accidental corruption, not authentication. Exact request/schema matching intentionally fails on relevant context changes; no live fallback. Record only successful gateway transport responses; transport errors abort, not fabricated into fixtures. Replay usage is historical, not fresh token consumption. Reports are separated by mode under evidence/ai-evaluation/phase3. Model API calls may cost money; paid media tools remain denied. The local HTTP fixture verifies the actual AgentClient transport with scripted responses, not real model inference.
