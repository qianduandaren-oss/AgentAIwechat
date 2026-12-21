# Day 116 早课：Persistent Runtime — 持久化状态与证据恢复（2026-12-15）

## 基线
审计版本 cc2a4d01539389d4cac716c49a1cf5efc41d63df。Day 115 的 verifyFreshLookup 只处理可信进程内单次查询证据。ProductionAgentRuntime 默认 InMemoryAuditSink，并持有 IdempotencyStore；当前入口未见 CheckpointStore 注入。AgentRunCheckpoint 只含 runId/version/step/boundary/toolExecutions 等控制信息，不含完整消息、业务策略、资源版本或审计快照。不能仅靠 checkpoint 恢复完整业务验收。

## 复用已有组件
- checkpoint.ts：控制状态与 toolCallId、idempotencyKey、outcome。
- transactional-checkpoint-store.ts + sqlite-checkpoint-database.ts：原子 insertIfAbsent/updateIfVersion；CAS 保护状态推进，不保护远程副作用。
- checkpoint-recovery-coordinator.ts：加载、准备、提交、冲突重读；RecoveryEventSink 是 best-effort，不是强制审计账本。
- recovery-external-effect-ledger.ts：恢复命令的 intent、epoch、claim、UNKNOWN、receipt；同 SQLite sink 实验不代表真实远端。
- recovery-external-effect-reconciliation.ts：只读建议，必须由可信查询与新授权支持；不自动重发。
- security/audit-log.ts：AuditSink 可注入；默认内存存储；AuditEvent 仍缺 runId/toolCallId。

## 业务证据恢复契约（设计，未实现）
以 Day 115 的单次只读查询为最小范围，后续核查是否已有持久化 AuditSink，复用或补齐；同一 run/trace 的结果、可信审计与政策版本必须可关联。仅能持久化允许的合成数据，不保存真实秘密。证据缺失、错绑、重复、未授权或未知一律 HOLD；持久化不等于真实性证明，不赋予执行或发布授权。不能将恢复控制命令的 Effect Ledger 当作任意业务工具的通用账本。

## 崩溃矩阵
- intent 之前：不能从缺失记录推导未发送，必须由完整写前协议证明。
- intent/started 之后但回执未知：先查询和核对，不自动重放。
- 同文件模拟 sink 已写入而 ACK 丢失：查可信本地 receipt，保留单次效果。
- 远端最终未应用且保证无迟到提交、具备下游幂等或 fencing：仅候选新授权与 claim。
- checkpoint CAS 冲突：重读最新版本，不盲目执行旧计划。
- completed 但业务审计丢失：不接受业务成功。

## 已有验证
GitHub Actions 49260512346 的 runtime-tests 已最终 success（对应 Day 115 修复版本 e335a51b75f26f056d443c8201a2cea75852d66c）；步骤含 Build、SQLite checkpoint restart and CAS、SQLite crash recovery integration、Day 70 effect ledger 和 remote UNKNOWN reconciliation。未取得完整七项 Day 113 基线，未在本次运行执行测试；生产 NO_GO。

## 今日计划
午练：复用现有 AuditSink 接口，审计持久化实现及重启后同 trace 的证据恢复；测试缺失/重复/错绑；不自动重新执行工具。
晚练：将恢复后的证据与既有 verifyFreshLookup 连接，验证失去结果、错绑版本和未知副作用时的 HOLD；继续保持恢复建议与真实执行授权隔离。
Day 109–112 历史集成缺口仍待核查，不覆盖现有 Recovery。
