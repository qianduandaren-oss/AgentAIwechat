# Day 116 午练：Durable Evidence Recovery（2026-12-15）

## 范围
沿用 security/audit-log.ts 的 AuditSink 接口和 ProductionRuntimeOptions.auditSink 注入点。已有 SQLite checkpoint 和恢复控制账本不改动；本次只持久化单次合成只读查询的 AuditEvent。代码搜索 AuditSink 未返回匹配，因此不能宣称已穷尽所有历史持久化实现。

## 实现
security/sqlite-audit-sink.ts：使用 node:sqlite DatabaseSync，WAL、busy_timeout、synchronous=FULL；agent_audit_events 表使用递增 seq、唯一 event_id、trace_id 索引、JSON payload。写入只 INSERT，重复 ID 拒绝；读取校验字段及列与 payload 的身份绑定。提供 list、listByTrace、close。仅合成数据实验；不允许真实客户信息或密钥。SQLite 文件访问者仍可修改历史，不能证明来源真实性。

## 集成
demos/day115-e2e-test.ts 保留原七场景，在最后用新的 SQLiteAuditSink 再执行 allowed 查询；读取原审计，关闭连接，重新打开同一文件，按 trace 读取并调用既有 verifyFreshLookup。检查缺失 trace、重复 event ID、其他 trace 隔离和错绑拒绝，确认模型调用仍为 2、handler 仍为 1。原负向夹具保留。
npm run test:day115-e2e 或 npm run test:runtime-integration。实验文件位于 tmp/day116-audit-*.db，已添加窄范围 gitignore；文件保留在测试工作区。仅连接关闭重开，非进程崩溃注入；结果和 policy 仍在内存。

## 实际验证
代码测试版本 71bf1bfbc2583f4f1bb531c06009c6918d85d335 对应 GitHub Actions 49459989553，Build、Runtime contract checks、Production runtime integration checks 已 completed/success；查询时整体仍在运行。集成入口 await import Day115 测试文件，故覆盖新增 reopen 断言；未读取逐条原始日志。后续 .gitignore/文档提交不包含新的运行时代码，未用旧结果声称后续 SHA 已验收。

## 限制与下一步
没有持久化 AgentRunResult、policy 版本、runId/toolCallId、资源版本；未实现完整重启业务恢复、原子外部效果写前协议、可信来源或防篡改。数据库缺失不能证明操作未执行；不得自动重试。AuditSink.list 仍无分页，不适合生产多租户。同步写入可能阻塞事件循环，审计失败发生在 handler 后时不能推断副作用未发生。晚练接续持久化业务证据包与 HOLD。Day109–112 历史工程集成及 Day113 完整七项基线仍待核查；真实 API NOT_RUN，生产 NO_GO。
