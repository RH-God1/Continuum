/**
 * GENERATOR (ADR-002): docs/CAPABILITIES.md is a projection of the typed
 * registry in packages/controller/src/capabilities.ts — never edit the
 * output by hand. Run: `pnpm docs:capabilities` (controller must be built).
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { CAPABILITY_REGISTRY } = await import(
  resolve(projectRoot, 'packages/controller/dist/src/index.js')
);

const lines: string[] = [
  '# Continuum Capabilities',
  '',
  '> GENERATED — do not edit. Source: `packages/controller/src/capabilities.ts`.',
  '> Regenerate with `pnpm docs:capabilities` after changing the registry.',
  '',
  '同一注册表同时驱动策略引擎的 gate 表与按能力展开的属性测试（ADR-002：',
  '生成式清单）。裁决线格式为 ALLOW / CONFIRM_REQUIRED / SIMULATION_ONLY /',
  'FORBIDDEN，由 效果域 × 所需批准者 × 可逆性 三条正交轴推导，污点封顶后附带义务。',
  '',
  '| capability | effect domain | reversibility | approver | principals | taint cap | decision TTL | rate/day | dispatch |',
  '|---|---|---|---|---|---|---|---|---|',
];
for (const entry of CAPABILITY_REGISTRY) {
  lines.push(
    `| \`${entry.capabilityId}\` | ${entry.effectDomain} | ${entry.reversibility} | ${entry.requiredApprover} | ${entry.allowedPrincipals.join(', ')} | ${entry.taintSensitive ? entry.taintCap : '—'} | ${String(entry.obligations.decisionTtlMs / 60_000)}m | ${entry.obligations.rateLimitPerDay === null ? '—' : String(entry.obligations.rateLimitPerDay)} | ${entry.dispatch} |`,
  );
}
lines.push('');
for (const entry of CAPABILITY_REGISTRY) {
  lines.push(`## \`${entry.capabilityId}\` — ${entry.title}`);
  lines.push('');
  lines.push(entry.summary);
  lines.push('');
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
writeFileSync(outputPath, `${lines.join('\n')}`);
console.log(`generated ${outputPath} (${String(CAPABILITY_REGISTRY.length)} capabilities)`);
