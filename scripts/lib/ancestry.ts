/**
 * One-command ancestry (R3 §7 W5a, scene 3 — "given any output ID, print
 * its full ancestry").
 *
 * Given a workspace and the actionId of a creation output, this module reads
 * exactly seven same-origin GETs from a running Continuum API and folds them
 * into one deterministic report: the open-task intent that asked for the
 * output, the exact memories that left the machine (versions + hashes), the
 * context and manifest hashes, the gate decision and the human confirmation,
 * the single send and its settlement, the stored result, what never left, and
 * the seat binding — so a simulated seat is disclosed in the same breath as
 * a live one (E4).
 *
 * Read-only by construction: it never POSTs, never opens SQLite, never
 * touches the Broker. Callers: `scripts/ancestry.ts` (CLI, scene 3),
 * `scripts/creator-demo-dry-run.ts` (the `ancestry_command` beat), and
 * `tests/demo-scenes.test.ts` (pure-function tests over a synthetic fixture).
 */

export interface AncestryViews {
  readonly task: unknown;
  readonly result: unknown;
  readonly receipts: unknown;
  readonly simulations: unknown;
  readonly memories: unknown;
  readonly cards: unknown;
  readonly binding: unknown;
}

export interface AncestryBinding {
  readonly memoryId: string;
  readonly version: number;
  readonly recordSha256: string;
  readonly scopePath: string;
  readonly subject: string | null;
  readonly type: string | null;
}

export interface AncestryModel {
  readonly output: {
    readonly actionId: string;
    readonly taskVariant: string;
    readonly scopePath: string;
    readonly actionState: string;
    readonly executionMode: string;
    readonly confirmedAt: string;
    readonly confirmedBy: string;
    readonly mindId: string;
    readonly sendBy: string;
    readonly requestId: string;
  };
  readonly intent: {
    readonly platform: string;
    readonly memoryId: string;
    readonly memoryVersion: number;
    readonly title: string;
    readonly dependsOnPlatform: string | null;
    readonly advancedBy: {
      readonly simulationId: string;
      readonly provider: string;
      readonly settledAt: string;
    } | null;
  } | null;
  readonly context: {
    readonly bindings: readonly AncestryBinding[];
    readonly payloadSha256: string;
    readonly renderedManifestSha256: string;
    readonly templateVersion: string | null;
    readonly brief: string | null;
  };
  readonly gate: {
    readonly proposalId: string;
    readonly capabilityId: string;
    readonly verdict: string;
    readonly reasons: readonly string[];
    readonly outcome: string;
    readonly completedAt: string;
    readonly principalKind: string;
    readonly principalId: string;
    readonly renderedContextSha256: string | null;
  } | null;
  readonly delivery: {
    readonly phase: string;
    readonly occurredAt: string;
    readonly deliveryPath: string | null;
    readonly replySha256: string | null;
    readonly latestControlKind: string | null;
  } | null;
  readonly settlement: {
    readonly simulationId: string;
    readonly provider: string;
    readonly createdAt: string;
    readonly conceptCount: number;
  } | null;
  readonly result: {
    readonly resultId: string;
    readonly resultKind: string;
    readonly createdAt: string;
    readonly authorityEffect: string;
  } | null;
  readonly neverLeft: readonly {
    readonly memoryId: string;
    readonly version: number;
    readonly subject: string;
    readonly type: string;
    readonly scopePath: string;
  }[];
  readonly seat: {
    readonly mindId: string | null;
    readonly bindingId: string | null;
    readonly simulated: boolean;
    readonly declaration: string | null;
  };
}

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec =>
  typeof value === 'object' && value !== null ? (value as Rec) : {};
const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const strOrNull = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

export const fetchAncestryViews = async (
  base: string,
  workspaceId: string,
  actionId: string,
): Promise<AncestryViews> => {
  const ws = `${base.replace(/\/+$/u, '')}/api/workspaces/${encodeURIComponent(workspaceId)}`;
  const get = async (path: string, optional = false): Promise<unknown> => {
    const response = await fetch(`${ws}${path}`);
    if (!response.ok) {
      if (optional) return null;
      throw new Error(`GET ${path} -> ${String(response.status)}`);
    }
    return response.json();
  };
  const encoded = encodeURIComponent(actionId);
  const [task, result, receipts, simulations, memories, cards, binding] =
    await Promise.all([
      get(`/minds-tasks/${encoded}`),
      get(`/minds-tasks/${encoded}/result`, true),
      get('/receipts'),
      get('/simulations'),
      get('/memories'),
      get('/creator-cards'),
      get('/binding', true),
    ]);
  return { task, result, receipts, simulations, memories, cards, binding };
};

