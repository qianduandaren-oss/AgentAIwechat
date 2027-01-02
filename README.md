# Agent AI 工程师 · Day 1–94 TypeScript 实战项目

## Week 17 / Day 113：工程基线与回归门禁（2026-12-12）

- [基线采集、回归门禁与验证说明](docs/day113-regression-gate.md)：`npm run test:baseline`、`npm run baseline && npm run baseline:gate`。新增 Node.js 脚本为独立检查层，复用现有 npm scripts，不替换原有 Runtime 或发布治理。
- 夹具测试在云端 Node.js 22 通过；真实仓库编译及七项基线检查未执行，生产仍 NO_GO。以下历史进度标记原样保留，不代表当前工程验收状态。

这是 Agent AI 工程师学习过程里的持续演进代码仓库。

项目不是每天新建一个孤立 Demo，而是围绕同一套 TypeScript Agent Runtime 不断往生产级方向补能力：从最早的 LLM 调用、Tool Calling、Planner、Multi-Agent，到后面的 Evaluation、Tracing、Budget、安全、可靠性、优雅停机、Cancellation，以及现在的 Durable Execution / Recovery。

当前课程进度：**Day 94 晚练（Week 14）**（2026-11-23）。当前 Recovery 仍是候选架构，正式发布 NO_GO。

## Week 14 / Day 94 晚练：Gateway 验签 × 证据链联合发布阻断

- [Day 94 晚练：签名 Gateway 也不能越过发布证据缺口](docs/day94-evening-gateway-release-evidence-boundary.md)：新增 `reviewDay94GatewayReleaseBoundary()`，复用 Day 94 早/午 Gateway 合同及 Day 93 Audit/Freeze/Inventory/Host/Consumer 审查，汇总可解释 blocker；Gateway 验签和 Peer 夹具匹配，也不能代替 OS/FD 和 ACK 受信来源。
- `npm run test:recovery-writer-audit-gateway-release-boundary`：真实临时 Ed25519、两份 SQLite、28 份合成 PASS + 自称认证 ACK；验证旧 head 重新签名、相同序号事件分叉、Peer 冒充、错误签名及生产意图直接拒绝。**始终 HOLD/NO_GO**，未接入真实外部审计或发布授权 API。

## Week 14 / Day 94 午练：Peer / 公钥 pin 与最低审计水位

- [Day 94 午练：Gateway 预配置 Peer 和水位](docs/day94-noon-gateway-pinned-watermark.md)：新增 `reviewDay94PinnedGatewayWatermark()`，将服务端实验 TrustPolicy/Peer 观察与远端声明分离，复用早课验签；重新签名的低 sequence、相同 sequence 异 eventHash、错误 Peer/公钥/策略全部 HOLD。
- `npm run test:recovery-writer-audit-gateway-pinned-watermark`；实验布尔字段 `transportAuthenticated` 不等于生产 mTLS，任何签名/水位候选一致也不放行。

## Week 14 / Day 94 早课：签名网关合同与最新高水位区分

- [Day 94 早课：Audit Gateway Challenge 与 Ed25519](docs/day94-morning-authenticated-audit-gateway-contract.md)：新增 `reviewDay94AuditGatewayCandidate()`，绑定 release/attempt、随机 Challenge、时效与签名字节；区分签名完整性、受信公钥身份和真正不可回滚的最新头。
- `npm run test:recovery-writer-audit-gateway-contract`：实验密钥生成与负向验签；没有真实 PKI/IAM、审计服务身份或最新头认证，**NO_GO**。

## Week 14 / Day 93 晚练：审计水位 × 冻结清单 × 发布证据联合阻断

- [Day 93 晚练：同域双库回滚仍不可信](docs/day93-evening-audit-release-boundary.md)：新增 `reviewDay93AuditReleaseBoundary()`，串联 Day 92 冻结证据与 Day 93 单调检查点；输出统一 blocker 列表，覆盖单库回滚可见、两个夹具库一起回滚看似一致、revision 漂移、篡改/断连与生产发布拒绝。
- `npm run test:recovery-writer-inventory-audit-release-boundary`：只使用临时 SQLite，演示**同时恢复两个同权限数据库及旧 pin 仍可能伪装一致**。来源未认证、旧 FD、真实 Host/Consumer 均未验收，始终 **HOLD / NO_GO**。

## Week 14 / Day 93 午练：独立文件 SQLite 审计水位的追加与 CAS

- [Day 93 午练：持久检查点 / 双连接 CAS](docs/day93-noon-isolated-audit-checkpoint-cas.md)：新增 `SQLiteDay93AuditCheckpointStore`，实现按发布 attempt 追加 frozen→invalidated 两步事件、事件哈希链完整性检查、预期 sequence+eventHash CAS、精准重放和受限 SQLite trigger。
- `npm run test:recovery-writer-inventory-audit-checkpoint-cas` 在不同文件的临时 SQLite 上验证连接争用、恢复、直接 SQL 回滚和恶意篡改后的 HOLD。**同一 OS 身份可同时修改两库，仍非受信外部锚点，生产 NO_GO。**

## Week 14 / Day 93 早课：独立审计锚点与单调水位的信任边界

- [Day 93 早课：Monotonic Audit Anchor](docs/day93-morning-monotonic-audit-anchor.md)：承接 Day 92 不可变 SQLite Freeze/CAS 的回滚反例，新增只读 `reviewDay93AuditAnchorCandidate()`，比对候选外部水位和本地冻结的版本、摘要、状态、attempt 与时效；回滚、错绑、断连全部 HOLD。
- `npm run test:recovery-writer-inventory-audit-anchor` 在一次性 SQLite 上复现作废后 SQL 回滚，并展示“SQLite + 不可信锚点一起回滚”仍可能伪装一致。当前读接口未接入受信服务端或独立不可回滚日志，**生产 NO_GO**。

## Week 14 / Day 92：库存冻结与回滚边界

- [早课](docs/day92-morning-authenticated-inventory-freeze.md)规范化 Manifest/SHA-256；[午练](docs/day92-noon-durable-inventory-freeze-cas.md)实现同一 attempt SQLite BEGIN IMMEDIATE/CAS 不可变冻结；[晚练](docs/day92-evening-freeze-evidence-release-boundary.md)展示旧 SQL 绕过和回滚参照值的危险反例。均非受信生产证据，**NO_GO**。

## Week 13 / Day 91 晚练：三类证据断链复盘与阶段 Checkpoint

- [晚练：Inventory、Host Collector、Consumer ACK 连续证据链](docs/day91-evening-evidence-chain-and-checkpoint.md)：组合 Day 90 发布阻断与 Day 91 Inventory Adapter，检查 28 格合成 PASS、清单漂移、ACK 错绑/过期/原始入口、旧 FD 和危险回滚。来源字段齐全也不能替代可信身份和真实 OS 事实，所有结果 HOLD。
- [Week 13 / Day 85–91 阶段 Checkpoint](docs/checkpoints/week13-day91.md)；`npm run test:recovery-writer-evidence-chain`。生产 **NO_GO**。

## Week 13 / Day 91 午练：只读 Inventory Adapter 和版本/目标漂移

- [Day 91 午练：部署 Inventory Adapter 失败关闭合同](docs/day91-noon-deployment-inventory-adapter.md)：给 Day 91 早课的 30 项受信来源计划增加只读 Adapter 接口、snapshotId/revision 锚点、有效期和 host/namespace 全集检查。未接入、过期、增减主机、版本变化、跨 attempt 均 HOLD。
- `npm run test:recovery-writer-deployment-inventory`：内存适配器负向回归，匹配候选也 `authenticatedEvidenceCount=0` 和 `publishAuthorized=false`。不是生产控制面认证或真实部署清单证据，**NO_GO**。

## Week 13 / Day 91 早课：三类发布证据来源与受信边界

- [Day 91 早课：受信 Inventory、签名采集和 Consumer ACK 的来源合同](docs/day91-morning-cutover-provenance-contract.md)：承接 Day 90 的 28 格 UNKNOWN 和发布阻断登记，增加 1 份部署清单、28 项独立主机事实、1 项 Consumer ACK 的 30 项来源任务。`claimedSource` 只是候选数据的字符串，永远不能作为已认证身份；缺控制面真实清单、OS Ed25519/Challenge 链、Consumer ACK 或外部审计锚点继续 HOLD。
- `npm run test:recovery-writer-cutover-provenance`：验证来源矩阵、跨 attempt/namespace、伪造 controller 标签、重复/缺失主机的 fail-closed 边界。仍属只读合同，不执行生产采集或授权，**NO_GO**。

## Week 13 / Day 90 晚练：发布阻断登记与旧 FD/危险回滚反例

- [Day 90 晚练：两阶段覆盖与发布阻断登记](docs/day90-evening-release-blocker-register.md)：把 Day 90 早课的 28 格覆盖检查、午练 28 项 UNKNOWN、Day 89 旧 FD 与回滚反例连接成一个只读 `NO_GO` 决策。即使传入 28 份伪造的完整 PASS 收据，也不会给出生产授权。
- `npm run test:recovery-writer-release-blockers`：检查缺主机、错绑定、重复、伪造观察者、时间逆序及真实证据链缺口；`publishAuthorized=false`。这不是 OS 安全证明，不能替代可信主机全集、Ed25519/Challenge、ACK 和外部审计。

## Week 13 / Day 90 午练：一次性 Linux 信号映射到 UNKNOWN 矩阵

- [Day 90 午练：真实 /proc 与双 UID 局部实验关联](docs/day90-noon-cutover-local-evidence.md)：实际夹具信号不转成独立主机的 PASS；两主机、两阶段、七项检查共 28 个 UNKNOWN。
- `npm run test:recovery-writer-cutover-local-evidence`：Linux /proc 验证，隔离 CI 中可设置 `DAY90_ENABLE_DAC_LAB=1` 验证双 UID 拒写；生产 NO_GO。

## Week 13 / Day 90 早课：两阶段/多主机发布证据覆盖率编排

- [Day 90 早课：按主机、namespace 和时序编排证据](docs/day90-morning-cutover-evidence-coverage.md)：继承 Day 86 七项检查与 Day 89 的旧 FD/回滚反例。预先冻结部署、发布、切换尝试和主机范围，分别要求 preflight、cutover 两轮独立采样；任何缺主机、缺检查、错绑、陈旧或时间逆序均 HOLD。
- `npm run test:recovery-writer-cutover-coverage`：验证两主机 28 条合成收据的覆盖与负向回归。本模块**只审核元数据覆盖与时间顺序，不验签、不证明 OS 权限**；合成完整也只能进入隔离证明链，始终 `publishAuthorized=false`，生产 **NO_GO**。

## Week 13 / Day 89 晚练：旧可写 FD 与回滚权限恢复的负向验收

- [Day 89 晚练：旧 FD / 权限回滚反例](docs/day89-evening-control-handoff-negative-lab.md)：复用控制面 UID 65021 和 Worker UID 65022 的一次性 Linux 夹具，先拒绝新打开 DB/WAL/SHM 和目录创建，再验证**旧 FD 仍可写入故意可损坏的 SQLite 快照**；之后模拟危险回滚恢复四项可写能力，再恢复拒写。
- **补修 Day 89 午练 CI**：最初测试失败源于 root 启动的子进程无法穿过 GitHub checkout 目录读取脚本，现将只读子脚本复制至一次性 /tmp 目录，避免将权限错误当成数据库拒写成功。
- `npm run test:recovery-writer-control-handoff-negative`：只在隔离 Linux CI/VM 运行；实验结果表示**发现两条旁路反例**，绝非发布通过。真实部署旧 PID/starttime、旧 FD 全量排空、挂载/回滚、独立证据与 ACK 仍待证明，生产 **NO_GO**。

## Week 13 / Day 89 午练：独立 Linux UID 下控制面 SQLite 拒写

- [Day 89 午练：控制面/Worker OS 拒写实验](docs/day89-noon-control-plane-os-isolation.md)：在一次性 Linux `/tmp` 夹具中用 `setpriv` 运行不同 UID 的真实子进程，Controller 建立 SQLite/WAL/SHM，Worker 尝试打开这三者以及在目录内创建文件均须被内核以 EACCES 拒绝。
- `npm run test:recovery-writer-control-os-isolation`：仅用于临时 Linux CI/VM，需要非交互 sudo 和 setpriv；真实检查了**新打开操作**，不证明旧 FD 排空、容器挂载/回滚、生产部署或 Consumer ACK。旧实验 API 未移除；生产 **NO_GO**。

## Week 13 / Day 89 早课：控制面进程隔离与遗留入口库存

