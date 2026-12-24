# Agent AI 工程师 · Day 125 早课｜Authenticated Root Ingress & Authorization：谁有权推进可信水位？

**2026-12-24｜Week 18 / Day 125｜学习时间：20～25 分钟**

阿森，昨天我们让 Agent 能够验证独立信任根的签名回执。今天反过来思考：独立根凭什么相信发来的推进请求？如果只有响应签名，没有请求鉴权，一个未授权的调用者可能把水位推进到异常高的版本，让所有正常恢复请求都被拒绝。这叫水位投毒，单调性反而会放大它的影响。

## 一、工程起点（3 分钟）

本次重新读取 main，起点为 [3e71011](https://github.com/qianduandaren-oss/AgentAIwechat/commit/3e71011f897b87b659b153bd6b1d556cdf5aa4d0)。昨天最终提交的 [Baseline Evidence #51304744156](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51304744156) 和 [Runtime Tests #51304744160](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51304744160) 均已完成且成功。回读 baseline job 158488460295 的原始日志，确认北京时间 12 月 23 日 18:04:25 的报告绑定该 SHA：七项 PASS、exitCode 均为 0、evidenceValid=true、CANDIDATE_PASS、publishAuthorized=false。

[对应基线报告 Artifact #17649758663](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51304744156/artifacts/17649758663)，已核对上传日志，未独立下载复算摘要。Day 124 晚练文章已回读；Day 125 三个文章路径本次开始时均返回 404。

## 二、核心概念：认证不等于授权（6 分钟）

| 安全机制 | 要回答的问题 |
|---|---|
| Authentication 身份认证 | 请求确实来自哪个调用者？ |
| Authorization 权限授权 | 该调用者可以对哪个 scope 执行什么操作？ |
| Evidence validation 证据验证 | 提议的 revision 与摘要真的获得权威认可吗？ |
| Atomic admission 原子准入 | 权限、一次性请求与水位更新能否在同一个受保护边界判断？ |

前端调用管理员 API 时，登录成功并不意味着可以修改所有租户的订单。独立根也一样：即使 Agent 持有合法客户端密钥，也不能因此获得任意 scope 或任意 revision 的推进权。

例如根当前为 revision 3。未经许可的请求提议 revision 999999。假如根只检查版本递增，就可能接受它；随后正常 revision 4 将因 ROLLBACK 被拒绝。不能通过降低水位来修复这个问题。

参考 [RFC 9421 HTTP Message Signatures（2024-02）](https://www.rfc-editor.org/rfc/rfc9421.html#section-7.2.2) 的签名覆盖与重放防护。今天借鉴其原则，设计独立的实验应用层签名协议，不声称实现 RFC 9421 或真实 mTLS。

## 三、工程设计：服务端准入门禁（7 分钟）

本次实际回读以下已有组件，优先复用其结构和安全原则：

| 既有代码或文档 | 可复用的设计 |
|---|---|
| recovery-writer-rpc-handler.ts（Day 81） | 原始 JSON 白名单，身份来自服务端认证而非请求自报 |
| docs/day88-noon-collector-control-plane-service.md | scope ACL、请求 ID、原子审计、重试前重新授权 |
| docs/day96-noon-atomic-authorization-fence-lab.md | 权限修订、资源水位与一次性能力的同事务检查 |
| recovery-writer-trust-watermark-contract.ts（Day 83） | 完整版本及内容承诺 |
| durable-lookup-authority.ts（Day 123） | 稳定 scope key 与 anchor 摘要 |
| external-root-lookup-authority.ts（Day 124） | RootRequest、独立根回执验签、有界等待 |

Day 124 的 RootRequest 已绑定 rootId、keyId、nonce、deploymentId、revision、policySha256，但当前 transport 没有实现服务端客户端认证。这里的 keyId 指根的回执密钥，不是客户端身份。

目标链路：

```text
Agent 签署观察请求（客户端密钥 C）
    |
服务端严格解析 + 固定公钥验签 + 时效
    |
当前 ACL：principal / rootId / scope / observe
    |
独立可信许可：精确 revision + 完整 digest
    |
同一原子边界：ACL 修订 / nonce / 水位 / 成功审计
    |
原子 compare-and-observe
    |
根签署回执（独立根密钥 B）
    |
Day 124 原回执验证与业务读取前复查
```

拟定客户端签名载荷（设计草案，不是已经实现的接口）：

```text
[domain, rootId, rootKeyId, clientId, clientKeyId,
 operation, deploymentId, revision, policySha256,
 nonce, issuedAt, expiresAt]
```

domain 固定为 agent.lookup.root.ingress.v1，operation 固定为 observe。复用原 RootRequest 的随机 nonce；客户端身份由服务端预置的公钥注册表解析，不接受客户端提供的新公钥或自报角色。请求时间窗拟为最多 60 秒，使用服务端时钟判断。已接受 nonce 在有效期内不能再次消费；新 nonce 的同版本同承诺请求仍可经重新鉴权得到 MATCH。

Day 123 的 deploymentId 是哈希后的完整 scope key，不能通过字符串前缀推断租户权限。实验采用明确的 scope key 白名单以及由可信测试管理路径预置的精确版本和摘要许可。单纯限制版本增量不够，连续小步推进同样可能投毒。生产需要独立认证的权威证据或可信签发的精确许可；当前客户端仅传摘要，不能证明原权威签名已获验证。

中午拟在已有 transport 外围增加签名客户端包装与服务端准入 Handler，不修改 Day 124 回执协议。实验使用临时密钥与单进程同步状态夹具验证原子顺序，不把它冒充真实远端事务、持久 nonce 库或生产 IAM。权限撤销与版本推进的竞争必须在同一受保护事务或等价的线性化机制中裁决；单独先查 ACL 再 await 写入不足以保证此性质。

## 四、验收矩阵（4 分钟）

假设根水位为 3，授权许可为 scope A 的 revision 4 / 摘要 D4。

| 请求场景 | 预期结果 | 根水位 |
|---|---|---|
| 未注册密钥或伪造身份 | INGRESS_UNAUTHENTICATED | 3 |
| 正确签名但 scope B 未授权 | INGRESS_FORBIDDEN | 3 |
| 正确签名但 revision 999999 无可信许可 | INGRESS_EVIDENCE_DENIED | 3 |
| 正确签名但摘要不是 D4 | INGRESS_EVIDENCE_DENIED | 3 |
| 许可与当前权限均有效，提交 4 / D4 | ADVANCED | 4 |
| 原样重放已消费 nonce | INGRESS_REPLAY | 4 |
| 新 nonce，仍具权限，提交 4 / D4 | MATCH | 4 |
| 撤权先于原子观察生效 | INGRESS_FORBIDDEN | 4 |

这些是待实现、待执行的验收预期，不是测试结果。准入拒绝不得调用水位更新入口，客户端应保留拒绝且零业务 SQL；错误类别可用于内部脱敏诊断，对外不泄露密钥、ACL 内容或其他租户状态。

## 五、三个必须记住的点（2 分钟）

1. **响应验签只保护客户端，请求鉴权才保护信任根。** 客户端、权威源和根应拥有各自的独立信任身份。
2. **有身份不等于有权推进任意版本。** 必须同时约束操作、scope、revision 和完整内容承诺。
3. **撤权、重放检查与状态变更需要共同的原子边界。** 网络超时也不能成为绕过准入的理由。

## 六、早课思考题

一个已经注册的 Agent 客户端，为自己有权访问的 scope 签署 revision 999999 请求。签名正确、nonce 全新、时间有效。根是否应该推进？

参考答案：不应该。身份和 scope ACL 只能说明谁有权提出观察，不能证明该版本及摘要真实获准。还需独立的精确证据许可；否则拒绝且水位不变。

## 七、今天的三段路线

| 时段 | 主题 | 工程目标 |
|---|---|---|
| 08:00 | Authenticated Root Ingress & Authorization | 设计双向认证、ACL 与版本许可 |
| 12:00 | Signed Client Request & Root Admission | 接入既有 transport，验证请求签名、scope 和精确许可 |
| 18:00 | Unauthorized Advance & Revocation Regression | 验证水位投毒、重放、撤权与七项基线 |

Day 125 不是 7 的倍数，不追加阶段总结。Day 126 晚练进行 Week 18 Checkpoint。
