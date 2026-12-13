# Day 114 午练｜Provider Adapter（2026-12-13）

## Integration
- Reuse src/llm/types.ts, client.ts, response-parser.ts and observability/token-usage.ts.
- src/llm/providers/openai-text-provider.ts (blob 9d3dc8d3c2989067c51709a957ed73d410a3fb52) implements a deliberately restricted non-streaming OpenAI Chat Completions adapter; caller injects transport. Only agent_finalize with ordinary system/user/assistant messages, no tools (even []), schema, context or tool history. Up to 16 messages and 4096 UTF-16 code units, output cap 1–256 tokens. Fixed HTTPS endpoint, redirects rejected, store:false; not a data retention guarantee.
- TextProviderError carries stable code and optional HTTP status; no raw upstream error or secret in messages. No adapter retry. Existing runtime uses message regex and does not yet reliably classify these typed errors (e.g. SERVER); do not activate in factory or runtime until retry/fallback and per-attempt accounting are reconciled.
- Strict success: one choice, stop, nonempty assistant text, no refusal/tools, valid id/model; malformed JSON and inconsistent usage rejected. Missing usage remains unknown at adapter boundary; existing resolveTokenUsage may estimate, never interpret estimate as confirmed charge. Cancellation cooperative, not proof of remote stop/refund.
- No actual credentials, live requests or model pricing configured. Default factory remains mock. No paid smoke test until separately bounded attempts, trusted pricing, timeout and synthetic input are available.

## Verification
Run npm run test:provider-adapter (build then dist/demos/day114-provider-test.js).
Actual isolated cloud test: Node v22.16.0 / TypeScript 5.8.3, ES2022/Bundler/DOM strict compilation of six source files; all six Git blob hashes matched connector-read/updated content. Output: Day 114 text provider fixtures passed.
Test blob 8cefd90558ac3244275fb5ec3a3a3dc0f75e0f68; test extension commit c07d49fe95e8afe76b9f25e58b0c22fc31404e46; script commit 0a4e53fa3949ccd0406c29aada14d41f6b3b57b9.
Fixtures cover request mapping, parser/usage integration, unsupported inputs before transport, 401/403/429/503, no hidden retries, bad JSON/shape, refusal, truncation, tool call, invalid/absent usage, cancellation before/during transport, sanitized network errors.
Full repository build and Day 113 seven-check baseline: not run in this isolated test. Real model smoke/E2E: NOT_RUN. Production: NO_GO.