- [Day 89 早课：控制面/Worker 进程和 OS 身份隔离](docs/day89-morning-control-process-isolation.md)：从 Day 88 已证明的旧管理 API 旁路出发，明确独立控制面应独占 Challenge SQLite/WAL/SHM 与目录写权限；`verifyAndConsume()` 也是写操作，不能继续让 Worker 持有控制库连接。
- `npm run test:recovery-writer-legacy-control-surface`：列出 Demo 遗留直调并拒绝 Runtime 新增显式旧方法调用。这只是**启发式迁移库存**，不是 OS 隔离或完整的 SQL/动态调用分析；当前旧方法仍公开，生产 **NO_GO**。

## Week 13 / Day 88 早课：Challenge 控制面鉴权与审计意图

- [Day 88 早课：控制面授权合同](docs/day88-morning-collector-control-plane-admission.md)：在 Day 87 持久 Challenge/Ed25519 基础上引入 `reviewCollectorControlPlaneCommand()`，按已验证入站身份、部署/发布范围、角色与操作 ACL 审查密钥预置、Challenge 签发和撤销命令；拒绝 Worker 或 Collector 执行管理操作。
- `npm run test:recovery-writer-control-plane-admission`：隔离候选合同负向回归；返回审计意图对象但未写入不可篡改日志，也未让 Challenge Store 强制走此审查。可信 mTLS 适配、强制入口、OS 写隔离和生产权限证据未建立，`publishAuthorized=false`，生产 **NO_GO**。

## Week 13 / Day 87 午练：把真实 procfs 证据字节与签名合同接起来

- [Day 87 午练：签名的 Linux /proc FD 实验](docs/day87-noon-signed-procfs-artifact.md)：Day 86 临时子进程探针现在导出真实读取的 /proc stat 和 fdinfo 原文，Day 87 使用临时 Ed25519 密钥绑定原始字节摘要、主机/挂载命名空间、releaseId 与 challenge。
- `npm run test:recovery-writer-signed-host-fd-probe`：运行真实 Linux /proc 实验，再调用已有 `reviewSignedWriterCollectorArtifact()` 验证正例和篡改、错绑、错误公钥等负向用例；明确演示**同一签名报告可再次通过**，未实现一次性 challenge 消费。临时密钥不入库。
- 采集身份和 pinned public key 均由本地测试自己产生，非生产控制面；只测试临时进程，七项生产发布证据依然未完成，**NO_GO**。

## Week 13 / Day 87 早课：Ed25519 采集器签名与发布对象绑定

- [Day 87 早课：受信采集者与原始证据字节](docs/day87-morning-collector-attestation.md)：新增 Ed25519 纯验证合同，固定 release、host、namespace、挑战与原始摘要；`npm run test:recovery-writer-collector-attestation` 验证错签和上下文错绑。
- 无真实控制面、公钥签发或 nonce 原子消费，`publishAuthorized=false`，生产 **NO_GO**。

## Week 13 / Day 86 晚练：混合版本 / 回滚复活 / 过期证据切换审查

- [Fail-Closed 发布切换审查](docs/day86-evening-release-cutover-review.md)：新增 `reviewWriterCutoverRehearsal()`，在早课七项证据合同之上，要求新鲜且完整的实例清单、唯一 Trust-Bound 可写 Writer、旧 Writer 停止、原始 ACK 入口关闭与不会恢复旧镜像/挂载/无水位构造的回滚清单。
- `npm run test:recovery-writer-release-cutover`：旧实例混入、第二可写 Writer、过期证据、错误发布 ID、回滚旧挂载/ACK/无围栏构造全部 HOLD；合成全绿只返回 `ready_for_isolated_cutover_rehearsal` 与 `publishAuthorized=false`。**无真实部署平台认证或生产权限证据，生产 NO_GO**。

## Week 13 / Day 86 午练：Linux /proc 旧进程 FD 独立采集实验

- [Linux 进程与 FD 证据采集](docs/day86-noon-host-fd-probe.md)：一次性父子进程 + SQLite WAL 实验，观察真实 /proc/<pid>/fdinfo 中可写 FD，然后关闭并核对 PID/starttime；只认被观察到的两项事实，其余五项保持 UNKNOWN。
- npm run test:recovery-writer-host-fd-probe：内核进程/FD 观测、Day 86 早课合同联动、最终 HOLD。父进程未经过主机控制面认证，不采集真实部署/旧 UID/mount/rollback/ACK；生产 **NO_GO**。

## Week 13 / Day 86 早课：部署证明来自独立观察者

- [部署证据结构化合同](docs/day86-morning-writer-release-evidence.md)：Day 85 的单 Writer Factory 和 WAL/SHM 权限反例之后，继续定义旧进程、旧可写 FD、挂载拒绝、回滚防恢复等七项独立证据。新增 `reviewWriterReleaseEvidence()` 只审查元数据完整性，不鉴定 OS 事实、证据签名或生产采集器。
- `npm run test:recovery-writer-release-evidence`：验证错绑、陈旧、自报、缺项和失败项一律 HOLD。合成完整证据只进入隔离探针阶段，`publishAuthorized=false`，生产 **NO_GO**。

## Week 13 / Day 85 晚练：唯一创建入口扫描和 SQLite/WAL/SHM 权限反例

- [Writer Release Boundary 负向验收](docs/day85-evening-writer-release-boundary.md)：保持午练严格隔离 Factory 不变，新增 Runtime 构造调用点扫描与真实 Linux 独立 UID 对 DB、WAL、SHM、目录的权限验证；故意回滚权限，证实旧进程新打开权限会复活。
- `npm run test:recovery-writer-entrypoint-audit` 为启发式扫描，不构成不可绕过保证；`npm run test:recovery-writer-wal-shm-os-lab` 仅操作一次性 `/tmp` SQLite 夹具。Day 80 旧 FD 反例仍成立，生产 OS/容器隔离、真实 ACK 未验收，**NO_GO**。

## Week 13 / Day 85 午练：严格隔离 Writer Factory 与同库水位启动校验

- [严格隔离候选 Factory](docs/day85-noon-trust-bound-writer-factory.md)：新增 `createIsolatedTrustBoundRecoveryWriter()`，内部复用 Day 83 已认证 Bootstrap + Day 85 早课审查；只能从通过验证的活动水位创建 Writer。
- `SQLiteFencedOutboxDelivery.assertTrustBoundForIsolatedStartup()` 用创建出的 Writer 自身 SQLite 连接和事务核对同库水位；不匹配立即关闭连接并 HOLD，不向调用方暴露 Writer。
- `npm run test:recovery-writer-trust-bound-factory` 覆盖无锚、错误 DB、旧版、离线/损坏 Source、当前 Claim/ACK/Rotate 及重启。保留历史无水位构造以兼容测试，**仍可被直接调用且可直接 SQL 绕过；发布 NO_GO**。

## Week 13 / Day 85 早课：生产唯一 Writer 创建入口的设计合同

- [唯一可信 Writer 创建路径（隔离候选合同）](docs/day85-morning-writer-creation-boundary.md)：新增 `reviewRecoveryWriterCreationBoundary()`，要求受信启动水位和 Writer 活动水位一致；无水位 Legacy 直接创建、版本/摘要漂移和生产发布请求都返回 HOLD。
- `npm run test:recovery-writer-creation-boundary` 验证负向合同；**并未**建立不可绕过的生产 Factory 或 OS 写隔离。保留旧构造入口以免破坏历史实验，后续收敛生产入口。生产 **NO_GO**。

## Week 12 / Day 84 晚练：崩溃回滚、旧实例轮换封锁与 SQL 旁路

- [晚练：事务信任围栏边界和负向验收](docs/day84-evening-trust-fence-boundary.md)；把 `rotate()` 也纳入 Claim/ACK 已有的同库 Trust Watermark 检查；增加策略事务回滚、旧 revision 轮换/Claim/ACK 拒绝、重启和新版本成功用例。
- `npm run test:recovery-writer-trust-tx-evening` 明确演示两个**尚未解决**的绕过路径：不传水位的兼容构造和旧进程直接 SQL 写入。
- [Week 12 / Day 78–84 阶段总结与 Checkpoint](docs/week12-day78-84-checkpoint.md)。测试使用临时 SQLite 与模拟数据，不提供生产 OS 访问控制或真实消费者 ACK 证明。**发布 NO_GO**。

## Week 12 / Day 84 午练：在 Claim / ACK 同一个 SQLite 写事务中检查 Trust Watermark

- [午练：同库 SQLite 事务 Trust Fencing](docs/day84-noon-transactional-trust-sqlite.md)。修改已有 `SQLiteFencedOutboxDelivery`，当从受信启动流程注入 `activeTrustWatermark` 时，在每次 Claim/ACK 的 `BEGIN IMMEDIATE` 事务内、Writer Epoch/Lease/Version CAS 前核对同库 revision+SHA-256+deploymentId，错配或缺表一律回滚。
- `npm run test:recovery-writer-trust-tx-sqlite`：两连接撤权先后、旧 ACK/Claim 回滚、新版本成功、错误摘要/部署及独立数据库缺表负向回归。旧构造方法仍为兼容遗留实验而保留，**不带信任围栏，严禁用于生产**。
- 本实验未证明直接 SQL 旁路隔离、旧 FD 排空、生产证书/ACK 授权；发布仍 **NO_GO**。

## Week 12 / Day 84 早课：策略水位与 Writer 写事务同一个线性化点

- [早课：事务内 Trust Watermark Fencing](docs/day84-morning-transactional-trust-fence.md)：新增纯比较合同 `assertRecoveryWriterTrustMatch()` 和负向回归；同版本异摘要、错误部署、旧版以及空水位拒绝。
- `npm run test:recovery-writer-trust-tx-contract` 验证比较语义。本节**尚未更改** Day 78 的 claim/ack SQLite 事务；Day 84 午练再把水位读取加入同连接 `BEGIN IMMEDIATE` 中。只读审查不能关闭 TOCTOU，生产继续 **NO_GO**。

## Week 12 / Day 83 晚练：活跃实例失效和请求派发前权威水位核对

- [晚练：持久水位漂移与 Fail Closed](docs/day83-evening-trust-live-admission.md)。新增 `RecoveryWriterDurableTrustAdmissionGate`，比对当前 Store / 受信 Source / 引导时冻结的 revision+digest；Day 81 Admission 在异步 ACL 重查后、审计与委派前调用 Gate。
- `npm run test:recovery-writer-trust-live-admission` 覆盖旧实例内存白名单存活、另一个连接 CAS 前进、ACL 等待中变更、精确重启、来源失联、数据损坏、回滚及 Store 不可用。只用一次性 SQLite 和受信桩；仍有检查与事务之间的 TOCTOU，生产 **NO_GO**。

## Week 12 / Day 83 午练：SQLite 持久水位 CAS 与冷启动恢复

- [午练：同库 SQLite 事务 CAS 和精确重启](docs/day83-noon-trust-watermark-sqlite.md)，新增 SQLite Store 与 bootstrap，在隔离实验中校验完整字节摘要、拒绝缺失锚点、先验证策略后 CAS，支持崩溃后同版同摘要恢复。
- `npm run test:recovery-writer-trust-watermark-sqlite` 覆盖两连接竞争、降级、同版换内容、来源失联及过期。没有跨节点全局水位，生产 **NO_GO**。

## Week 12 / Day 83 早课：持久策略水位与可信重启合同

- [早课：可信策略版本水位和重启原子性](docs/day83-morning-trust-policy-watermark.md)。新增 `src/runtime/recovery-writer-trust-watermark-contract.ts`：持久 `deploymentId / revision / policySha256` 检查点接口、CAS 接口、受信策略来源接口与只读引导审查。
- `npm run test:recovery-writer-trust-watermark-contract`：覆盖持久锚缺失、降级、同版本换内容、同版本相同摘要重启候选、部署错绑和不可信来源。纯合同；不执行真实持久化或密码学认证。
- Day 82 控制器仍**只有进程内 revision**且 `install()` 不支持相同 revision + digest 的精确重放；这是今天午练的接线待办。生产 **NO_GO**。

## Week 12 / Day 82 晚练：证书轮换、旧连接撤权与回滚拒绝

- [晚练：证书生命周期及真实 TLS 连接负向验收](docs/day82-evening-mtls-rotation.md)；新增 `RecoveryWriterMtlsTrustController`，使用服务端版本化快照管理证书指纹，过期/撤权/错误部署/时钟回退/版本倒退一律关闭身份映射。
- Day 82 的真实 mTLS Listener 增加派发前再查当前指纹映射：TLS 握手后撤销证书，旧连接不能在后续报文中复用身份。旧测试仍支持静态 `peers`，动态源 `trustController` 不允许与其混用。
- `npm run test:recovery-writer-mtls-rotation`：策略/过期/回滚/恢复水位 + 本机真实 TLS 证书切换、旧连接拒绝与审计脱敏。仅实验环境；快照信任源、持久水位、运行时密钥轮换、生产 DB 隔离、真实消费者 ACK 仍未实现，发布 **NO_GO**。

