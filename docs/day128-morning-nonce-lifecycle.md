# Agent AI 工程师 · Day 128 早课｜Nonce Lifecycle & Capacity Boundary：过期的 nonce，什么时候才能安全删除？

**2026-12-27｜Week 19 / Day 128｜学习时间：20～25 分钟**

阿森，昨天我们给独立根加上了离线恢复启动门禁。今天解决一个更实际的问题：如果每次合法观察都永久保存 nonce，运行到第 10001 次请求时，服务就可能因为容量耗尽而拒绝正常业务。但直接删除旧记录，又可能让已经消费的请求重新生效。今天研究如何在这两者之间建立安全边界。

## 一、工程起点（3 分钟）

本次回读 main 的 [12853f2](https://github.com/qianduandaren-oss/AgentAIwechat/commit/12853f237d79f0bf378edb1756dd17c9dcd51c82)、root-ingress.ts、root-recovery-startup.ts、README 与 Day 127 晚练归档。Day 128 三个文章路径均返回 404，因此从早课开始。

[Runtime Tests #51931581133](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51931581133) 和 [Baseline Evidence #51931581018](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51931581018) 均已完成且成功。原始 baseline job 160561624609 日志于北京时间 12 月 26 日 18:00:38 记录：报告绑定完整 SHA，七项退出码均为 0，evidenceValid=true，CANDIDATE_PASS，publishAuthorized=false。[Artifact #17906135804](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51931581018/artifacts/17906135804) 已核对上传日志，未独立下载复算摘要。

当前实现的三个约束：

| 组件 | 当前约束 |
|---|---|
| root-ingress.ts | 请求最大有效期 60000 ms；签名客户端默认 30000 ms |
| root_nonces | (client_id, nonce) 主键；容量 10000；无清理 |
| root_admission_audit / startup | 审计同样具有 (client_id, nonce) 唯一约束；恢复摘要要求 nonce 与审计一一对应，每张表最多 10000 行 |

因此只写一条 DELETE 语句，不仅无法解决长期容量，还会破坏 Day 127 恢复校验。

## 二、核心概念：有效期、保留期和可信时间（6 分钟）

RFC 9421 §7.2.2 说明签名覆盖、nonce 和时间窗口可以结合起来抵御重放；本项目借鉴其原则，并非实现 HTTP Message Signatures 标准。参考 [RFC 9421](https://www.rfc-editor.org/rfc/rfc9421.html#section-7.2.2)。

假设一份签名请求 issuedAt=0、expiresAt=30000（相对实验毫秒）。现有协议只在 issuedAt ≤ now < expiresAt 时接受请求。

如果服务在 30000 ms 时删除 nonce，而系统时间随后回到 20000 ms，那么旧签名在时间检查中又会被认为有效。若所有消费证据同时丢失，就出现重放缺口。

| 概念 | 工程含义 |
|---|---|
| Signature lifetime | 签名请求能被接受的时间范围 |
| Replay retention | 防重放记录需要保留多久 |
| Trusted time floor | 已可信确认的时间下界；之后的准入不得使用更早时间 |
| Audit retention | 保存历史提交事实的独立策略，不等于 nonce 缓存的 TTL |

今天拟采用保守实验规则：可信维护时刻 T，保留缓冲 G=5000 ms，只清理 expiresAt ≤ T-G 的热 nonce；同时持久记录 floor=T。后续每次准入使用可信时钟，若 now < floor，则拒绝，而不是把 now 强行改成 floor 后继续。5000 ms 是教学策略，不是标准规定，也不能修复不可信时钟。

举例：请求 30 秒过期，35 秒时可信维护才允许移出热表。若随后时钟退回 20 秒，则拒绝准入；恢复至 35 秒后，旧签名仍过期。新的有效请求必须使用新的 nonce。

注意：同一个 clientId 可能重新签署具有新有效期、但 nonce 相同的请求。因此单凭旧请求过期，并不能证明 nonce 标识可以重新使用。本实验仍禁止同 clientId 下的 nonce 重用，保留审计唯一约束并显式检查历史消费记录。

## 三、工程方案：热防重放记录与历史审计分离（8 分钟）

在现有 root-ingress.ts 与 root-recovery-startup.ts 基础上拟定 schema v2，不覆盖 v1，也不让 v1 的封存证明自动授权 v2。

```text
可信时钟 / 维护授权
          |
          v
BEGIN IMMEDIATE
  检查时间下界、维护权限与批次上限
  持久推进 time floor
  删除已安全过期的热 nonce（有界批次）
  保留准入审计及历史消费标识
COMMIT
          |
          v
新版本逻辑摘要 -> 独立见证重新封存
```

维护事务与准入事务共享同一个 SQLite 写边界。正常准入在事务内读取当前 floor，完成时效、身份、ACL、精确许可及热表/历史审计去重检查，再执行原有写入。清理失败时 floor 与删除必须一起回滚；不得删除仍有效的 nonce 来腾空间。

v2 审计需保存 expires_at，以支持证明被清理的热记录确已过期；旧审计可从仍完整关联的 v1 nonce 回填。启动门禁改为验证热记录与审计的对应关系，以及缺失热记录的历史审计满足已持久化的清理时间下界及保留策略。摘要覆盖新字段、schema、完整历史及当前热集合。版本迁移需要可信运维、旧状态验证和重新封存；不能在启动旧备份时自行迁移并赋予信任。

时间下界本身不是可信时钟：错误的未来时间可能导致提前清理和拒绝服务。实验使用可控时钟，拒绝回退；生产需要独立可信时间来源、异常前跳检测以及恢复后的下界保护。若根库连同 floor 一起回滚，仍须依赖独立恢复证据。

## 四、容量估算与验收目标（4 分钟）

假设最大有效期 60 秒、保留缓冲 5 秒、维护周期 5 秒。正常稳定流量下，热记录保留的保守估算窗口为 70 秒，热表条数约为请求速率 × 70。

| 合法请求速率 | 估算热记录 | 10000 容量 |
|---:|---:|---|
| 10 次/秒 | 700 | 有余量 |
| 50 次/秒 | 3500 | 有余量 |
| 100 次/秒 | 7000 | 有余量 |
| 200 次/秒 | 14000 | 不足 |

这是容量规划估算，不是压测结果。突发请求、维护失败、批量不足都会抬高实际占用；达到硬上限仍应 fail closed。尤其要注意：v1 审计和启动摘要同样受 10000 行约束。即使热 nonce 清理成功，也不能宣称长期服务容量问题已经解决。今天先保留完整审计并维持总量门禁，后续研究独立审计锚和归档协议，再扩大受控容量。

| 待验收场景 | 预期 |
|---|---|
| 未过期或处于缓冲期的 nonce | 保留 |
| 已满足清理条件 | 热记录删除，审计保留 |
| 删除后重放旧签名 | INGRESS_EXPIRED |
| 新签名复用历史 nonce | INGRESS_REPLAY |
| 清理后时钟回退 | 拟定 INGRESS_CLOCK_ROLLBACK |
| 维护事务故障 | floor 与删除均回滚 |
| 无安全可清理项且达到容量 | INGRESS_CAPACITY |
| 清理后使用旧封存证明启动 | ROOT_RECOVERY_STATE_MISMATCH 或版本拒绝 |

上述为设计验收矩阵，尚未执行。

## 五、三个必须记住的点（2 分钟）

1. **nonce TTL 不是独立的安全策略。** 它依赖签名有效期、可信时间和明确的重用规则。
2. **清理事务必须与准入事务共享时间和状态边界。** 不能为了容量删除仍可重放的证据。
3. **热表减小不等于系统容量问题解决。** 审计历史、恢复摘要和归档协议也需要演进。

## 六、思考题（2 分钟）

签名在第 30 秒过期，可信维护在第 35 秒删除热 nonce。之后系统时钟退回第 20 秒。服务能否因为 nonce 已不存在就接受原请求？

参考答案：不能。后续准入应先检查持久可信时间下界，发现回退就拒绝。即使时间恢复，也必须检查签名有效期与历史消费记录。若数据库整体回滚，仍需要独立见证的恢复门禁。

## 七、今天的三段路线

| 时段 | 主题 | 目标 |
|---|---|---|
| 08:00 | Nonce Lifecycle & Capacity Boundary | 定义清理、时间与审计不变量 |
| 12:00 | Transactional Nonce Retention | 拟实现版本化持久时间下界与有界清理，保留 v1 |
| 18:00 | Clock Rollback & Capacity Regression | 拟验证过期边界、时钟回退、事务失败与恢复摘要 |

Day 128 不是 7 的倍数，不追加阶段总结。Day 133 晚练进行 Week 19 Checkpoint。

**今天最重要的收获：可以删除的是不再承担热防重放职责的记录，而不是证明请求曾经被消费的事实。**