/** Latest settled task in a workspace, for `--latest`. Read-only. */
export const findLatestSettledActionId = async (
  base: string,
  workspaceId: string,
): Promise<string | null> => {
  const response = await fetch(
    `${base.replace(/\/+$/u, '')}/api/workspaces/${encodeURIComponent(workspaceId)}/minds-tasks?view=all&limit=100`,
  );
  if (!response.ok) throw new Error(`GET /minds-tasks -> ${String(response.status)}`);
  const payload = rec(await response.json());
  const settled = list(payload['tasks'])
    .map(rec)
    .filter((task) => str(task['actionState']) === 'settled_succeeded')
    .map((task) => ({
      actionId: str(rec(task['preparation'])['actionId']),
      confirmedAt: str(rec(task['preparation'])['confirmedAt']),
    }))
    .filter((task) => task.actionId.length > 0)
    .sort((left, right) =>
      left.confirmedAt < right.confirmedAt ? 1 : left.confirmedAt > right.confirmedAt ? -1 : 0,
    );
  return settled[0]?.actionId ?? null;
};

export const buildAncestry = (views: AncestryViews): AncestryModel => {
  const projection = rec(rec(views.task)['task']);
  const preparation = rec(projection['preparation']);
  const providerRequest = rec(preparation['canonicalProviderRequest']);
  const privateInput = rec(providerRequest['privateInput']);
  const scopePath = str(privateInput['scopePath']);
  const requestId = str(preparation['requestId']);
  const memories = list(rec(views.memories)['memories']).map(rec);
  const memoryById = new Map(
    memories.map((memory) => [str(memory['memoryId']), memory] as const),
  );

  const bindings: AncestryBinding[] = list(preparation['selectedMemoryBindings'])
    .map(rec)
    .map((binding) => {
      const memory = memoryById.get(str(binding['memoryId']));
      return {
        memoryId: str(binding['memoryId']),
        version: num(binding['version']),
        recordSha256: str(binding['recordSha256']),
        scopePath: str(binding['scopePath']),
        subject: memory === undefined ? null : str(memory['subject']),
        type: memory === undefined ? null : str(memory['type']),
      };
    })
    .sort((left, right) => (left.memoryId < right.memoryId ? -1 : 1));
  const boundIds = new Set(bindings.map((binding) => binding.memoryId));

  const cards = list(rec(views.cards)['cards']).map(rec);
  const card = cards.find((entry) => str(entry['scopePath']) === scopePath) ?? null;
  const advancedBy = card === null ? null : rec(card['advancedBy']);
  const intent =
    card === null
      ? null
      : {
          platform: str(card['platform']),
          memoryId: str(card['memoryId']),
          memoryVersion: num(card['memoryVersion']),
          title: str(card['title']),
          dependsOnPlatform: strOrNull(card['dependsOnPlatform']),
          advancedBy:
            advancedBy === null || Object.keys(advancedBy).length === 0
              ? null
              : {
                  simulationId: str(advancedBy['simulationId']),
                  provider: str(advancedBy['provider']),
                  settledAt: str(advancedBy['settledAt']),
                },
        };

  const receipts = list(rec(views.receipts)['receipts']).map(rec);
  const gateEntry =
    receipts
      .filter((entry) => {
        const proposal = rec(entry['proposal']);
        return (
          str(proposal['requestId']) === requestId &&
          str(proposal['capabilityId']) === 'action.request'
        );
      })
      .sort((left, right) =>
        str(rec(left['receipt'])['completedAt']) <
        str(rec(right['receipt'])['completedAt'])
          ? 1
          : -1,
      )[0] ?? null;
  const gate =
    gateEntry === null
      ? null
      : (() => {
          const proposal = rec(gateEntry['proposal']);
          const decision = rec(gateEntry['decision']);
          const receipt = rec(gateEntry['receipt']);
          const principal = rec(proposal['principal']);
          return {
            proposalId: str(proposal['proposalId']),
            capabilityId: str(proposal['capabilityId']),
            verdict: str(decision['verdict']),
            reasons: list(decision['reasons']).map((reason) => str(reason)),
            outcome: str(receipt['outcome']),
            completedAt: str(receipt['completedAt']),
            principalKind: str(principal['kind']),
            principalId: str(principal['principalId']),
            renderedContextSha256: strOrNull(receipt['renderedContextSha256']),
          };
        })();

  const audit = rec(projection['latestAudit']);
  const delivery =
    Object.keys(audit).length === 0
      ? null
      : {
          phase: str(audit['phase']),
          occurredAt: str(audit['occurredAt']),
          deliveryPath: strOrNull(audit['deliveryPath']),
          replySha256: strOrNull(audit['replySha256']),
          latestControlKind: strOrNull(projection['latestControlKind']),
        };

  const simulations = list(rec(views.simulations)['simulations']).map(rec);
  const simulation =
    simulations.find(
      (entry) =>
        str(entry['requestId']) === requestId && str(entry['scopePath']) === scopePath,
    ) ?? null;
  const settlement =
    simulation === null
      ? null
      : {
          simulationId: str(simulation['simulationId']),
          provider: str(simulation['provider']),
          createdAt: str(simulation['createdAt']),
          conceptCount: list(simulation['concepts']).length,
        };

  const resultRecord = rec(rec(views.result)['result']);
  const result =
    Object.keys(resultRecord).length === 0
      ? null
      : {
          resultId: str(resultRecord['resultId']),
          resultKind: str(resultRecord['resultKind']),
          createdAt: str(resultRecord['createdAt']),
          authorityEffect: str(resultRecord['authorityEffect']),
        };

  const projectScope = scopePath.replace(/\/tasks\/[^/]+$/u, '');
  const neverLeft = memories
    .filter(
      (memory) =>
        str(memory['status']) === 'active' &&
        !boundIds.has(str(memory['memoryId'])) &&
        (str(memory['scopePath']) === projectScope ||
          str(memory['scopePath']).startsWith(`${projectScope}/`)),
    )
    .map((memory) => ({
      memoryId: str(memory['memoryId']),
      version: num(memory['version']),
      subject: str(memory['subject']),
      type: str(memory['type']),
      scopePath: str(memory['scopePath']),
    }))
    .sort((left, right) => (left.subject < right.subject ? -1 : 1));

  const bindingPayload = rec(views.binding);
  const bindingRecord = rec(bindingPayload['binding']);
  const bindingText = JSON.stringify(views.binding ?? null);
  const declaration =
    strOrNull(rec(bindingRecord['introduce'])['tenetSummary']) ??
    strOrNull(bindingRecord['tenetSummary']) ??
    strOrNull(bindingRecord['displayName']);

  return {
    output: {
      actionId: str(preparation['actionId']),
      taskVariant: str(preparation['taskVariant']),
      scopePath,
      actionState: str(projection['actionState']),
      executionMode: str(preparation['executionMode']),
      confirmedAt: str(preparation['confirmedAt']),
      confirmedBy: str(preparation['confirmedBy']),
      mindId: str(preparation['mindId']),
      sendBy: str(preparation['sendBy']),
      requestId,
    },
    intent,
    context: {
      bindings,
      payloadSha256: str(preparation['payloadSha256']),
      renderedManifestSha256: str(preparation['renderedManifestSha256']),
      templateVersion: strOrNull(privateInput['templateVersion']),
      brief: strOrNull(privateInput['brief']),
    },
    gate,
    delivery,
    settlement,
    result,
    neverLeft,
    seat: {
      mindId: strOrNull(bindingRecord['mindId']) ?? strOrNull(preparation['mindId']),
      bindingId: strOrNull(bindingRecord['bindingId']),
      simulated: /simulated/iu.test(bindingText),
      declaration,
    },
  };
};