## Week 12 / Day 82 午练：真实 localhost mTLS 证书身份映射

- [午练：受信证书 → VerifiedTransportCaller → Day 81 Admission + Handler](docs/day82-noon-mtls-peer-binding.md)；新增 `src/runtime/recovery-writer-mtls-transport.ts`，通过 Node 标准 TLS Server 强制验证客户端证书，使用服务端配置的 SHA-256 指纹白名单绑定 subject/操作权限。
- `npm run test:recovery-writer-mtls-peer`：OpenSSL 临时证书、真实本机 TLS 握手、无证书/未注册证书拒绝、JSON 伪造字段、操作无权限、ACL 撤销和模拟 ACK。
- 本实验有真实 mTLS 握手，但仍无真实消费者 ACK、生产 OS DB 挂载隔离、证书生命周期及跨进程幂等。发布 **NO_GO**。

## Week 12 / Day 82 早课：可信传输身份的信任根（UDS / mTLS）

- [早课：UDS Peer Credentials / mTLS 的信任根与部署约束](docs/day82-morning-transport-trust-root.md)。沿用 Day 81 的 Candidate Handler / Admission，不让客户端 JSON、任意 Header 或 TypeScript 类型冒充真正的已认证身份。
- 新增 `src/runtime/recovery-writer-transport-trust-review.ts` 和 `npm run test:recovery-writer-transport-plan`：审查候选部署方案，模式不支持、前提缺失或额外字段则 hold；即使全部声明满足也只返回 `ready_for_isolated_transport_probe`，`publishAuthorized=false`。
- **这是未经核实部署声明的纯策略校验**，没有实际 UDS peer credential 读取、mTLS 握手、RPC Listener 或生产文件权限/ACK 验证。生产仍为 **NO_GO**。

## Week 12 / Day 81 晚练：RPC Admission 的重放、撤权与审计边界

- [晚练：候选 RPC Admission、失败与取消检查](docs/day81-evening-writer-rpc-admission.md)；新增 `RecoveryWriterRpcAdmissionHandler`，复用午练 `RecoveryWriterRpcCandidateHandler`，在进程内加入主体并发上限、短期 requestId 重放窗口、服务端 ACL 撤权复查、派发前审计、取消/截止时间入场门禁。
- `npm run test:recovery-writer-rpc-admission`：覆盖重复请求/并发、ACL 撤销、审计不可用、预派发取消、ACK 审计脱敏与重启后窗口丢失，另保留原 Day 81 午练 SQLite 集成回归。
- **重要边界**：requestId 不是 durable 幂等键；派发后取消不撤销副作用；尚无真实身份认证、生产 OS 隔离、持久审计、真正消费者 ACK，因此 **NO_GO**。

## Week 12 / Day 81 午练：运行时 RPC JSON 白名单与逐操作授权

- [午练：候选 RPC Handler、严格请求解析与授权](docs/day81-noon-writer-rpc-handler.md)。新增 `src/runtime/recovery-writer-rpc-handler.ts`：只接受最大 16 KiB 的原始 JSON 字符串，按操作严格校验顶层字段，禁止客户端提交 `epoch`、`ownerId`、`dbPath` 与身份；未认证调用、无权限操作全部 hold。
- `npm run test:recovery-writer-rpc` 使用同一套 Day 79 Candidate Service + Day 78 SQLite Fencing，验证未知操作、非法请求、权限拒绝、伪造 ACK 不更新 Outbox，以及可信模拟 ACK 后的事务确认。
- **依然是进程内候选层**；未实现真实网络监听、peer identity/mTLS、请求重放/限流/审计、生产 OS 隔离与真实消费者密码学验证。**生产 NO_GO**。

## Week 12 / Day 81 早课：受信 IPC/RPC 业务请求合同

- [早课：通信身份与 Writer Epoch 的分离](docs/day81-morning-recovery-writer-ipc-boundary.md)；新增 `src/runtime/recovery-writer-rpc-contract.ts`：明确客户端只携带业务意图，服务端独立验证调用身份并内部获取 Epoch/时钟/ACK 校验器。
- **仅接口和架构合同**，未实现 IPC Listener、运行时 JSON 白名单校验或真实认证；Day 80 OS 权限隔离仍未部署验收，生产 **NO_GO**。

## Week 12 / Day 80 晚练：旧 FD、混合版本与回滚拒绝验证

- [晚练实验与发布检查](docs/day80-evening-writer-handoff.md)：在午练 Linux DAC 探针基础上，新增一次性旧可写 FD 反例；新身份文件/目录打开被拒绝时，旧进程原先已打开的 FD 仍能写入。
- `npm run test:recovery-writer-handoff`：任一旧进程存活、FD 未关闭、混合镜像直写、回滚挂载恢复或 raw ACK 旁路清单不合格则 `hold`。审查只处理未经核实的候选声明，**不授权 publish**。
- `npm run test:recovery-writer-stale-fd-lab`：在 Linux 一次性 /tmp 普通文件上，用 `nobody` 身份验证旧 FD 可写与新打开被拒绝。需无交互 sudo；无条件执行不了则失败，不伪装 PASS。
- **生产 NO_GO**：真实 SQLite/WAL/SHM 访问、旧进程/FD 清理、混合版本和回滚拒绝、RPC/ACK 认证尚未在部署环境独立验收。

## Week 12 / Day 80 午练：一次性 SQLite 目录 Linux DAC 拒绝探针

- [午练实验说明](docs/day80-noon-writer-isolation-lab.md)；新增 `reviewSqliteWriterIsolationPlan()` 纯策略，危险身份/挂载/回滚计划直接 hold，不能授权生产。
- `npm run test:recovery-writer-isolation-policy`：拓扑声明负向测试；`npm run test:recovery-writer-isolation-lab`：仅 Linux 隔离 CI，以同 UID 正控和 nobody 负控对一次性 /tmp SQLite 数据做真实 OS 拒绝探针。环境不满足时失败，不伪装 PASS。
- **不是生产部署的单 Writer 隔离证据**；旧 FD、挂载/容器特权、WAL/SHM、真实 ACK 和回滚仍未验收；生产 **NO_GO**。

## Week 12 / Day 80 早课：SQLite Writer OS 身份与挂载隔离

- [早课：部署隔离威胁模型与负向探针设计](docs/day80-morning-sqlite-writer-isolation.md)；在 Day 79 候选 Service/发布证据审查基础上，明确不同 OS 身份、数据库目录不挂载、WAL/SHM、旧 FD、混合版本与回滚的验收要求。
- 仅更新架构文档，**没有**部署真实 Writer 服务，也没有执行 OS 探针；旧 SQLite 写权限仍未真正收回，生产 **NO_GO**。

## Week 12 / Day 79 晚练：发布证据、回滚与旧 SQL 旁路

- [晚练审查](docs/day79-evening-single-writer-release-gate.md)；新增 `reviewSingleWriterReleaseEvidence()`，九类证据缺失/过期/失败时 fail closed，即使全部通过也只能进入外部人工安全审查（`publishAuthorized=false`）。
- `npm run test:recovery-single-writer-release`：校验九类证据、回滚混合版本拒绝、真实 SQLite 直接 SQL 仍能绕过候选 Gate。
- 发现 CI 工作流的 Day 75 noon 测试被放在 checkout 前，已修正测试顺序并补 Day 75–79 回归。独立真实部署的 OS 写权限拒绝/真实 ACK 尚待验收，生产 **NO_GO**。

## Week 12 / Day 79 午练：Fail-Closed 单一写入候选服务

- [午练说明](docs/day79-noon-single-writer-candidate.md)：实现 `RecoverySingleWriterCandidateService`，复用 Day 76 Cutover evidence、Day 75 ACK binding、Day 78 同事务 Epoch + Lease + CAS。
- `npm run test:recovery-single-writer-candidate`：启动拒绝、控制器离线、认证失效、认证中部署变化、旧 Epoch 拒绝、新 Worker 接管等候选回归。
- **不是 RPC 或真实安全门禁**；模拟验收不撤销旧进程 OS 写权限；生产 **NO_GO**。

## Week 12 / Day 79 早课：单一写入服务的强制边界

- [早课架构与旧 SQL 旁路审计](docs/day79-morning-single-writer-authority.md)；新增 `src/runtime/recovery-single-writer-service-contract.ts` 的**类型契约**，不提供生产服务或安全授权。
- 下一步需从 OS/部署层撤销旧进程 SQLite 写权限，服务端验证真实 ACK，再联通现有 Epoch + Lease + CAS。旧 Dispatcher、raw ACK 与 SQL 直写仍未隔离，正式发布 **NO_GO**。

## Week 12 / Day 78 晚练：Fencing 边界与直接 SQL 旁路

- [晚练审查](docs/day78-evening-fenced-outbox-boundary.md)；运行 `npm run test:recovery-fenced-outbox-evening`。验证旧 Epoch/旧 Lease 拒绝，同时刻意复现直接 SQL 绕过。生产 NO_GO。

## Week 12 / Day 78 午练：Epoch + Outbox 同事务候选

- [午练实现说明](docs/day78-noon-fenced-outbox.md)；新增 `SQLiteFencedOutboxDelivery` 与 `npm run test:recovery-fenced-outbox`。旧写入旁路未隔离、真实 ACK 认证未实现，NO_GO。

## Week 12 / Day 78 早课：Writer Epoch 与 Outbox 联合事务设计

- [早课架构笔记](docs/day78-morning-outbox-epoch-transaction.md)：审计现有 Epoch Store 与 Outbox Claimer 的分离边界，明确同库、同事务校验 Epoch + Lease + Version CAS。尚未接线，生产 NO_GO。

## Week 11 / Day 77 晚练：旧代次重启与直接 SQL 旁路

- [晚练笔记](docs/day77-evening-writer-epoch-bypass.md) · [Week 11 Checkpoint](docs/checkpoints/week11-day77.md)
- `npm run test:recovery-writer-epoch-evening`：验证旧 Epoch 被拒绝、重启后持久化，并刻意证明直接 SQL 可以绕过候选 Fencing；生产 NO_GO。

## Week 11 / Day 77 午练：SQLite Writer Epoch 候选实现

- [午练笔记](docs/day77-noon-writer-epoch.md)；新增 `SQLiteWriterEpochStore` 与 `npm run test:recovery-writer-epoch`，验证同事务栅栏与旧 Worker 拒绝。尚未接入生产 claim/ack，NO_GO。

## Week 11 / Day 77 早课：Writer Epoch / Fencing Token

- [早课笔记](docs/day77-morning-writer-epoch-fencing.md)：讲解持久化单调 Epoch、同事务写入栅栏与旧 Worker 复活；仅架构设计，尚未实现强制 Fencing，NO_GO。

## Week 11 / Day 76 晚练：Cutover TOCTOU 回归

- [晚练笔记](docs/day76-evening-cutover-toctou.md)；新增 `CutoverEvidenceGuard` 和 `npm run test:recovery-cutover-recheck`。检查时旧 Worker 复活会 hold，但尚无数据库级持续 fencing，NO_GO。

## Week 11 / Day 76 午练：可信启动门禁（候选）

- [午练笔记](docs/day76-noon-cutover-bootstrap.md)；新增可信证据采集入口和 fail-closed bootstrap；8 项回归。仍未封闭旧写入口，NO_GO。

## Week 11 / Day 76 早课：Dispatcher Cutover 启动门禁

- [早课笔记](docs/day76-morning-dispatcher-cutover-gate.md)；新增 `reviewDispatcherCutover()` 纯策略合同，明确六项可信启动前提；返回结果不授权 publish。
- 旧 Dispatcher 和 raw ACK 尚未隔离，生产 NO_GO。

## Week 11 / Day 75 晚练：候选 ACK Gateway 与 Cutover 门禁

- [晚练笔记](docs/day75-evening-dispatcher-cutover.md)；新增 `RecoveryVerifiedDeliveryGateway` 与 `npm run test:recovery-dispatcher-cutover`，组合现有 SQLite claim、可信 Adapter 合同及租约 CAS。
- 旧内存 Dispatcher、直接 acknowledge 旁路仍未封闭，真实认证未接入，**NO_GO**。

## Week 11 / Day 75 午练：ACK Adapter 候选接线

