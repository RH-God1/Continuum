import { proofValue, redactText, redactValue } from './redact.js';

const jsonHeaders = Object.freeze({ 'content-type': 'application/json' });

/** @param {unknown} scopePath */
const scopeSegments = (scopePath) =>
  String(scopePath ?? '').split('/').filter(Boolean);

/**
 * A lane is the task segment under `tasks/`; a memory declared at project
 * scope has no lane and is shown as project-wide rather than as a fake lane.
 * @param {unknown} scopePath
 */
const scopeLane = (scopePath) => {
  const segments = scopeSegments(scopePath);
  const index = segments.indexOf('tasks');
  return index === -1 ? '' : segments[index + 1] ?? '';
};

const cardView = (card, ref) => {
  const refusal = card.followUp?.status === 'refused' ? card.followUp.refusal : null;
  return Object.freeze({
    ref,
    key: proofValue(card.memoryId),
    title: redactText(card.title),
    platform: redactText(card.platform),
    state: refusal === null ? String(card.state) : 'refused',
    predecessor: card.dependsOnPlatform
      ? redactText(card.dependsOnPlatform)
      : null,
    settledAt: card.settlement?.settledAt ?? null,
    advancedAt: card.advancedBy?.settledAt ?? null,
    refusal: refusal === null ? null : Object.freeze({
      reasonKey: 'refusal.declaredBoundary',
      proof: Object.freeze({
        receipt: proofValue(refusal.proposalId ?? ''),
        journal: proofValue(''),
        anchor: proofValue(''),
        raw: proofValue(refusal.proposalId ?? ''),
      }),
      raw: Object.freeze({ display: redactValue(refusal) }),
    }),
    task: card.latestTask
      ? Object.freeze({
          key: proofValue(card.latestTask.actionId),
          state: String(card.latestTask.actionState),
        })
      : null,
  });
};

const memoryView = (memory, ref) => Object.freeze({
  ref,
  key: proofValue(memory.memoryId),
  statement: redactText(memory.canonicalClaim),
  subject: redactText(memory.subject),
  type: redactText(memory.type),
  status: String(memory.status),
  scope: redactText(memory.scopePath),
  when: memory.updatedAt ?? memory.createdAt,
  sources: Array.isArray(memory.evidenceSourceIds)
    ? memory.evidenceSourceIds.map(proofValue)
    : [],
  whyKey: memory.epistemicMode === 'human_approved'
    ? 'memory.whyHumanApproved'
    : 'memory.whyApproved',
  kind: redactText(memory.type),
  version: Number(memory.version ?? 1),
  since: memory.validFrom ?? memory.createdAt,
  project: redactText(scopeSegments(memory.scopePath)[1] ?? ''),
  lane: redactText(scopeLane(memory.scopePath)),
  proof: Object.freeze({
    receipt: proofValue(Object.values(memory.reviewContextSha256 ?? {})[0] ?? ''),
    journal: proofValue(memory.evidenceSourceIds?.[0] ?? ''),
    anchor: proofValue(''),
    raw: proofValue(memory.memoryId),
  }),
});

const taskView = (task, ref) => Object.freeze({
  ref,
  key: proofValue(task.actionId ?? task.preparation?.actionId ?? ''),
  state: String(task.actionState ?? task.state ?? 'unknown'),
  variant: redactText(task.taskVariant ?? task.preparation?.taskVariant ?? ''),
  confirmedAt: task.preparation?.confirmedAt ?? task.confirmedAt ?? null,
  latestAt: task.latestAudit?.occurredAt ?? task.confirmedAt ?? null,
  recovered: task.latestAudit?.reconciled === true,
  resultAvailable: task.resultRef !== null && task.resultRef !== undefined,
  outbound: redactValue(
    task.preparation?.canonicalProviderRequest?.privateInput ?? {},
  ),
  proof: Object.freeze({
    receipt: proofValue(task.preparation?.renderedManifestSha256 ?? ''),
    journal: proofValue(
      task.latestAudit?.replySha256 ?? task.latestAudit?.requestSha256 ?? '',
    ),
    anchor: proofValue(task.preparation?.authorityHead?.lastEventHash ?? ''),
    raw: proofValue(task.actionId ?? task.preparation?.actionId ?? ''),
  }),
});

