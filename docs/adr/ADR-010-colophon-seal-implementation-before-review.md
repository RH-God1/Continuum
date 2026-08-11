# ADR-010：Colophon Seal 先做实验实现、再做实现级审查

> status: `accepted_implemented_experimental`
> decided_by: `project_owner`
> decided_at: `2026-08-10`
> implementation_status: `local_experimental_operable`
> independent_crypto_review: `required_not_performed`
> production_security_approval: `false`
> supersedes: `ADR-009 section 4 current status and section 8 steps 2-5 only`
> retains: `ADR-009 product direction, claim limits, review authority and production gates`

## 1. 决定

项目所有者明确改为：先实现，再审查，逐步推进直至能够落地。因此 Continuum 先完成
一个可运行、可攻击、可测试的实验 Profile，再把精确代码快照交给具名密码学专家和
实现审查者。该顺序变更不把模型自审查变成独立审查，也不授权生产部署或真实经济／
版权用途。

## 2. 当前实现

本地实验实现包括：

- `packages/colophon-seal`：严格实验 JSON、Canonical Claim、域分离与加盐 Commitment、
  Ed25519 软件签名证据、角色／主体精确策略、RFC 9162 风格 Merkle 包含与一致性证明、
  Checkpoint、签名 Receipt／Status、纯数据 Bundle 和逐属性 Verifier；
- `apps/colophon-verifier`：读取分离 Bundle/Trust Store 的离线进程入口，拒绝符号链接、
  非规范字节、文件替换竞态和超限输入；
- Schema v11 `colophon_seal_verifications`：只追加保存完整 Bundle、验证报告以及 Trust
  Store 的 ID/Digest，不保存 Trust Store 公钥集合或私钥；
- `colophon.seal.import`：只读验证 → 服务端重验 → 人类精确二次确认 → Seal 记录、Gate
  Receipt 与 Journal Anchor 原子推进；
- 本地 API/Web Seal Laboratory：分开载入规范 Bundle 和公开 Trust Store，显示每项
  PASS/FAIL/PARTIAL/STALE/NOT_PROVEN、A0—A4、身份限定和强制 Non-claims。

## 3. 不升格规则

以下仍然禁止：

- 把实验 JSON/Ed25519 Profile 称为 COSE、SCITT 或 WebAuthn 合规；
- 把同仓库 CLI 称为独立实现、独立密码学审查或第三方验证；
- 把 PASS 称为现实事实、法律作者身份、原创性、版权归属或完整历史；
- 把签名时间当作可信时间戳；当前没有逐 Attestation 的受信时间证明；
- 把本机 Journal Anchor 称为独立 Transparency Service；
- 把 Bundle 内的 Trust Store 当作信任根；Verifier 只接受外部分离输入；
- 把新实验记录写入现有 live 数据库，除非另行完成备份、迁移授权和复验。

## 4. 审查与生产门

实验实现完成后，必须以精确代码清单执行：

1. 具名密码学专家审查规范与实际原语／协议组合；
2. 不同实现复现 Canonical bytes、Digest、Merkle 和签名向量；
3. 实现级安全审查覆盖解析、资源限制、密钥状态、时间、重放、存储和部署；
4. 项目所有者决定是否采纳修改、是否引入 WebAuthn/COSE/SCITT 和外部服务；
5. 实现级复审通过后，才可单独评估生产部署。

当前固定状态：

```text
implementation = local_experimental_operable
independent_crypto_review = required_not_performed
independent_implementation_review = required_not_performed
production_security_approval = false
deployment_verified = false
```

## 5. 外部效果

本决定及本地实现没有访问真实 Minds、没有消费 Cognition、没有发送消息、没有 Equip、
没有修改 Circle/权限、没有调用外部 Witness/TSA/Transparency/Status 服务、没有发布，
也没有迁移或写入 live SQLite。