- [午练架构笔记](docs/day75-noon-authenticated-ack-adapter.md)；新增 `acknowledgeVerifiedConsumerDelivery()`，先校验受信 Adapter 返回的消费者证据，再执行 SQLite 当前租约 CAS。
- `npm run test:recovery-authenticated-ack`：7 项候选测试。真实认证与旧 Dispatcher 旁路隔离未完成，NO_GO。

## Week 11 / Day 75 早课：可信消费者 ACK 与单一 Dispatcher 入口

- [架构笔记](docs/day75-morning-authenticated-ack-cutover.md) 与 `src/runtime/recovery-outbox-ack-boundary.ts`：纯 ACK 身份绑定审查，不授予认证权限；旧 Dispatcher 旁路仍待封闭。生产 NO_GO。

## Week 11 / Day 74 晚练：消费者 Inbox 去重与 ACK 丢失

- [晚练：消费者 Inbox 原子去重与故障注入](docs/day74-evening-outbox-consumer-dedupe.md)；[午练：SQLite Delivery Lease](docs/day74-noon-outbox-delivery-lease.md)。
- 新增 `SQLiteRecoveryOutboxConsumerInbox`：使用与生产者独立的 SQLite 文件，在消费者事务中一起保存 Inbox eventId 与模拟业务效果；ACK 丢失重投只返回稳定重放证据。
- `npm run test:recovery-outbox-consumer-dedupe`：12 个独立 SQLite 场景；生产者旧 Dispatcher 旁路、真实 ACK 认证、网络 Publisher、真实业务幂等和跨进程验收仍缺失。**NO_GO**。

## Week 11 / Day 74 早课：Outbox Delivery Idempotency

- [早课：投递 ACK 歧义与消费者去重](docs/day74-morning-outbox-delivery-idempotency.md) 在 Day 73 的同库唯一 Outbox 事件之上区分「一次入库」和「至少一次投递」。
- `src/runtime/recovery-outbox-delivery-contract.ts` 增加纯 `planRecoveryOutboxDelivery()`，复用现有 Outbox 记录；`npm run test:recovery-outbox-delivery-contract` 验证合同。
- 当前 Dispatcher 尚无持久化 claim/lease；消费者去重与可信 ACK 尚未实接，不能宣称 exactly-once。正式发布 **NO_GO**。

## Week 11 / Day 73：远程收据消费与终态 CAS

- [晚练：双 Finalizer 隔离与重放完整性](docs/day73-evening-receipt-finalizer-boundary.md)；[午练：SQLite 原子收据消费](docs/day73-noon-receipt-consumption-sqlite.md)；[早课：消费 CAS 合同](docs/day73-morning-receipt-consumption-cas.md)。
- 现有候选 Finalizer 同库提交 Consumption、Control、Command、Effect、Outbox，并阻止通用 Finalizer 对 Effect-backed Command 绕过消费；真实生产入口尚未完成。



## Week 11 / Day 72 晚练：收据已入库，但终态仍要重新授权和 CAS

- [晚练：可信收据 → 终态事务候选](docs/day72-evening-remote-receipt-terminal-handoff.md) 增加同库 read-only 检查：远程收据、UNKNOWN/Epoch、Command executing v2、当前 Run/Grant/ACL、Control CAS 和 Provider 一致性。
- `npm run test:recovery-remote-receipt-terminal-review`：15 个 SQLite 场景覆盖撤权、权限版本漂移、Control 已变化、Provider 事故、错绑收据、双读者。仅返回事务候选，不写终态。
- **明确没有**实现收据消费与 Command/Control/Outbox 同事务 Finalizer；Provider Registry 不受 SQLite 锁控制。正式发布 **NO_GO**。

## Week 11 / Day 72 午练：可信远程收据持久化

- [午练：远程 applied 收据同库唯一约束与授权](docs/day72-noon-remote-receipt-persistence.md) 在已有 Effect Ledger 增加不可变收据表，阻止同收据串用和本地模拟 Sink 误覆盖远程证据。
- `npm run test:recovery-remote-receipt-persistence`：17 项同库候选回归。收据持久化后 Effect 仍 UNKNOWN、Command 仍 executing v2。

## Week 11 / Day 72 早课：可信远程收据审查，不等于成功终态

- [收据身份与存储边界](docs/day72-morning-trusted-remote-receipts.md)：延续 Day 70 UNKNOWN Reconciliation 和 Day 71 Provider Conformance，增加只读的 applied receipt 身份、Epoch、配置版本和时效校验。
- `npm run test:recovery-remote-receipt-review`：25 项合同回归；结果只能是「待事务性持久化收据」或人工核对，不执行远端工具、不修改 Ledger/Command、不直接标记 terminal。
- 可信 Provider Adapter 尚未实现；真实生产接线、权限与 Legacy 旁路隔离仍待完成，发布 NO_GO。

## Week 11 / Day 71 晚练：供应商能力漂移与发布门禁

- [晚练实现与发布阻塞清单](docs/day71-evening-provider-conformance-release-gate.md) 在午练候选矩阵上增加服务端探针证据审查、版本和时效绑定、声明与观测一致性、未结案事故隔离。
- `npm run test:recovery-provider-conformance`：34 项模拟测试，覆盖能力声明失实、重复副作用、旧 Epoch、ACK 丢失、不可确认的终态及不允许自动重发 UNKNOWN。
- 探针和事故记录目前是**测试注入/候选接口，不具备真实下游探针或持久化事故隔离**；发布仍 **NO_GO**。

## Week 11 / Day 71 午练：Provider 能力矩阵与 fail-closed 候选路由

- [午练实现](docs/day71-noon-provider-matrix-fail-closed.md) 将早课的能力审计与 Day 70 Effect Ledger 阶段组合：仅 pending 的首次派发候选、UNKNOWN 的只读查询/新认领候选，任何情况都禁止盲目重发。
- `npm run test:recovery-provider-matrix` 运行 28 个合同检查，覆盖四类模拟 Provider、身份伪造、状态绕过、保留期和 Day 70 Reconciliation；没有真实外部调用或账本写入。
- 状态仍是 **NO_GO**：它只做静态候选评估，不批准实际副作用。

## Week 11 / Day 71：外部 Provider 能力审计

- [Day 71 早课：Provider Capability Contract](docs/day71-morning-provider-capability-contract.md) 对原有 Day 70 UNKNOWN 决策前置安全能力评估，区分原子幂等、下游 Epoch Fencing、权威终态查询、稳定收据身份、终局否定查询、幂等作用域和保留时长。
- 运行 `npm run test:recovery-provider-capabilities` 验证 15 项纯合同断言；只建立接线前候选门禁，不调用真实第三方，也不批准 UNKNOWN 自动重发。
- **发布状态：NO_GO**，真实 Provider Adapter、IAM、收据持久化及旧路径隔离均未验收。

## Week 10 / Day 64–70：Recovery 发布安全审查

- Day 64–65：纯 Control Prepare、Selective SQLite Finalizer、Atomic Control-only 候选路由。
- Day 66–67：持久化执行 owner、共享 Command Claim 和 Run-level CAS，防止跨路由重复命令写入。
- Day 68–69：Ingress 信任边界、权限撤销后的重放检查、授权 Revision 在 Claim/Finalizer 的同库 Fence。
- Day 70：外部 Effect Fence 契约、SQLite Intent Ledger 和模拟 Sink、UNKNOWN 的只读远程 Reconciliation 决策；**没有**真实第三方 exactly-once。
- [Week 10 Checkpoint](docs/checkpoints/week10-day70.md) · [Day 70 晚练审查](docs/day70-evening-effect-reconciliation-and-cutover.md)

运行 `npm run test:recovery-effect-reconciliation` 可复现 UNKNOWN 停止自动重试、远程证据分支与本地模拟 Sink 丢 ACK 情况。

**发布状态：NO_GO。** 缺真实 HTTP/CLI 与 IAM/ACL、旧 Service 旁路隔离、外部 Sink 协议、事实核对接口、多进程发布验收。不得将本仓库候选测试当成生产级 exactly-once。

---

## 现在这套 Runtime 已经做到什么程度

目前主链已经从“能跑 Agent”推进到了“开始考虑生产环境里的失败、取消、重复执行和恢复”。

```text
User Request
↓
Runtime Lifecycle
↓
Run Admission / Bounded Queue / Backpressure
↓
Queue Timeout / Cancellation
↓
Agent Loop
↓
Run Budget / Budget Policy
↓
Cost-aware Model Router
↓
Provider Circuit Breaker
↓
Timeout + Same-provider Retry
↓
Reliability Fallback
↓
Tool Permission / Authorization / Human Approval
↓
Tool Effect Policy
↓
Idempotency / Audit
↓
Durable Tool Execution
↓
Checkpoint + Version / CAS
↓
Persistent / Transactional Checkpoint Store
↓
Recovery Coordinator
↓
Recovery Planner
↓
Reconciler
↓
Tracing / Token / Cost
↓
Structured Result
```

统一生产入口：

```text
src/runtime/production-runtime.ts
```

---

## Day 1～44 能力演进

### 1. Agent 基础

前面的课程先把 Agent 最基本的运行骨架搭起来：

- 统一的 LLM Provider 抽象
- `callLLM`
- Tool Calling
- Tool Registry / Executor
- Agent Loop
- Structured Output
- Planner / Action / Observation
- Reflection / Guardrail
- Multi-Agent Routing / Delegation

这些代码最终都不是独立存在，而是逐步汇入当前 Runtime。

---

### 2. Evaluation 与 Observability

Agent 能跑以后，开始解决“怎么知道它跑得好不好”。

目前已经包含：

- Routing Evaluation
- Trajectory Evaluation
- Trace Recorder
- Trace Summary
- Token Usage
- Cost Calculation
- Budget Guard
- Run Budget
- Budget Policy

核心思路是：不能只看最终回答，还要看 Agent 中间到底做了什么。

---

### 3. Security

目前 Tool 执行已经不再是模型说调就直接调。

现在包含：

- Tool Permission
- Authorization
- Human Approval
- Audit Log
- Idempotency
- Prompt Injection Guard
- Sensitive Data Sanitization
- Tool Result Sanitization
- Tool Effect Policy

其中 Day 35 开始增加 Tool 的副作用语义：

```text
none
internal_write
external_side_effect
```

并显式描述：

- 是否允许安全重试
- 是否必须使用 idempotency key
- 是否存在补偿机制
- 副作用是否可恢复

对应实现：

```text
src/security/tool-effect-policy.ts
src/security/secure-tool-executor.ts
src/security/idempotency.ts
```

---

## Cancellation：现在已经真正穿透到执行链

之前 Runtime 只能取消 queued Run，但 Running Run 内部仍可能继续执行。

目前已经补齐这条链：

```text
AbortSignal
↓
Production Runtime
↓
Agent Loop
↓
LLM Invoker
↓
Retry / Fallback
↓
LLM Provider

AbortSignal
↓
Agent Loop
↓
Tool Executor
↓
Secure Tool Executor
↓
Tool Handler
```

也就是说，现在取消发生以后：

- 不再继续发起新的 Agent Step
- 不再继续 Retry
- 不再切换 Fallback Provider
- Tool Handler 可以收到 `AbortSignal`
- Secure Tool 也能收到取消信号

相关代码：

```text
src/runtime/llm-invoker.ts
src/runtime/reliability-fallback.ts
src/security/secure-tool-executor.ts
src/tools/executor.ts
src/agent/agent-loop.ts
```

---

# Day 35～41：Durable Agent Runtime

这几天的重点已经从“失败以后抛异常”转向：

> Agent 执行到一半挂了以后，系统怎么知道之前到底执行到了哪里？

## 1. Tool Effect Policy

不是所有 Tool 都可以简单 Retry。

例如：

```text
search_customer
```

失败以后通常可以重新查。

但：

```text
send_message
execute_refund
create_order
```

如果请求已经发出，只是客户端没收到结果，就不能直接再执行一次。

因此 Runtime 现在会先判断 Tool 的副作用性质。

---

## 2. Durable Tool Executor

核心实现：

```text
src/runtime/durable-tool-executor.ts
```

执行 Tool 时不再只有：

```text
execute()
↓
result
```

而是：

```text
Persist Intent
↓
Execute Tool
↓
Persist Outcome
```

Tool 的执行状态目前可以记录为：

```text
never_executed
started
executed
failed
unknown
cancelled_before_execution
```

其中最重要的是：

```text
unknown
```

它代表：

> Tool 可能已经执行，也可能没有执行，Runtime 当前无法直接确定。

这也是 Durable Agent 必须解决的问题。

---

## 3. Checkpoint

Checkpoint 定义在：