/** Full digests on purpose: this is the verification surface, not a summary. */
const short = (digest: string): string => digest;
const oneLine = (text: string, max = 140): string => {
  const flat = text.replaceAll(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export const renderAncestry = (model: AncestryModel): string => {
  const lines: string[] = [];
  const { output } = model;
  lines.push(
    `ANCESTRY of ${output.actionId} · ${output.taskVariant} · ${output.scopePath}`,
  );
  lines.push(
    `  state ${output.actionState} · mode ${output.executionMode} · confirmed by ${output.confirmedBy} at ${output.confirmedAt} (human confirmation, Invariant 22)`,
  );
  lines.push('');
  lines.push('INTENT');
  if (model.intent === null) {
    lines.push('  (no open-task card derives from this scope)');
  } else {
    lines.push(
      `  open-task memory ${model.intent.memoryId} v${String(model.intent.memoryVersion)} — "${oneLine(model.intent.title, 80)}"` +
        (model.intent.dependsOnPlatform === null
          ? ''
          : ` · after=${model.intent.dependsOnPlatform}`),
    );
    if (model.intent.advancedBy !== null) {
      lines.push(
        `  opened autonomously by settlement ${model.intent.advancedBy.simulationId} (${model.intent.advancedBy.provider}) at ${model.intent.advancedBy.settledAt} — derived, zero human input`,
      );
    }
  }
  lines.push('');
  lines.push(
    `CONTEXT — exactly ${String(model.context.bindings.length)} memories left the machine (versions + record hashes bound at confirm time)`,
  );
  for (const binding of model.context.bindings) {
    lines.push(
      `  - ${binding.type ?? '?'}/${binding.subject ?? binding.memoryId} v${String(binding.version)} ${short(binding.recordSha256)} @ ${binding.scopePath}`,
    );
  }
  lines.push(
    `  payload ${short(model.context.payloadSha256)} · manifest ${short(model.context.renderedManifestSha256)}` +
      (model.context.templateVersion === null
        ? ''
        : ` · template ${model.context.templateVersion}`),
  );
  if (model.context.brief !== null) {
    lines.push(`  brief: ${oneLine(model.context.brief, 120)}`);
  }
  lines.push('');
  lines.push('GATE');
  if (model.gate === null) {
    lines.push('  (no action.request receipt found for this requestId)');
  } else {
    lines.push(
      `  ${model.gate.capabilityId} → verdict ${model.gate.verdict} → ${model.gate.outcome} at ${model.gate.completedAt} (proposal ${model.gate.proposalId}; principal ${model.gate.principalKind} ${model.gate.principalId})`,
    );
    for (const reason of model.gate.reasons) lines.push(`    · ${oneLine(reason, 120)}`);
  }
  lines.push('');
  lines.push('SEND / SETTLEMENT — at most one send per action (STARTED-before-POST; GET-only recovery)');
  if (model.delivery === null) {
    lines.push(
      `  no send recorded${model.delivery === null && output.actionState === 'authorized' ? ' (authorized, not dispatched)' : ''}`,
    );
  } else {
    lines.push(
      `  audit ${model.delivery.phase} at ${model.delivery.occurredAt}` +
        (model.delivery.deliveryPath === null ? '' : ` · delivery ${model.delivery.deliveryPath}`) +
        (model.delivery.replySha256 === null ? '' : ` · reply ${short(model.delivery.replySha256)}`) +
        (model.delivery.latestControlKind === null ? '' : ` · control ${model.delivery.latestControlKind}`),
    );
  }
  if (model.settlement !== null) {
    lines.push(
      `  settled as simulation ${model.settlement.simulationId} (provider ${model.settlement.provider}) at ${model.settlement.createdAt} · ${String(model.settlement.conceptCount)} concepts`,
    );
  }
  if (model.result !== null) {
    lines.push(
      `  result ${model.result.resultId} (${model.result.resultKind}, authorityEffect ${model.result.authorityEffect}) at ${model.result.createdAt}`,
    );
  }
  lines.push('');
  lines.push(`NEVER LEFT — ${String(model.neverLeft.length)} active memories in scope were not in the manifest`);
  for (const memory of model.neverLeft) {
    lines.push(`  - ${memory.type}/${memory.subject} v${String(memory.version)} @ ${memory.scopePath}`);
  }
  lines.push('');
  lines.push('SEAT');
  lines.push(
    `  mind ${model.seat.mindId ?? '(unknown)'}` +
      (model.seat.bindingId === null ? '' : ` · binding ${model.seat.bindingId}`) +
      (model.seat.declaration === null ? '' : ` · "${oneLine(model.seat.declaration, 100)}"`),
  );
  lines.push(
    model.seat.simulated
      ? '  DISCLOSURE: the bound seat declares itself SIMULATED — this output was produced by the in-process deterministic engine; zero Minds-side cost.'
      : '  seat binding does not declare a simulated engine; check the audit line above for the live delivery path.',
  );
  return `${lines.join('\n')}\n`;
};