/** @param {{baseUrl?: string, fetcher?: typeof fetch}} options */
export const createApi = (options = {}) => {
  const baseUrl = options.baseUrl ?? '';
  const fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
  let workspaceId = null;
  let nextPreparation = 1;
  let nextCard = 1;
  let nextTask = 1;
  let nextMemory = 1;
  const preparations = new Map();
  const cardsByRef = new Map();
  const tasksByRef = new Map();
  const memoriesByRef = new Map();

  const request = async (path, init = {}) => {
    const response = await fetcher(`${baseUrl}${path}`, {
      ...init,
      headers: init.body === undefined ? init.headers : jsonHeaders,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(String(payload.error ?? payload.code ?? response.status));
      error.code = String(payload.code ?? payload.error ?? 'STUDIO_API_ERROR');
      error.status = response.status;
      throw error;
    }
    return payload;
  };

  const workspacePath = (suffix) => {
    if (workspaceId === null) throw new Error('Studio workspace is not bound.');
    return `/api/workspaces/${encodeURIComponent(workspaceId)}${suffix}`;
  };

  return Object.freeze({
    status: async () => {
      const dto = await request('/api/status');
      workspaceId = dto.defaultWorkspaceId;
      const preflight = dto.studioPreflight ?? {};
      return Object.freeze({
        mode: dto.studioMode === 'live' ? 'live' : 'demo',
        connectionOk: preflight.mindsConnection === true,
        bindingOk: preflight.mindBinding === true,
        brokerOk: preflight.brokerHealth === true,
        capOk: preflight.paidAttemptCap === true,
        cap: preflight.paidAttemptCapValue ?? 0,
        modeOk: preflight.mode === true,
      });
    },
    cards: async () => {
      const dto = await request(workspacePath('/creator-cards'));
      cardsByRef.clear();
      return Object.freeze((dto.cards ?? []).slice(0, 5).map((card) => {
        const ref = `card-${String(nextCard)}`;
        nextCard += 1;
        cardsByRef.set(ref, card);
        return cardView(card, ref);
      }));
    },
    memories: async () => {
      const dto = await request(workspacePath('/memories'));
      memoriesByRef.clear();
      return Object.freeze((dto.memories ?? []).map((memory) => {
        const ref = `memory-${String(nextMemory)}`;
        nextMemory += 1;
        memoriesByRef.set(ref, memory);
        return memoryView(memory, ref);
      }));
    },
    memoryProof: (ref) => {
      const memory = memoriesByRef.get(ref);
      if (memory === undefined) throw new Error('Studio memory is unavailable.');
      return Object.freeze({
        proof: memoryView(memory, ref).proof,
        raw: Object.freeze({
          display: redactValue(memory),
          copy: JSON.stringify(memory, null, 2),
        }),
      });
    },
    tasks: async () => {
      // Newest first, terminal tasks included: Working narrates the latest
      // task and Today's settled cards open their result from this list.
      const dto = await request(workspacePath('/minds-tasks?view=all&limit=20'));
      tasksByRef.clear();
      return Object.freeze((dto.tasks ?? []).map((task) => {
        const ref = `task-${String(nextTask)}`;
        nextTask += 1;
        tasksByRef.set(ref, task);
        return taskView(task, ref);
      }));
    },
    result: async (ref) => {
      const task = tasksByRef.get(ref);
      if (task === undefined) throw new Error('Studio task is unavailable.');
      const actionId = task.actionId ?? task.preparation?.actionId;
      const dto = await request(workspacePath(
        `/minds-tasks/${encodeURIComponent(actionId)}/result`,
      ));
      const record = dto.result ?? {};
      const draft = record.result?.concepts?.[0] ?? {};
      return Object.freeze({
        draft: Object.freeze({
          title: redactText(draft.title ?? ''),
          description: redactText(draft.description ?? ''),
        }),
        memories: Object.freeze((draft.respectsMemoryIds ?? []).map(proofValue)),
        when: record.createdAt ?? task.latestAudit?.occurredAt ?? null,
        outbound: redactValue(
          task.preparation?.canonicalProviderRequest?.privateInput ?? {},
        ),
        proof: taskView(task, ref).proof,
        raw: redactValue(record),
      });
    },
    prepareCard: async (ref) => {
      const card = cardsByRef.get(ref);
      if (card === undefined) throw new Error('Studio card is unavailable.');
      const candidates = await request(workspacePath(
        `/minds-tasks/egress-candidates?scopePath=${encodeURIComponent(card.scopePath)}`,
      ));
      const binding = ({ memoryId, version, scopePath, recordSha256, utf8Bytes }) =>
        ({ memoryId, version, scopePath, recordSha256, utf8Bytes });
      const byMemoryId = (left, right) => left.memoryId.localeCompare(right.memoryId);
      const body = {
        taskVariant: 'creation.continue_work',
        requestId: `req_${crypto.randomUUID()}`,
        brief: card.title,
        scopePath: card.scopePath,
        selectedExactBindings: (candidates.exact ?? []).map(binding).sort(byMemoryId),
        selectedParentBindings: (candidates.parents ?? []).map(binding).sort(byMemoryId),
      };
      const dto = await request(workspacePath('/minds-tasks/prepare'), {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const preparationRef = `preparation-${String(nextPreparation)}`;
      nextPreparation += 1;
      preparations.set(preparationRef, dto);
      const preview = dto.presentation?.preparationPreview ?? dto.presentation;
      return Object.freeze({
        ref: preparationRef,
        outbound: redactValue(preview?.disclosure ?? {}),
        validators: Object.freeze(
          (preview?.validators ?? []).map((entry) => Object.freeze({
            id: String(entry.id),
            ok: entry.ok === true,
            detail: redactText(entry.detail),
          })),
        ),
        platform: redactText(preview?.disclosure?.platform ?? body.platform ?? ''),
        proof: Object.freeze({
          receipt: proofValue(dto.renderedManifestSha256 ?? ''),
          journal: proofValue(dto.payloadSha256 ?? ''),
          anchor: proofValue(dto.authorityHead?.lastEventHash ?? ''),
          raw: proofValue(dto.requestId ?? ''),
        }),
        raw: Object.freeze({ display: redactValue(preview?.disclosure ?? {}) }),
      });
    },
    /**
     * Cancelling the airlock releases the server's live challenge so repeated
     * open/cancel never exhausts confirmation capacity. Zero authority writes.
     */
    discard: async (ref) => {
      const dto = preparations.get(ref);
      if (dto === undefined) return Object.freeze({ disposition: 'not_live' });
      preparations.delete(ref);
      const result = await request(workspacePath('/minds-tasks/discard'), {
        method: 'POST',
        body: JSON.stringify({ requestId: dto.requestId }),
      });
      return Object.freeze({ disposition: String(result.disposition ?? 'not_live') });
    },
    confirm: async (ref) => {
      const dto = preparations.get(ref);
      if (dto === undefined) throw new Error('Studio preparation is unavailable.');
      const result = await request(workspacePath('/minds-tasks/confirm'), {
        method: 'POST',
        body: JSON.stringify({
          requestId: dto.requestId,
          confirmationToken: dto.confirmationToken,
          prepareRequestSha256: dto.prepareRequestSha256,
          requestSha256: dto.requestSha256,
          payloadSha256: dto.payloadSha256,
          renderedManifestSha256: dto.renderedManifestSha256,
          authorityHead: dto.authorityHead,
        }),
      });
      preparations.delete(ref);
      return taskView(result.task ?? result);
    },
  });
};