```text
src/runtime/checkpoint.ts
src/runtime/checkpoint-store.ts
```

Checkpoint 会记录：

- Run ID
- 当前 Step
- Resume Boundary
- Tool Execution Record
- Idempotency Key
- Tool Outcome
- Version
- Updated Time

当前 Resume Boundary 包括：

```text
ready_for_llm
ready_for_tool
waiting_approval
reconciling_tool
ready_for_next_step
completed
```

---

## 4. Version + CAS

Day 39 开始解决另一个问题：

> 如果两个恢复进程同时修改同一个 Checkpoint 怎么办？

当前 `CheckpointStore` 已加入 Version / Compare-And-Swap 语义。

写入时必须提供：

```text
expectedVersion
```

如果当前版本和调用方预期不一致，会抛出：

```text
CheckpointConflictError
```

这样可以避免旧状态把新状态覆盖掉。

当前实现：

```text
InMemoryCheckpointStore
```

这里要特别说明：

**目前还不是数据库持久化。**

现在完成的是：

```text
Checkpoint Model
+
Version
+
CAS
+
Recovery Contract
```

下一阶段再把这套接口接到 PostgreSQL / SQLite / Redis 等真正的进程外存储。

---

## 5. Recovery Planner

实现：

```text
src/runtime/recovery-planner.ts
```

恢复逻辑不会让 LLM 自己猜，而是由确定性的 Runtime Policy 决定。

当前 Recovery Action：

```text
skip
retry
reconcile
suspend
```

大致语义：

| 状态 | 处理方式 |
| --- | --- |
| 已确认执行成功 | skip |
| 已确认没执行，且安全重试 | retry |
| 有副作用但执行结果未知 | reconcile |
| 无法安全判断 | suspend |

原则很简单：

> 不确定的时候，不重复制造副作用。

---

## 6. Reconciler

实现：

```text
src/runtime/reconciler.ts
src/runtime/recovery-runtime.ts
```

对于支付、退款、创建订单、发消息这类外部副作用 Tool，单靠本地状态并不足以判断它是否已经执行。

因此需要通过业务系统再次查询真实状态。

例如：

```text
execute_refund
↓
网络超时
↓
本地不知道退款是否成功
↓
Reconciler 查询支付系统
↓
executed / never_executed / unknown
```

然后再交给 Recovery Planner 决定：

```text
skip / retry / suspend
```

---

# 当前 Durable Execution 主链

```text
Tool Call
↓
Tool Effect Policy
↓
Persist started
↓
Secure Tool Executor
↓
Tool Handler
↓
Persist executed / failed / unknown
↓
CheckpointStore
↓
Version / CAS
↓
Process Restart / Recovery
↓
Recovery Planner
↓
Reconciler
↓
skip / retry / reconcile / suspend
```

这一阶段的重点已经不再是“Tool 能不能调通”，而是：

> Tool 调到一半发生故障后，系统还能不能安全地继续。

---

## Day 40～41：Persistent / Transactional Checkpoint

Day 40 让 Checkpoint 第一次离开 `new Map()`：

```text
FileCheckpointStore
↓
write temporary file
↓
rename
↓
new Store instance
↓
load checkpoint
```

它验证的是：

```text
Process / Store Restart
↓
Checkpoint 仍然存在
```

Day 41 进一步把 CAS 语义下沉到共享存储 Contract：

```text
TransactionalCheckpointStore
↓
insertIfAbsent
updateIfVersion
↓
Storage-level atomic compare + write
```

同时新增 `CheckpointRecoveryCoordinator`，把：

```text
Conflict
↓
reload
↓
re-plan
```

正式封装进 Recovery Runtime。

相关实现：

```text
src/runtime/checkpoint-recovery-coordinator.ts
src/runtime/file-checkpoint-store.ts
src/runtime/transactional-checkpoint-store.ts

src/demos/checkpoint-recovery-coordinator-test.ts
src/demos/persistent-checkpoint-test.ts
src/demos/transactional-checkpoint-test.ts
```

重要边界仍然保留：当前仓库还没有真正连接 PostgreSQL/SQLite，因此生产级跨进程 CAS 由 `TransactionalCheckpointDatabase` Contract 表达，还需要后续数据库 Adapter 落地。

---

# Deployment Boundary

目前 Deployment Runtime 已包含：

- Run Admission
- Bounded Queue
- Backpressure
- Queue Timeout
- Queued Cancellation
- Running Cancellation
- Runtime Lifecycle
- Graceful Drain
- SIGTERM / SIGINT Adapter
- Shutdown Coordinator
- Shutdown Deadline
- Shutdown Escalation
- Readiness Validation
- Circuit Breaker
- Reliability Fallback

Runtime 生命周期：

```text
RUNNING
↓
DRAINING
↓
STOPPED
```

进入 `DRAINING` 后：

- 停止接收新的 Run
- 清理 queued Runs
- 等待 active Runs
- Process Signal Adapter 负责接入 SIGTERM / SIGINT
- Shutdown Deadline 控制最长优雅关闭时间

---

# 项目目录

```text
src/
├── agent/
│   └── agent-loop.ts
│
├── llm/
│   ├── client.ts
│   ├── types.ts
│   └── providers/
│
├── tools/
│   ├── registry.ts
│   ├── executor.ts
│   └── types.ts
│
├── planning/
├── multi-agent/
├── evaluation/
├── observability/
│
├── security/
│   ├── secure-tool-executor.ts
│   ├── tool-permission.ts
│   ├── tool-effect-policy.ts
│   ├── authorization-service.ts
│   ├── approval-store.ts
│   ├── idempotency.ts
│   ├── audit-log.ts
│   └── prompt-injection-guard.ts
│
├── runtime/
│   ├── production-runtime.ts
│   ├── llm-invoker.ts
│   ├── resilience.ts
│   ├── reliability-fallback.ts
│   ├── provider-circuit-breaker.ts
│   ├── run-admission-controller.ts
│   ├── runtime-lifecycle.ts
│   ├── run-budget.ts
│   ├── budget-policy.ts
│   ├── checkpoint.ts
│   ├── checkpoint-store.ts
│   ├── file-checkpoint-store.ts
│   ├── transactional-checkpoint-store.ts
│   ├── checkpoint-recovery-coordinator.ts
│   ├── durable-tool-executor.ts
│   ├── recovery-planner.ts
│   ├── reconciler.ts
│   └── recovery-runtime.ts
│
└── demos/
```

---

# 本地运行

安装依赖：

```bash
npm install
```

编译：

```bash
npm run build
```

运行基础 Demo：

```bash
npm run demo
```

---

# Runtime 测试

常用测试：

```bash
npm run test:runtime-contract
npm run test:runtime-integration

npm run test:model-routing
npm run test:reliability-fallback
npm run test:circuit-breaker
npm run test:readiness

npm run test:run-admission
npm run test:lifecycle

npm run test:shutdown
npm run test:signal-shutdown
npm run test:shutdown-deadline
npm run test:shutdown-escalation

npm run test:running-cancellation
npm run test:inflight-cancellation
npm run test:resilient-cancellation

npm run test:durable-recovery
npm run test:checkpoint-recovery
npm run test:persistent-checkpoint
npm run test:transactional-checkpoint
```

---

# CI

仓库已经配置：

```text
.github/workflows/runtime-tests.yml
```

当前 CI 会验证：

```text
TypeScript Build
↓
Runtime Contract
↓
Production Runtime Integration
↓
Resilient Cancellation
↓
Durable Recovery
↓
Checkpoint Conflict Recovery
↓
Persistent Checkpoint Restart/CAS
↓
Transactional Multi-instance CAS
```

当前最新代码已经通过以上检查。

---

# 当前边界

现在这套代码已经开始具备 Production Runtime 的骨架，但还没有把所有问题都做完。

目前明确没有假装完成的部分：

### 1. 已有 File 持久化原型，但生产数据库 Adapter 还没接入

当前已经有：

```text
InMemoryCheckpointStore
FileCheckpointStore
TransactionalCheckpointStore
```

其中 `FileCheckpointStore` 用于验证 Restart Contract：新的 Store 实例仍能读回 Checkpoint；它只在同一 Node.js 进程内串行化文件读写，**不冒充跨进程原子 CAS**。

`TransactionalCheckpointStore` 已把生产级存储需要的原子语义抽象出来：

```text
insertIfAbsent
updateIfVersion
```

下一步仍需要接入真正的：

```text
PostgreSQL / SQLite
```

由共享存储执行原子的 Conditional Update。

### 2. Recovery 还需要真正接入业务 Tool

目前 Recovery / Reconciler 的 Runtime Contract 已经有了。

后面需要逐步给真实 Tool 实现：

```text
PaymentReconciler
RefundReconciler
OrderReconciler
MessageReconciler
```

### 3. 还需要继续补生产环境运营能力

例如：

- Persistent Checkpoint
- Metrics
- Recovery Dashboard
- Dead Letter / Suspended Run 管理
- Distributed Lock
- Multi-instance Recovery
- 更完整的 CI/CD
- Production Deployment

---

# 这套项目现在在解决什么

如果只看前几天，Agent 很像：

```text
LLM + Tools + Loop
```

但随着课程继续推进，Runtime 已经逐渐变成：

```text
Agent Runtime
=
Reasoning
+ Tool Execution
+ Security
+ Observability
+ Budget
+ Reliability
+ Cancellation
+ Lifecycle
+ Durable Execution
+ Recovery
```

这也是这个仓库后续继续演进的主线。

具体阶段设计和课程说明见：

```text
docs/
```


---

## Day 42～44：SQLite、Recovery Observability 与人工恢复

这一阶段把 Durable Agent 从“能恢复”继续推进到“能持久化、能观测、能运营”。

核心链路：

```text
SQLite-backed Checkpoint
↓
Crash Recovery
↓
Recovery Event
↓
Metrics / Suspended Runs
↓
RecoveryOperationService
↓
Authorization + Audit
↓
Checkpoint Version + Control Version
↓
quarantine / release / resume / dead-letter
```

Day 44 额外引入独立的 Operational Control Version。它和 `checkpoint.version` 解决的是两个不同维度的并发问题：

```text
checkpoint.version
→ Runtime 状态是否过期

control.version
→ 运营控制状态是否过期
```

人工操作仍然不能直接调用副作用 Tool。所有 retry / reconcile / resume 都必须重新进入 Recovery Coordinator，由 ToolEffectPolicy、Reconciler、Idempotency 和 CAS 共同决定下一步。

对应实现：

```text
src/runtime/recovery-operations.ts
src/runtime/recovery-metrics.ts
src/runtime/suspended-run-registry.ts

src/demos/recovery-operations-test.ts
src/demos/recovery-operation-lifecycle-test.ts
```


## Day 45：Durable Command + Outbox

Human Recovery 继续从“有操作按钮”推进到“命令本身可恢复”。

新增：

- Durable Recovery Command Record：稳定 commandId、状态机和 version/OCC
- In-memory Command Store：insertIfAbsent + updateIfVersion
- Recovery Outbox：pending / dispatched、attempts、version
- Outbox Dispatcher：按 at-least-once 语义重试投递
- Consumer Idempotency：通过 eventId / commandId 抵抗重复事件

当前 Day 45 午练仍然是 Contract / In-memory Prototype，用来验证命令幂等与 Outbox 重投语义；它还没有冒充数据库事务。下一步会把 RecoveryOperationService、Checkpoint / Control 变化、Command Record 与 Outbox Record 放进同一个 SQLite/PostgreSQL 事务边界。


## Day 46：Prepare / Commit 分离

Day 45 已经有 SQLite Recovery Finalization Unit of Work。Day 46 开始把 Recovery 决策和持久化提交拆开：

```text
Prepare
→ Planner / Reconciler
→ PreparedRecoveryTransition
→ 不写数据库

Commit
→ expected versions
→ Checkpoint / Control / Command / Outbox
→ 单事务落库
```

Morning 新增 `src/runtime/recovery-preparation.ts`，先建立 persistence-free preparation contract。它保留 observed checkpoint version，计算 next checkpoint，但不自行递增版本或保存状态。后续会逐步把 Coordinator / RecoveryOperationService 接到这一边界。


---

## Day 46：Prepare / Commit + Transaction-aware Committer

Recovery 现在开始把“决策”和“持久化提交”拆开：

```text
CheckpointRecoveryCoordinator
↓
prepareRecoveryTransition()
↓
PreparedRecoveryTransition
↓
RecoveryTransitionCommitter
```

默认 Committer 仍可使用 `CheckpointStore`，而 SQLite 事务版本通过：

```text
src/runtime/sqlite-recovery-transition-committer.ts
```

桥接到 Day 45 的 `SQLiteRecoveryFinalizationUnitOfWork`。

