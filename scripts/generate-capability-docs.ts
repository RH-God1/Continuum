/**
 * GENERATOR (ADR-002): docs/CAPABILITIES.md is a projection of the typed
 * registry in packages/controller/src/capabilities.ts — never edit the
 * output by hand. Run: `pnpm docs:capabilities` (controller must be built).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { CAPABILITY_MANIFEST_VERSION, CAPABILITY_REGISTRY, deriveCapabilityRiskLevel } =
  await import(resolve(projectRoot, 'packages/controller/dist/src/index.js'));

const lines: string[] = [
  '# Continuum Capabilities',
  '',
  '> GENERATED — do not edit. Source: `packages/controller/src/capabilities.ts`.',
  '> Regenerate with `pnpm docs:capabilities` after changing the registry.',
  `> manifest version: \`${CAPABILITY_MANIFEST_VERSION}\``,
  '',
  '同一注册表同时驱动策略引擎的 gate 表、按能力展开的属性测试、生成文档与',
  '人类界面的按钮自述（`GET /api/capabilities`）——人类前端与 Mind 座席读取',
  '同一份目录并走同一道门（ADR-002：生成式清单）。裁决线格式为 ALLOW /',
  'CONFIRM_REQUIRED / SIMULATION_ONLY / FORBIDDEN，由 效果域 × 所需批准者 ×',
  '可逆性 三条正交轴推导，污点封顶后附带义务；正式风险等级由同一注册表推导，',
  '任何调用方的 riskHint 都不进入决策。',
  '',
  '| capability | risk | effect domain | reversibility | approver | principals | taint cap | decision TTL | rate/day | dispatch |',
  '|---|---|---|---|---|---|---|---|---|---|',
];
for (const entry of CAPABILITY_REGISTRY) {
  lines.push(
    `| \`${entry.capabilityId}\` | ${deriveCapabilityRiskLevel(entry)} | ${entry.effectDomain} | ${entry.reversibility} | ${entry.requiredApprover} | ${entry.allowedPrincipals.join(', ')} | ${entry.taintSensitive ? entry.taintCap : '—'} | ${String(entry.obligations.decisionTtlMs / 60_000)}m | ${entry.obligations.rateLimitPerDay === null ? '—' : String(entry.obligations.rateLimitPerDay)} | ${entry.dispatch} |`,
  );
}
lines.push('');
for (const entry of CAPABILITY_REGISTRY) {
  lines.push(`## \`${entry.capabilityId}\` — ${entry.title}`);
  lines.push('');
  lines.push(entry.summary);
  lines.push('');
  lines.push(`- 风险等级：${deriveCapabilityRiskLevel(entry)}（由效果域/可逆性/批准者推导）`);
  lines.push(`- 输入合同：${entry.inputContract}`);
  lines.push(`- 输出合同：${entry.outputContract}`);
  lines.push(`- 前置状态：${entry.prerequisiteState}`);
  lines.push(`- 预期持久记录：${entry.expectedEvents.join('；')}`);
  lines.push(`- 幂等规则：${entry.idempotencyRule}`);
  lines.push(`- 失败与恢复：${entry.failureRecovery}`);
  lines.push(
    `- 义务：决策 TTL ${String(entry.obligations.decisionTtlMs / 60_000)} 分钟` +
      (entry.obligations.rateLimitPerDay === null
        ? ''
        : `；每日上限 ${String(entry.obligations.rateLimitPerDay)}`) +
      (entry.obligations.notifyOwner ? '；通知所有者' : '') +
      (entry.obligations.requireRenderedContextHash
        ? '；确认必须携带渲染上下文哈希'
        : ''),
  );
  lines.push(
    `- 污点：${entry.taintSensitive ? `external_untrusted 证据封顶 ${entry.taintCap}` : '不敏感（本能力不消费证据内容）'}`,
  );
  lines.push('');
}
const outputPath = resolve(projectRoot, 'docs/CAPABILITIES.md');
const rendered = `${lines.join('\n')}`;

/**
 * `--check` verifies the committed projection matches the registry without
 * writing. A doc that merely CLAIMS to be generated drifts silently; the
 * root gate runs this so the claim is enforced. It found the file already
 * one capability behind when it was added.
 */
if (process.argv.includes('--check')) {
  const current = (() => {
    try {
      return readFileSync(outputPath, 'utf8');
    } catch {
      return null;
    }
  })();
  if (current !== rendered) {
    console.error(
      JSON.stringify(
        {
          outcome: 'capability_docs_stale',
          path: outputPath,
          capabilities: CAPABILITY_REGISTRY.length,
          remedy: 'run `corepack pnpm docs:capabilities` and commit the result',
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      outcome: 'capability_docs_current',
      capabilities: CAPABILITY_REGISTRY.length,
    }),
  );
} else {
  writeFileSync(outputPath, rendered);
  console.log(
    `generated ${outputPath} (${String(CAPABILITY_REGISTRY.length)} capabilities)`,
  );
}
