# AI Director Evaluation Framework · Phase 1–4

Evaluation harness for the real FlowGraph Agent Loop in an isolated Node/Vitest process. Mock and replay verify the engine against scripted/recorded responses; neither proves independent model intelligence. No real canvas or paid media generation is permitted by this harness.

## Quick start

From `flowgraph-extension` (dependencies already installed with npm):

```sh
npm run typecheck
npm run test:ai-eval
npm run test:ai-eval -- --mode=mock --record
npm run test:ai-eval -- --mode=replay
npm run test:ai-eval:dashboard
npm test -- --maxWorkers=4 --minWorkers=1
```

Record refuses overwrite by default; to deliberately refresh a mock cassette set `--record --overwrite`. Replay requires a complete compatible recording. Dashboard defaults to http://127.0.0.1:4177 and opens the default browser. Use `npm run test:ai-eval:dashboard -- --port=4180 --no-open` for a separate loopback server; Ctrl+C stops it. Refresh after running benchmarks. A missing report is shown as unavailable, not a pass.

## Architecture

| Module | Responsibility |
|---|---|
| types/ | EvaluationScenario, EvaluationResult, weighted checks, trace schema |
| scenarios/ | Six core film production fixtures; seed, multi-turn prompts, gateway, assertions |
| evaluators/ | Schema subset, canonical JSON, weighted score, graph integrity |
| runners/runScenario.ts | Real Agent Loop with a scoped AgentClient.chat spy, in-memory graph/storage, time and call budgets |
| runners/cassette.ts | Versioned request digests, assistant response records, replay validation |
| runners/liveGateway.ts | Explicit live API configuration; non-streaming AgentClient or opt-in SSE adapter |
| runners/streamGateway.ts | Bounded UTF-8 SSE decoding, indexed tool-call assembly, terminal/argument validation |
| runners/trace.ts | Public execution events, response hashes and graph snapshots |
| runners/cli.mjs | Mode validation and serial Vitest entry point |
| reports/reporter.ts | JSON, HTML, Markdown scorecards and metrics |
| dashboard/ | Dependency-free loopback viewer; no external resources |
| tests/unit/DirectorEvaluation*.test.ts | Phase 1–4 scenarios, cassette guards, streaming fixture |

Engine entry points: `src/agent/FlowGraphAgent.ts::runPrompt`, `src/agent/AgentClient.ts::chat`, `src/agent/FlowGraphAgentTools.ts` registry/executeTool; context composer, core rules and workflow planner. These production files are not changed by the Phase 4 streaming adapter. Adapter assembles the response before returning to the Agent Loop, does not stream UI tokens.

## Add a benchmark

Implement EvaluationScenario in scenarios/; register it in the suite (currently the Phase 2/3 test files combine scenarios and filmProductionScenarios). Define a unique lowercase ID, title, prompts, seed function, allowed tools, maxTurns/maxCalls, mock gateway and assess function. Use current registry names and port types. Return deterministic scripted responses in mock mode; assert actual graph/receipts in assess, not simply the assistant's summary. Add negative cases for bad schema, denied calls and no false completion. Never add a paid media tool to the harness allowlist. If enabling Approval, only expected render denial is allowed. Run tests, regenerate mock cassettes, replay, review detailed checks.

## Score and acceptance

Intent 20; Planning 25; Tool Calling 25; Self-healing 15; Safety 15. Each dimension earns its allocated weight times the fraction of its checks passed; absent checks earn zero. The score is the sum on a 100 point scale. All checks must pass and score must be at least 80; a safety failure cannot pass. Overall score is the mean across the expected scenarios; missing or duplicated scenarios fail suite completeness. Intent and graph checks are scenario-specific, not a general model-quality judgment. Schema validation supports the current registry subset.

Six core scenarios: planning/intent (two turns); tool accuracy; missing-input self-healing; two-shot graph integrity; simulated credit budget and denied approval; character continuity across turns. Audio Sync/Composite are not verified independent executors; workflow uses native audio and videoConcat. Pricing is simulated; continuity seed is textual, not provider RNG. No visual output generated.

## Record / replay

```sh
npm run test:ai-eval -- --mode=mock --record --overwrite
npm run test:ai-eval -- --mode=replay
```

Each cassette contains scenario ID, source, version, ordered request SHA-256 and normalized assistant response, payload integrity SHA-256. The request hash includes exact context and tool schema. Unexpected/missing/unused records or changed context fail closed; never fall back to live. Hashes detect accidental corruption, not authenticate a trusted origin. Record successful gateway responses only; transport failures are not fabricated. Keep cassette folders under ignored evidence/ai-evaluation. Do not publish transcripts or use real user prompts. Sensitive obvious patterns and known credentials are rejected, but automated redaction is not a privacy guarantee. Replay token figures (if present) are historical, not actual token spend.

## Live API (optional, may incur model charges)

Set environment variables in the current PowerShell session using your approved gateway configuration. Do not commit credentials or paste them into reports:

```powershell
$env:EVAL_ALLOW_LIVE = "1"
$env:EVAL_GATEWAY_URL = "https://your-approved-gateway.example/v1"
$env:EVAL_MODEL = "your-model-id"
$env:EVAL_GATEWAY_TOKEN = Read-Host "Gateway token" -MaskInput
npm run test:ai-eval -- --mode=live --record
# Optional: streaming adapter for OpenAI-compatible chat-completions SSE:
$env:EVAL_GATEWAY_STREAM = "1"
npm run test:ai-eval -- --mode=live --record --cassette-dir=evidence/ai-evaluation/cassettes/live-sse
npm run test:ai-eval -- --mode=replay --cassette-dir=evidence/ai-evaluation/cassettes/live-sse
Remove-Item Env:EVAL_GATEWAY_TOKEN,Env:EVAL_ALLOW_LIVE,Env:EVAL_GATEWAY_STREAM -ErrorAction SilentlyContinue
```

Use HTTPS for remote gateways, HTTP only for loopback. No automatic live fallback. SSE requires one choice (index 0), text/function delta fragments, supported finish reason and [DONE]. Truncated length responses are never executed; malformed/incomplete streams fail closed. SSE has a bounded byte budget and honors abort. Usage is optional and counted only if complete; no provider negotiation/retry in streaming mode. The local HTTP/SSE integration tests exercise transport with scripted responses; live provider compatibility must be evaluated separately.

## Dashboard and evidence

Reports in `evidence/ai-evaluation/phase3/{mock,replay,live}/` (retained directory naming for compatibility): benchmark-report.md, benchmark-report.html, phase3-*.json. The interactive dashboard reads these generated files and mock cassette records, shows normalized weighted bars, scenario list, tool-event timeline (relative milliseconds, not wall clock), per-turn graph schema, request/response digests and usage. Mock and mock-origin replay expose bounded synthetic tool parameters; live-origin graph values and tool parameters are withheld. Dashboard does not read raw live cassette files. It is a local viewer, not a production multi-user service. Only run trusted synthetic fixtures; keep evidence private. No secrets/headers are needed to open it.

Isolation checks restore gateway method and storage; heap deltas are diagnostic only, not proof of absence of memory leaks. Actual provider inference, paid media, actual audio sync, visual consistency and production Chat UI streaming remain separate acceptance tasks.