一次需要持久化的恢复现在可以把：

```text
Checkpoint
+ Recovery Control
+ Durable Command
+ Outbox
```

放进同一个 SQLite Transaction 中提交。

对应回归测试：

```text
npm run test:recovery-preparation
npm run test:recovery-committer
npm run test:sqlite-recovery-committer
```

注意：复合事务的冲突可能来自 checkpoint / control / command / outbox。只有 checkpoint-only conflict 适合在 Coordinator 内部直接 reload + re-prepare；复合冲突需要更外层的 Human Recovery Orchestrator 重新加载整组事实。


## Day 47：Durable Recovery Operation Orchestrator

Day 47 开始把 Durable Command、Human Recovery 和 Day 46 的事务化 Commit 组装成一条可重复调用、可崩溃恢复的命令处理链。

Morning 先固定 command identity 与 replay 语义：

```text
commandId 不存在
→ accept_new

terminal command
→ replay_terminal
→ 不重新执行 Recovery

accepted / executing
→ resume_in_flight
→ 重新读取事实后恢复，不盲目重放 handler
```

新增：

```text
src/runtime/durable-recovery-operation-orchestrator.ts
docs/day47-durable-recovery-operation-orchestrator.md
```

同时 Durable Command Record 增加可选 `resultSnapshot` Contract，为后续稳定重放 terminal response 做准备。


### Day 47 午练：Durable Command 真正进入执行入口

Morning 只固定了 command identity 与 replay 判断，Noon 进一步实现：

```text
commandId 不存在
→ accepted
→ executing
→ RecoveryOperationExecutor
→ succeeded / rejected / failed
→ resultSnapshot

terminal command
→ replay stored result
→ 不重新执行 Recovery

accepted / executing
→ reload Checkpoint + Recovery Control
→ resume_in_flight
→ 不盲目重跑 handler
```

对应实现：

```text
src/runtime/durable-recovery-operation-orchestrator.ts
src/demos/durable-recovery-operation-orchestrator-test.ts
docs/day47-noon-durable-recovery-operation-orchestrator.md
```

当前这一版故意把 `resume_in_flight` 停在“重新读取 durable facts”这一步，不把 executing 误判成“上次没执行”。下一步会把这条 in-flight path 接到 Day 46 的 transaction-aware Recovery Commit，让崩溃恢复重新加载 Checkpoint / Control / Command 后再决定下一步。


## Day 72 午练：远程 Applied 收据只入证据库，不推进终态

在现有 \`SQLiteRecoveryExternalEffectLedger\` 上新增 \`persistReviewedRemoteAppliedReceipt()\`：
同一个 SQLite \`BEGIN IMMEDIATE\` 内再次检查 UNKNOWN/Epoch、原始 Intent、
executing v2 Command、owner、租户与授权修订，再复用 Day 72 早课的可信收据审查。
\`recovery_remote_applied_receipts\` 强制 UNIQUE(provider_id,receipt_id)、
UNIQUE(effect_id)、UNIQUE(provider_id,idempotency_key)。
两连接竞争相同收据只允许一行；跨 Effect 重绑定拒绝；
远程收据存在时禁止仅凭本地模拟 Sink 无收据将 UNKNOWN 置回 pending。
结果只为 stored/already_stored，**Effect 仍为 UNKNOWN、Command 仍为 executing v2**。

验证：\`npm run test:recovery-remote-receipt-persistence\`。
**这是同库候选存储，不是真实供应商认证；Registry 仍非 SQLite 原子权威，
未实现终态 CAS、正式入口、真实 IAM 或远程 exactly-once。NO_GO。**


## Day 73 早课：Receipt Consumption CAS

新增 `planRemoteReceiptConsumption()` 纯合同，接续 Day 72 的可信远程收据与只读终态审查；它只提出下一笔原子事务所需的 receipt、effect、epoch、Command/Control 版本约束，不执行终态写入。测试：`npm run test:recovery-receipt-consumption-contract`。真实消费 Finalizer 尚未实现，发布 **NO_GO**。


## Day 73 午练：远程收据消费与终态 CAS（同库候选）

新增 `SQLiteRecoveryRemoteReceiptFinalizer`，在同一 SQLite 事务里重查 UNKNOWN/Epoch、授权、Provider 候选、Checkpoint/Control 版本，原子写入收据消费、Control、Command terminal、Outbox 与 Effect committed。稳定重放不重复 Outbox；测试覆盖撤权、冲突、故障回滚与重启。运行 `npm run test:recovery-receipt-consumption-sqlite`。真实 Provider/外部 Registry 尚未实现跨系统原子一致性，发布 **NO_GO**。参见 `docs/day73-noon-receipt-consumption-sqlite.md`。


## Day 73 晚练：终态双写者隔离与重放证据核对

修复午练 Finalizer 的 TypeScript 控制流收窄错误（初次 CI Build 失败，修复提交的 CI 已通过）；为旧通用 `SQLiteRecoveryFinalizationUnitOfWork.commit()` 加同库 Effect Intent 拦截，避免绕过远程收据消费直接终态提交。强化新 Finalizer 的 `replayed_terminal`：必须核对 Outbox 事件的收据、Provider 和 Command 身份，不能只看事件行存在。新增 `npm run test:recovery-receipt-finalizer-boundary`，覆盖旧写入者绕过、Outbox 收据篡改、Consumption 错绑和事件 ID 错绑。详见 `docs/day73-evening-receipt-finalizer-boundary.md`。**仅候选 SQLite 边界，生产 NO_GO。**


## Day 74 午练：同库 Outbox Delivery Claim / Lease

新增 `SQLiteRecoveryOutboxDeliveryClaimer`，在 Day 73 的同一 `recovery_outbox` 表上使用 `BEGIN IMMEDIATE`、事件版本 CAS 和 `recovery_outbox_delivery_leases` 持久化租约；两个连接不能同时领取有效租约，过期后可重新认领且保持原始 `eventId`。只有受信消费者 ACK（与 eventId、当前 leaseToken、有效期绑定）才将事件标记 `dispatched`。验证：`npm run test:recovery-outbox-delivery-lease`。**未接真实 Publisher/Consumer；来源字符串不能替代认证；消费者去重与跨进程验收未完成，发布 NO_GO。**

## Day 83 午练：持久策略版本水位与 SQLite CAS（候选）

在 Day 83 早课的可信水位合同上新增 `SQLiteRecoveryWriterTrustWatermarkStore`，使用 SQLite `BEGIN IMMEDIATE` 实现两个连接的持久化 `(deploymentId, revision, policySha256)` CAS。`bootstrapRecoveredWriterTrust` 先校验受信 Source 提供字节的 SHA-256、策略自身有效期和指纹列表，再 CAS，支持重启时同版本同摘要的精确重放；旧 revision、同版换摘要、缺失锚、Source 故障保持 Fail Closed。运行 `npm run test:recovery-writer-trust-watermark-sqlite`。详见 `docs/day83-noon-trust-watermark-sqlite.md`。该实验不实现真实策略签名、生产共享策略权威、活跃实例即时撤权、旧 Writer OS 挂载隔离或真实 ACK；**生产 NO_GO**。

## Day 87 早课：采集器 Ed25519 身份与原始字节绑定（隔离候选）

在 Day 86 的部署证据合同上增加 Ed25519 公钥 pin、签名原始 payload、raw artifact SHA-256 校验，并把 release/host/mount namespace/一次性 challenge/时间窗写入签名声明。运行 npm run test:recovery-writer-collector-attestation。测试密钥仅在进程内生成。该合同没有真实主机采集器、一次性 nonce 持久消费、受信密钥分发和真实生产 OS 证明。参见 docs/day87-morning-collector-attestation.md，生产 NO_GO。

## Day 87 晚练：持久 Challenge 防重放与 Collector Key 撤销（隔离候选）

复用 Day 87 Ed25519 验签函数，新增 `SQLiteWriterCollectorChallengeStore`。在受信控制面**预置公钥的实验前提下**，SQLite 存储 192-bit 随机挑战、release/host/mount namespace/collector key 绑定和过期时间；`verifyAndConsume()` 使用同库 `BEGIN IMMEDIATE` 将验签与首次消费线性化，两个连接和重启后均不得重放。撤销旧 key 的写入与消费争用同一写锁，轮换到独立预置的新 key 不会复活旧报告。

运行 `npm run test:recovery-writer-collector-challenge-store`；详见 `docs/day87-evening-collector-challenge-store.md`。签名来自一次性测试私钥，现有 provisioning/issue/revoke 是**实验管理 API**而非经过认证的生产控制面；没有真实主机隔离或可信 Consumer ACK，`publishAuthorized=false`，发布 **NO_GO**。

## Day 88 午练：受限管理服务与原子持久审计（隔离候选）

新增 `IsolatedCollectorControlPlaneService`，请求对象不接受客户端自报的认证 Peer，使用服务端注入的测试身份解析器来执行 Day 88 早课授权审查。管理操作与持久 `recovery_writer_collector_control_audit` 审计同属一笔 SQLite `BEGIN IMMEDIATE` 事务；审计写入失败时操作回滚，同 requestId 成功重试不重复签发，跨身份/参数冲突 HOLD；Day 87 单次消费逻辑保持不变。验证 `npm run test:recovery-writer-control-plane-service`，参见 `docs/day88-noon-collector-control-plane-service.md`。

**提醒：旧 Day 87 Lab Store 的直接管理方法仍是绕过路径；本地解析器不是 mTLS、数据库审计不防直接 SQL 篡改。未完成生产 OS 身份隔离、旧 FD 排空和真实 Consumer ACK。生产 NO_GO。**


## Day 88 晚练：控制面旁路与审计锚点（隔离反例）

新增 `src/runtime/recovery-writer-collector-control-audit-review.ts`，在一次性 SQLite 上以外部测试变量中留存的 SHA-256 快照复核持久审计、key 状态和挑战关系。负向实验明确证明 Day 87 公共 `issueChallenge()` / `provisionLabTrustedKey()` 仍可以绕开 Day 88 服务入口、产生无审计变更；数据库直写可篡改同库审计。两个 SQLite 连接的撤销先于消费、消费先于撤销顺序分别产生 HOLD 与一次性消费结果。

`npm run test:recovery-writer-control-plane-boundary`，详见 `docs/day88-evening-control-plane-release-boundary.md`。**这一测试的 PASS 包含“旁路确实存在”的负向反例。** 快照锚点仅为临时内存值，未认证；不能证明生产可信审计、旧 FD/挂载隔离或 mTLS。生产 **NO_GO**。


## Day 90 午练：局部 Linux 实验不能升级发布证据 PASS

Day 90 noon 的 src/runtime/recovery-writer-cutover-local-evidence.ts 将 Day 86 临时子进程的真实 /proc 可写 FD、Day 89 一次性 Linux UID 新打开拒写实验视为**局部实验信号**，关联至双时点覆盖矩阵。每个 host × phase × check 单元都保持 UNKNOWN（2 主机 × 2 阶段 × 7 检查 = 28 个 UNKNOWN）。不创建任何虚构的签名主机收据。

运行 npm run test:recovery-writer-cutover-local-evidence 需要 Linux + Node 22；设置 DAY90_ENABLE_DAC_LAB=1 时额外在一次性 CI/VM 中运行 sudo/setpriv 的 Day 89 实验（CI 已启用）。结果仍为 HOLD，publishAuthorized=false。参见 docs/day90-noon-cutover-local-evidence.md。生产 NO_GO。


## Day 92 早课：受信 Inventory 冻结的字节身份（仍 NO_GO）

新增 `planDay92InventoryFreezeCandidate()`，复用 Day 91 只读 Inventory 审核，以稳定的 domain-separated SHA-256 生成**候选**冻结清单指纹；host 遍历顺序不影响摘要，attempt/revision/namespace/时间窗变化会改变摘要。缺失、重复、漂移和过期拒绝，完整匹配也不意味着来源受信。运行 `npm run test:recovery-writer-inventory-freeze`，见 `docs/day92-morning-authenticated-inventory-freeze.md`。真实部署控制面认证、独立冻结 CAS、签名与 OS/ACK 证据尚未落地，`publishAuthorized=false`，**生产 NO_GO**。


## Day 92 午练：Inventory 冻结 CAS 与不可复活的 attempt（隔离实验）

新增 `SQLiteDay92InventoryFreezeStore` 与 `Day92IsolatedInventoryFreezeService`：基于 Day 91 候选校验和 Day 92 规范化 SHA-256，使用 SQLite `BEGIN IMMEDIATE` 实现 attempt 唯一冻结、精确重放、同 attempt 换内容冲突和 version+digest 的 invalidate CAS。重新部署必须创建新 attempt；两连接、关闭重开、漂移与冲突测试：`npm run test:recovery-writer-inventory-freeze-cas`。参见 `docs/day92-noon-durable-inventory-freeze-cas.md`。

**内存来源未认证，控制库未与旧 Worker 物理隔离；无真实 OS 证据、Consumer ACK、独立审计锚点。所有返回 `publishAuthorized=false`，生产 NO_GO。**

## Day 92 晚练：冻结记录、证据链与危险回滚（NO_GO）

新增 `reviewDay92FrozenCutoverBoundary()`，将 Day 92 午练 SQLite 不可变冻结与 Day 91 三源证据审查组合，固定 HOLD。测试一次性 SQLite 的事务回滚、重启、同库直写篡改、version pin、CAS 作废及危险 SQL 回滚复活。回滚后旧 pin 可能再次匹配，**这正是未保护外部单调水位的缺口，不是成功堵漏**。

运行 `npm run test:recovery-writer-inventory-freeze-release-boundary`；见 `docs/day92-evening-freeze-evidence-release-boundary.md`。既无权威来源认证、OS 写权限独立隔离、真实 Host ACK，也无可信外部审计/水位，生产 NO_GO。

## Day 94 早课：签名 Audit Gateway 合同与受信来源边界（NO_GO）

新增 `reviewDay94AuditGatewayCandidate()`：为每次审计查询生成服务端随机 challenge，响应绑定 deployment/release/attempt、checkpoint、sequence 与 event hash，并按固定 v1 编码验证临时 Ed25519 公钥对应的签名；过期、错绑、重放、断连和伪造来源字段全部 HOLD。运行 `npm run test:recovery-writer-audit-gateway-contract`，详见 `docs/day94-morning-authenticated-audit-gateway-contract.md`。

**当前公钥 pin 和 Transport 仍由实验调用方注入，不代表生产受信服务端身份，也不能证明 latest head 或防止同域双回滚。** `authenticatedExternalAnchorCount=0`，`publishAuthorized=false`。真实 mTLS/IAM、不可回滚水位和 OS/ACK 证据缺失，生产 **NO_GO**。


## Day 94 午练：Gateway 身份配置与签名高水位钉住（隔离 NO_GO）

新增 `reviewDay94PinnedGatewayWatermark()`（`src/runtime/recovery-writer-audit-gateway-pinned-watermark.ts`），直接复用 Day 94 早课 Ed25519/Challenge 验签，将**服务端预配置**的网关 peerId、公钥 SPKI 摘要和最低 sequence/eventHash 与**通道观察**到的身份分别校验。真实签名有效但 sequence 从 2 倒退至 1、同水位异 hash、Manifest 漂移、伪造 claimedPeerId 均 HOLD；签名和身份都匹配仍是实验候选。运行 `npm run test:recovery-writer-audit-gateway-pinned-watermark`，说明见 `docs/day94-noon-gateway-pinned-watermark.md`。

**注意：读取策略和观测 peer 的 Adapter 都是注入的隔离夹具；没有生产 mTLS/IAM、独立无法回滚的权威水位和实际 OS/Consumer ACK。始终 `authenticatedExternalAnchorCount=0`、`publishAuthorized=false`、生产 NO_GO。**

## Day 95 午练：Gateway 密钥生命周期与策略双读（隔离 NO_GO）

复用 Day 94 验签与水位检查；新增 `reviewDay95GatewayLifecycle()`，检查策略 epoch、在线密钥状态/时间窗、累积撤销指纹、冻结水位和前后快照一致性。运行 `npm run test:recovery-writer-audit-gateway-key-lifecycle`，见 `docs/day95-noon-gateway-key-lifecycle-fence.md`。基线与 Reader 仍为注入夹具；双读不等于原子授权，生产 NO_GO。

## Day 95 晚练：生命周期审查与发布证据阻断（隔离 NO_GO）

新增 `reviewDay95LifecycleReleaseBoundary()`，组合 Day 93 来源证据审查和 Day 95 生命周期审查（内部复用 Day 94 网关验签）。一次正常审查仅查询网关一次、读取策略两次。旧密钥撤销竞态、错误换钥、稳定过期策略和合成 Host/ACK 不授予发布权。运行 `npm run test:recovery-writer-audit-gateway-lifecycle-release-boundary`，见 `docs/day95-evening-gateway-lifecycle-release-boundary.md`。双读与并行来源审查不提供原子授权；生产 NO_GO。

## Day 96 午练：原子条件签发与资源端 fencing（隔离 NO_GO）

`SQLiteDay96AtomicAuthorizationLab` 在一次性 SQLite 中执行完整策略 CAS、资源水位推进、一次性能力、条件消费、模拟写入及回执；撤销与资源水位同事务推进，旧 Worker 即使抢在新写入前也会被拒绝。测试双连接、事务故障与重启重放：`npm run test:recovery-writer-atomic-authorization-fence`。见 `docs/day96-noon-atomic-authorization-fence-lab.md`。Day 95 发布阻断不变，无真实身份或外部副作用；`publishAuthorized=false`，生产 NO_GO。

## Day 96 晚练：原子授权实验与发布诊断（隔离 NO_GO）

`reviewDay96AtomicReleaseBoundary()` 复用 Day 95 发布审查，将 Day 96 同库 fencing 实验结果标记为未认证诊断，不调用签发、撤销或消费写入口。验证旧 fence 拒绝、正常模拟写入、撤销后历史回执重放、伪造实验结果、策略竞态与生产提前拒绝。运行 `npm run test:recovery-writer-atomic-authorization-release-boundary`；见 `docs/day96-evening-atomic-authorization-release-boundary.md`。本地原子性不是跨服务授权，生产继续 NO_GO。

### Day 97 — Remote revocation barrier (isolated NO_GO)

Separate controller/resource SQLite domains: durable per-target commands, ACK replay, deployment/resource floor, pending coverage and simulated current-head confirmation. No real transport identity or production authority. See [lab notes](docs/day97-noon-remote-revocation-barrier-lab.md).

```bash
npm run test:recovery-writer-remote-revocation-barrier
```

## Day 97 晚练：跨事务域撤销屏障与发布诊断（隔离 NO_GO）

`reviewDay97RemoteRevocationReleaseBoundary()` 复用 Day 96 只读审查，分别统计候选资源覆盖、ACK 与匹配 head；旧模拟副作用保留对账阻断。候选完全一致也不是来源认证或发布许可。运行 `npm run test:recovery-writer-remote-revocation-release-boundary`，见 [工程文档](docs/day97-evening-remote-revocation-release-boundary.md)。

## Day 98 午练：撤销后在途副作用对账（隔离 NO_GO）

`classifyDay98InflightEffect()` 对绑定的候选回执按同资源 journal ordinal 分类；`summarizeDay98InflightInventory()` 拒绝重复 effect ID 和 provider/idempotency key。UNKNOWN 与已执行但顺序未知分别保留，不自动重发，不修改历史 Ledger 或授权。运行 `npm run test:recovery-writer-inflight-effect-reconciliation`，见 [工程文档](docs/day98-noon-inflight-effect-reconciliation.md)。

### Day 98 evening / Week 14 checkpoint

`reviewDay98InflightReleaseBoundary()` composes Day 97 diagnostics and Day 98 candidate classifications without authorizing writes or resending commands. See [integration notes](docs/day98-evening-inflight-release-boundary.md) and [Week 14 checkpoint](docs/week14-checkpoint.md). Run `npm run test:recovery-writer-inflight-release-boundary`. Production remains NO_GO.

### Day 99 noon — Historical evidence archive (isolated NO_GO)

Current scoped archive grant, frozen historical attribution, candidate evidence + audit transaction; no terminal writes or resend. See [lab contract](docs/day99-noon-historical-evidence-archive.md). Run `npm run test:recovery-writer-historical-evidence-archive`.

### Day 99 evening — Historical evidence archive diagnostics (isolated NO_GO)

`reviewDay99HistoricalEvidenceArchiveReleaseBoundary()` composes Day 98 and compares internal candidate archive snapshots with frozen intents and terminal observations. It detects coverage mismatches, digest/encoding conflicts and distinct terminal candidates without exposing a production read API or granting dispatch authority. See [integration notes](docs/day99-evening-historical-evidence-archive-release-boundary.md). Run `npm run test:recovery-writer-historical-evidence-archive-release-boundary`.

### Day 100 noon — Durable resource journal (isolated NO_GO)

Day 97 resource mutations and journal events share one SQLite transaction. Bound event lookups preserve original ordinals across replays and restarts; legacy rows without journal coverage remain unresolved. Run `npm run test:recovery-writer-durable-resource-journal`. See [lab notes](docs/day100-noon-durable-resource-journal.md). No production authority.

### Day 100 evening — Journal-backed candidate reconciliation (isolated NO_GO)

`observeDay100Journal()` uses a paired local transaction and explicit frozen fixture mapping; missing events remain unresolved, never final absence. Day 99 integration additionally exercises persisted ordinals. Run `npm run test:recovery-writer-resource-journal-reconciliation` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`. See [integration notes](docs/day100-evening-resource-journal-reconciliation.md).

