# Day 133 morning — Authorized Policy Transition (2027-01-01)

## 起点
Day 132 main 24c081d74217d4cf409c0a4d973564d3caaae7a8；Runtime Tests 和 Baseline Evidence 工作流均 completed/success（工作流级核验，未独立复算报告）。
现有 root-admin-policy.ts 生成冻结快照及摘要；root-audit-anchor.ts 的 13 项 pinned 记录由 begin/seal CAS 保留 policyDigest；root-admin-command.ts 的 createAdminCommandGate 要求全部历史使用当前 policyVersion 和 digest。直接修改 pin 会导致旧合法历史被拒绝，不能删除或重签历史解决。

## 拟定协议（尚未实现）
保留根库 schemaVersion=3、原 v1/v2 命令与锚模式；新增显式迁移模式，从可信 genesis 预置独立治理公钥 pin、初始策略摘要、generation=0 和迁移链 genesis。Day 132 旧 pinned 库不自动升级；既有库的接管须另有可信引导仪式。治理私钥不进入 Agent 或业务管理员配置。教学采用固定独立 Ed25519 治理授权者，生产可用多签/离线审批；不允许普通 issuer 自行扩大权力。

固定签名元组（示意）：
[domain, rootId, rootKeyId, anchorFormat, fromEpoch, fromGeneration, toGeneration, oldPolicyDigest, newPolicyDigest, auditCount, auditHead, adminCount, adminHead, stateDigest, previousTransitionHead, operationId, issuedAtMs, expiresAtMs]
domain = agent.root.policy-transition.v1。
要求 SEALED、完整承诺匹配、治理签名及固定公钥正确、fromGeneration 为当前、toGeneration=fromGeneration+1、新旧摘要不同、可信时钟与短有效期、操作 ID 未用。绑定原 SEALED epoch 及完整承诺；历史迁移验签不以当前时间判定已执行批准是否过期。迁移时间单调下界保存在独立锚；不得以修改根库 time_floor 的方式制造跨库事务。

## 原子迁移边界
在可信单写者与根库冻结前提下，先校验根库承诺与 SEALED 记录，随后在独立锚库同一事务内 append 迁移证书与 CAS 更新当前策略 pin、generation、epoch(+1)、迁移链头及时间下界，仍保持 SEALED；根库只读，不改业务/管理历史。旧模式必须拒绝新格式；新模式不可自动接管旧格式。迁移记录包括完整证书、签名和规范策略公共快照或可验证归档引用；设置容量上限。提交前失败应完整回滚，提交后重开使用新 pin；不确定提交必须隔离并读取独立锚核对，禁止盲重试。OPEN 一律拒绝迁移。共同回滚、远程 fencing、治理公钥轮换、生产断电模型不在本实验保障范围。

## 历史兼容
以可信 genesis 和已验证迁移链构造各代次的策略摘要/版本与 epoch 区间，历史管理命令必须属于签发时的区间；旧命令不能用于新会话。新签名命令仍用 v2，但必须绑定当前 digest 和当前 OPEN epoch。历史校验不得仅接受任意曾出现的摘要，亦不得要求所有历史等于当前 pin。保留原始签名证据，不删除、重签或重置 adminHead/auditHead/nonce/ACL revision。历史逐条签名及授权语义重放是独立验收目标，不能用历史承诺代替。

## 验收计划
- 合法 A→B，旧历史承诺不变；新策略执行、旧策略拒绝。
- 错误治理签名、错误旧摘要、跳代、重放、过期、OPEN、根库状态不匹配：拒绝且不变更。
- 注入锚事务故障，验证证书与 pin 一起回滚；成功后关闭重开，验证链和 pin。
- 禁止旧模式降级；按历史 epoch 验证策略归属。
- 午练拟实现 opt-in 迁移模式及最小回归；晚练拟持久回归、Week 19 Checkpoint。当前只有设计，未执行新测试；生产 NO_GO。

参考：https://github.com/theupdateframework/specification/blob/master/tuf-spec.md （TUF 的连续信任迁移与角色分离原则；本项目不宣称兼容 TUF）。
