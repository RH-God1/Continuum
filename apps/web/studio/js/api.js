import { proofValue, redactText, redactValue } from './redact.js';

const jsonHeaders = Object.freeze({ 'content-type': 'application/json' });

const cardView = (card, ref) => Object.freeze({
  ref,
  key: proofValue(card.memoryId),
  title: redactText(card.title),
  platform: redactText(card.platform),
  state: String(card.state),
  predecessor: card.dependsOnPlatform
    ? redactText(card.dependsOnPlatform)
    : null,
  settledAt: card.settlement?.settledAt ?? null,
  advancedAt: card.advancedBy?.settledAt ?? null,
  task: card.latestTask
    ? Object.freeze({
        key: proofValue(card.latestTask.actionId),
        state: String(card.latestTask.actionState),
      })
    : null,
});

const memoryView = (memory) => Object.freeze({
  key: proofValue(memory.memoryId),
  statement: redactText(memory.canonicalClaim),
  subject: redactText(memory.subject),
  type: redactText(memory.type),
  status: String(memory.status),
  scope: redactText(memory.scopePath),
  when: memory.updatedAt ?? memory.createdAt,
  sources: Array.isArray(memory.sourceEventIds)
    ? memory.sourceEventIds.map(proofValue)
    : [],
  why: redactText(memory.retentionReason ?? memory.epistemicMode ?? ''),
});

const taskView = (task) => Object.freeze({
  key: proofValue(task.actionId ?? task.preparation?.actionId ?? ''),
  state: String(task.actionState ?? task.state ?? 'unknown'),
  variant: redactText(task.taskVariant ?? task.preparation?.taskVariant ?? ''),
  confirmedAt: task.preparation?.confirmedAt ?? task.confirmedAt ?? null,
  latestAt: task.latestAudit?.occurredAt ?? task.confirmedAt ?? null,
  recovered: task.latestAudit?.reconciled === true,
  result: task.result === undefined ? null : redactValue(task.result),
  proof: Object.freeze({
    receipt: proofValue(task.preparation?.renderedManifestSha256 ?? ''),
    journal: proofValue(task.latestAudit?.auditId ?? ''),
    anchor: proofValue(task.authorityHead?.digest ?? ''),
  }),
});

/** @param {{baseUrl?: string, fetcher?: typeof fetch}} options */
export const createApi = (options = {}) => {
  const baseUrl = options.baseUrl ?? '';
  const fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
  let workspaceId = null;
  let nextPreparation = 1;
  let nextCard = 1;
  const preparations = new Map();
  const cardsByRef = new Map();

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
      return Object.freeze((dto.memories ?? []).map(memoryView));
    },
    tasks: async () => {
      const dto = await request(workspacePath('/minds-tasks'));
      return Object.freeze((dto.tasks ?? []).map(taskView));
    },
    task: async (proof) => {
      const dto = await request(
        workspacePath(`/minds-tasks/${encodeURIComponent(proof.copy)}`),
      );
      return taskView(dto.task ?? dto);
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
      });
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