### Day 101 noon — signed Provider receipt (isolated NO_GO)

- [Contract and limits](docs/day101-noon-provider-receipt-contract.md)
- `npm run test:recovery-writer-provider-receipt-contract`

### Day 101 evening — Provider receipt / journal / archive comparison (isolated NO_GO)

`reviewDay101ProviderReleaseBoundary()` compares a verified-in-fixture event digest with the local candidate and retains all prior release blockers. Run the Day 101 receipt contract and Day 99 archive release boundary integration tests. See [integration notes](docs/day101-evening-provider-receipt-release-boundary.md).

### Day 102 noon — Durable query-only reconciliation queue (isolated NO_GO)

`SQLiteDay102ReconciliationQueueLab` provides per-effect frozen binding, scoped grant CAS, leased query attempts, bounded retry and manual review. Run `npm run test:recovery-writer-reconciliation-queue`. See [lab notes](docs/day102-noon-reconciliation-queue.md). No Provider execution or production authority.

### Day 102 evening — Leased original-receipt queries and release diagnostics (isolated NO_GO)

`reviewDay102QueueReleaseBoundary()` validates explicit frozen inventory coverage, claims the durable query queue, checks its lease before each original-receipt query, and reuses Day 101 diagnostics without a second Provider call. Existing blockers remain; completion still checks lease and grant. Run `npm run test:recovery-writer-reconciliation-queue` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`. See [integration contract](docs/day102-evening-reconciliation-queue-release-boundary.md). Production remains NO_GO.

### Day 103 noon — Scoped reconciliation metrics (isolated NO_GO)

`SQLiteDay102ReconciliationQueueLab.observe()` reads queue and audit in a single local transaction; `projectDay103Metrics()` validates frozen coverage and calculates backlog, age, current expired-lease ratio, due counts and windowed events. Invalid snapshots return null metrics. Run `npm run test:recovery-writer-reconciliation-observability`. See [lab notes](docs/day103-noon-reconciliation-observability.md).

### Day 103 evening — Advisory reconciliation monitoring (isolated NO_GO)

`attachDay103Observability()` samples the existing queue without rerunning the Provider worker; keeps all prior blockers and adds fixed advisory alert codes. See [integration notes](docs/day103-evening-reconciliation-observability-release-boundary.md). Run the Day 103 metrics and Day 99 archive release boundary tests. Production remains NO_GO.

### Day 104 noon — durable advisory alert lifecycle (NO_GO)

- [Lifecycle contract](docs/day104-noon-alert-lifecycle.md)
- `npm run test:recovery-writer-alert-lifecycle`

### Day 104 evening — advisory incident ACK (isolated NO_GO)

`attachDay104AlertLifecycle()` consumes an existing Day 103 monitoring report, with no extra Provider queries. `SQLiteDay104AlertLifecycleLab.acknowledge()` checks a separate scoped grant and incident episode/revision, stores ACK and audit atomically, and leaves the incident open. See [integration notes](docs/day104-evening-alert-lifecycle-release-boundary.md). Run `npm run test:recovery-writer-alert-lifecycle` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`. No production authority.

### Day 105 — advisory release acceptance matrix (Week 15)

- [Morning contract](docs/day105-morning-release-acceptance-matrix.md)
- [Noon projection and tests](docs/day105-noon-release-acceptance-matrix.md): `npm run test:recovery-writer-release-acceptance-matrix`. Historical CI, fixture observations and production evidence are separate; release remains NO_GO.

### Week 15 checkpoint — Day 105 evening (isolated NO_GO)

[Integration and Week 15 checkpoint](docs/day105-evening-week15-checkpoint.md). The existing Day 99 composite regression now projects Day 105 from already collected Day 100–104 fixture reports; tests assert no extra Provider query, unchanged observed queue/incident state, preserved blockers and fixed HOLD. Run `npm run test:recovery-writer-release-acceptance-matrix` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`. Week 16 begins with reproducible evidence manifests, not production enablement.


### Day 106 — Reproducible acceptance evidence
- [Manifest contract and integrity checks](docs/day106-noon-evidence-manifest.md)
- `npm run test:recovery-writer-evidence-manifest` (isolated lab, NO_GO)

### Day 106 evening — Evidence manifest integration (isolated NO_GO)

The existing composite fixture exports Day 105 acceptance evidence without another Provider query or incident sample. Repeatability, altered bytes, unavailable observations, self-consistent replacement and production no-read checks are covered; provenance remains unverified. See [integration notes](docs/day106-evening-evidence-manifest-integration.md). Run `npm run test:recovery-writer-evidence-manifest` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`.

### Day 107 — independent lab evidence anchor (NO_GO)

- [Noon contract and reproduction](docs/day107-noon-evidence-provenance.md)
- `npm run test:recovery-writer-evidence-provenance`
- Current lab anchor match is not execution provenance or release authorization.

### Day 107 evening — independently pinned evidence integration (isolated NO_GO)

The Day 99 composite regression pins a designated Day 106 bundle before checking candidates, rejects stale revision and substituted digest/source, and preserves unknown observations under a separate current anchor. Production inputs are not read. Existing query and state snapshot assertions still apply. See [integration notes](docs/day107-evening-evidence-provenance-integration.md). Run `npm run test:recovery-writer-evidence-provenance` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`. Lab provisioning is not real attestation or durable anti-rollback; production remains NO_GO.

### Day 108 noon — fail-closed lab deployment boundary (NO_GO)

[Contract and reproduction](docs/day108-noon-deployment-boundary.md). Explicit mock/test lab profile, generic readiness, lazy trusted fixture factory and Day 107 evidence verification are separate stages. Run `npm run test:recovery-writer-deployment-boundary`. Production is rejected before input access; this is not OS isolation or actual deployment.

### Day 108 evening — deployment boundary integration (isolated NO_GO)

The existing Day 99 composite regression supplies the Day 107 fixture inputs only after explicit lab configuration and readiness pass. Production and unknown modes do not read env or invoke the factory; valid, expired and unavailable evidence are distinguished without new Provider calls. See [integration notes](docs/day108-evening-deployment-boundary-integration.md). Run `npm run test:recovery-writer-deployment-boundary` and `npm run test:recovery-writer-historical-evidence-archive-release-boundary`. No production startup, automatic resend or OS isolation claim.


### Day 114 — bounded text provider conformance (isolated NO_GO)

- [Adapter](docs/day114-noon-provider-adapter.md) and [single-attempt conformance](docs/day114-evening-provider-conformance.md).
- `npm run test:provider-adapter`; `npm run test:provider-conformance`. Default factory stays mock. Local single-use reservation and typed no-retry/no-fallback are not durable paid-runtime admission or billing settlement. Real smoke/E2E NOT_RUN; production NO_GO.

### Day 115 — tool-using E2E and business outcome (isolated NO_GO)

- [E2E regression](docs/day115-noon-e2e-regression.md) and [business outcome verification](docs/day115-evening-business-outcome.md).
- `npm run test:day115-e2e`; `npm run test:runtime-integration`. Single fresh read only; completed dialogue is not business success, cache or external writes require independent evidence. Live E2E NOT_RUN; production NO_GO.

### Day 116 — durable lookup evidence (synthetic NO_GO)

[Audit reopen](docs/day116-noon-durable-evidence.md) and [recovery outcome](docs/day116-evening-recovery-outcome.md). Run `npm run test:day115-e2e` and `npm run test:runtime-integration`. Read-only scoped projection and audit identity are checked after reopening; unknown/missing evidence rejects. Separate transactions, no actual process-crash proof, no remote effect or production authorization.

### Day 117 — process crash and negative recovery replay (synthetic NO_GO)

[Crash matrix](docs/day117-noon-process-crash.md) and [replay verification](docs/day117-evening-recovery-replay.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Four disposable writer SIGKILL barriers, nine negative persistent-evidence variants, replay and logical row-content checks. No remote effect, cryptographic integrity, OS read-only recovery, or production authorization claim.

### Day 118 — read-only evidence snapshots (synthetic NO_GO)

[Read-only recovery](docs/day118-noon-readonly-recovery.md) and [snapshot regression](docs/day118-evening-snapshot-consistency.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Shared transaction helper, WAL interleaving, write denial and rollback tests; legacy writable recovery remains. No OS isolation, independent provenance or current authorization claim.

### Day 119 — anchored lookup evidence and Week 17 checkpoint (synthetic NO_GO)

[Anchor design](docs/day119-morning-independent-evidence-anchor.md), [anchored recovery](docs/day119-noon-anchored-recovery.md), [provenance regression and checkpoint](docs/day119-evening-week17-checkpoint.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Coherent rewrite and logical rollback regression; fixed independent lab head, not actual attestation or durable anti-rollback. Production NO_GO.

### Day 120 — traceable baseline and gap closure (candidate only, production NO_GO)

[Acceptance inventory](docs/day120-morning-acceptance-inventory.md) and [gap closure](docs/day120-evening-acceptance-gap-closure.md). Verified code SHA fc3a085: seven baseline commands passed, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false (Baseline Evidence #50473476675). Fixture readiness/permission correction and four stale generated files removed; no production policy change. The documentation commit is not covered by the prior SHA's report. Historical generated-file inventory and independent trust/real provider remain open.

### Day 121 — independent authority port and failure regression (synthetic NO_GO)

[Authority contract](docs/day121-morning-independent-authority-contract.md) and [failure regression](docs/day121-evening-authority-failure-regression.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Bounded caller wait, pinned scope/candidate and report identity, positive SQL spy control, timeout with late resolve/reject, no SQL on authority rejection. Legacy recovery entry points remain; no authentication, persistent anti-rollback, actual remote service or production authorization claim.

### Day 122 — authenticated lookup and replay regression (synthetic NO_GO)

[Signed authority design](docs/day122-morning-authenticated-authority-response.md) and [signature/replay regression](docs/day122-evening-signature-replay-regression.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Pinned Ed25519, request nonce, signed scope, pre-read response validity, late response rejection; fresh signature on a rolled-back revision remains an explicit counterexample. No persistent watermark or production authorization.

### Day 123 — durable lookup watermark and rollback regression (synthetic NO_GO)

[Watermark design](docs/day123-morning-persistent-trusted-watermark.md) and [restart/rollback regression](docs/day123-evening-restart-rollback-regression.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Day 83 CAS reused with signed lookup; reopen, competing CAS, closed trust store, late response and per-file SQL probes. Both-file rollback remains an explicit accepted counterexample. Code SHA 17c5aa8: seven baseline checks PASS, CANDIDATE_PASS, publishAuthorized=false. No production authorization or independent monotonic root.

### Day 124 — signed external monotonic root (synthetic NO_GO)

[Root design](docs/day124-morning-independent-monotonic-trust-root.md) and [failure regression](docs/day124-evening-independent-root-failure-regression.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Independent signed root, no local fallback, root receipt pre-read validity, replay, timeout with late commit, and root rollback negative control. In-memory fixture only; no deployed external root or production authorization.

### Day 125 — authenticated root ingress (synthetic NO_GO)

[Ingress design](docs/day125-morning-authenticated-root-ingress.md) and [revocation regression](docs/day125-evening-unauthorized-advance-revocation-regression.md). Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Client signature, scope ACL, exact pin permit, nonce admission, audit ACL revision, revoke-before/after, post-commit receipt failure and lost-nonce negative control. In-memory fixture only; no production authorization, durable replay protection or deployed independent root.

### Day 126 / Week 18 — durable root admission and checkpoint (synthetic NO_GO)

[Regression and Week 18 checkpoint](docs/day126-evening-durable-replay-crash-regression.md). Same-transaction ACL/permit/nonce/watermark/audit; fault injection, competing write lock, post-commit receipt failure, close/reopen replay, cross-connection revocation and whole-root rollback negative control. Run `npm run test:day117-crash` or `npm run test:runtime-integration`. No deployment or root anti-rollback claim; verify CI by code SHA.

### Day 127 — sealed root recovery startup (synthetic NO_GO)

[Startup design](docs/day127-morning-root-recovery-integrity.md) and [stale root regression](docs/day127-evening-stale-root-recovery-regression.md). Canonical seven-table digest, pinned witness challenge and sealed/no-pending proof, second digest, closed-file rollback, same-count edits, invalid proof, late witness and TEMP shadow regression. Run `npm run test:day117-crash` or `npm run test:runtime-integration`; verify CI by code SHA 458621f. Offline fixture only; no online seal coordination, enforced exclusive ownership, bypass migration or production authorization.

### Day 128 — nonce retention and capacity (synthetic NO_GO)

[Retention regression](docs/day128-evening-clock-rollback-capacity-regression.md). Opt-in v2 time floor, bounded pruning, persistent replay history, rollback/reopen and sealed startup checks, 10000 audit hard cap. Run `npm run test:day117-crash` or `npm run test:runtime-integration`; verify CI by code SHA fdbdc95. No v1 migration, online seal coordination, trusted clock, history archival or production authorization.

### Day 129 — independent audit anchor epoch lab (synthetic NO_GO)

[Design](docs/day129-morning-independent-audit-anchor.md) and [unsealed crash regression](docs/day129-evening-unsealed-crash-regression.md). Same-snapshot audit prefix and full digest, durable OPEN/SEALED CAS, child SIGKILL boundaries, root-only rollback, dual-file rollback negative control, competing CAS and lost acknowledgements. Run `npm run test:day117-crash` or `npm run test:runtime-integration`. Verify CI by code SHA 8e75353. No independent remote custody, fencing, crash reconciliation or production authorization.

### Day 130 — transactional client key and permit lifecycle (synthetic NO_GO)

[Design](docs/day130-morning-key-rotation-permit-lifecycle.md) and [rotation regression](docs/day130-evening-rotation-revocation-regression.md). Opt-in v3, explicit approved scopes, retained historical key IDs and nonce history, atomic cutover and permit revocation, dual audit prefixes. Persistent fault/reopen tests in the existing Day 117 matrix; verify CI by code SHA 3a3df66. No root key migration, production IAM or independent anchor custody.

### Day 131 — signed admin commands and persistent authorization regression (synthetic NO_GO)
[Design](docs/day131-morning-authenticated-admin-commands.md) and [regression](docs/day131-evening-admin-authorization-regression.md). Opt-in v3 command gate, trusted issuer/kind/target, epoch + operation ID, ACL revision, time floor, atomic evidence and persistent replay/rollback tests in the existing Day 117 matrix. Check CI at code SHA e56f03b. No production IAM, policy-content pin, independent anchor custody or historical signature replay.

### Day 132 — pinned administrator policy and substitution regression (synthetic NO_GO)
[Design](docs/day132-morning-admin-policy-content-binding.md) and [regression](docs/day132-evening-policy-substitution-regression.md). Canonical SPKI-based policy digest, persistent independent pin, v2 signed command, immutable snapshot, persisted substitution and compatibility tests in the existing Day 117 matrix. Verify CI at code SHA d30674f. No policy migration, remote anchor custody, production fencing or historical signature replay.

### Day 133 / Week 19 — governance-authorized policy transition (synthetic NO_GO)
[Design](docs/day133-morning-authorized-policy-transition.md) and [persistent regression / Week 19 checkpoint](docs/day133-evening-transition-regression.md). Independent governance signature, anchor-local certificate/pin transaction, historical epoch ownership, A→B→A generations, fault/reopen and tamper regression in the existing Day 117 matrix. Verify evening CI at code SHA 516bbc1. No old-anchor migration, remote custody, historical management signature replay, production fencing or OPEN reconciliation.

### Day 134 / Week 20 — historical administrator signature verification (synthetic NO_GO)
[Design](docs/day134-morning-historical-admin-signature-verification.md) and [persistent regression](docs/day134-evening-historical-signature-regression.md). Pinned v2 and transition modes verify historical Ed25519 signatures, policy epochs, static scopes, audit rows and STAGE proof before OPEN. Persistent wrong-key, migration-only epoch, row mismatch and future-epoch startup tests; expiry positive controls. Check CI at code SHA 33ac4f7. No historical execution-time proof, semantic replay, remote custody, production fencing or OPEN reconciliation.
