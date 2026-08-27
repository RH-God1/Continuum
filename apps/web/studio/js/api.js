import { continuityView } from './continuity-view.js';
import { cardView, memoryView, taskView } from './dto-views.js';
import { proofValue, redactText, redactValue } from './redact.js';

const jsonHeaders = Object.freeze({ 'content-type': 'application/json' });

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
        workspaceLabel: redactText(dto.workspaceLabel ?? ''),
        continuity: dto.continuity === true,
        health: null,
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
      if (dto.blocked === true) {
        return Object.freeze({
          blocked: true,
          reason: redactText(dto.reason ?? ''),
          violations: Object.freeze((dto.outcome?.violations ?? []).map((v) => Object.freeze({ key: proofValue(v.memoryId), phrase: redactText(v.phrase), where: redactText(v.where) }))),
          regenerated: Number(dto.outcome?.regenerated ?? 0),
          draft: Object.freeze({ title: '', description: '' }),
          memories: Object.freeze([]),
          when: dto.outcome?.settledAt ?? null,
          outbound: redactValue(task.preparation?.canonicalProviderRequest?.privateInput ?? {}),
          proof: taskView(task, ref).proof,
          raw: redactValue(dto.outcome ?? {}),
          shapedBy: Object.freeze([]),
        });
      }
      const record = dto.result ?? {};
      const draft = record.result?.concepts?.[0] ?? {};
      return Object.freeze({
        blocked: false,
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
      // D2: the server names the governing constraint set; suppressed
      // constraint-class candidates are left out of the manifest (shown in Proof).
      const applied = new Set(candidates.governing?.applied ?? []);
      const governs = (entry) =>
        !['constraint', 'preference', 'mistake'].includes(String(entry.type)) ||
        candidates.governing === undefined ||
        applied.has(entry.memoryId);
      const body = {
        taskVariant: 'creation.continue_work',
        requestId: `req_${crypto.randomUUID()}`,
        brief: card.title,
        scopePath: card.scopePath,
        selectedExactBindings: (candidates.exact ?? []).filter(governs).map(binding).sort(byMemoryId),
        selectedParentBindings: (candidates.parents ?? []).filter(governs).map(binding).sort(byMemoryId),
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
        suppressed: Object.freeze((candidates.governing?.suppressed ?? []).map((entry) => Object.freeze({
          key: proofValue(entry.memoryId),
          reason: String(entry.reason),
          detail: redactText(entry.detail),
        }))),
        proof: Object.freeze({
          receipt: proofValue(dto.renderedManifestSha256 ?? ''),
          journal: proofValue(dto.payloadSha256 ?? ''),
          anchor: proofValue(dto.authorityHead?.lastEventHash ?? ''),
          raw: proofValue(dto.requestId ?? ''),
        }),
        raw: Object.freeze({ display: redactValue(preview?.disclosure ?? {}) }),
      });
    },
    /** Phase G2: the four objects for Today / Memory / Proof (display-redacted). */
    continuity: async () => continuityView(await request(workspacePath('/continuity'))),
    remember: (body) => request(workspacePath('/continuity/constraints'), { method: 'POST', body: JSON.stringify(body) }),
    retractConstraint: (id) => request(workspacePath(`/continuity/constraints/${encodeURIComponent(id)}/retract`), { method: 'POST', body: '{}' }),
    supersedeConstraint: (id, body) => request(workspacePath(`/continuity/constraints/${encodeURIComponent(id)}/supersede`), { method: 'POST', body: JSON.stringify(body) }),
    declineProposal: (id, reason) => request(workspacePath(`/continuity/proposals/${encodeURIComponent(id)}/decline`), { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }),
    approveProposal: (id) => request(workspacePath(`/continuity/proposals/${encodeURIComponent(id)}/approve`), { method: 'POST', body: '{}' }),
    grantAuthorization: (body) => request(workspacePath('/continuity/authorizations'), { method: 'POST', body: JSON.stringify(body) }),
    revokeAuthorization: (id) => request(workspacePath(`/continuity/authorizations/${encodeURIComponent(id)}/revoke`), { method: 'POST', body: '{}' }),
    health: async () => {
      const dto = await request('/api/health');
      return Object.freeze({ state: String(dto.state ?? 'ok'), ready: dto.ready === true, pendingConfirms: Number(dto.pendingConfirms ?? 0), pendingProposals: Number(dto.queues?.pendingProposals ?? 0), lastRestartAt: dto.lastRestartAt ?? null });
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
    /** An autonomously prepared follow-up: fetch its live challenge and present it in the same airlock. */
    preparedChallenge: async (ref) => {
      const card = cardsByRef.get(ref);
      if (card === undefined || !card.followUp?.prepared?.prepareRequestId) throw new Error('Studio prepared challenge is unavailable.');
      const dto = await request(workspacePath(`/minds-tasks/prepared?requestId=${encodeURIComponent(card.followUp.prepared.prepareRequestId)}`));
      const preparationRef = `preparation-${String(nextPreparation)}`;
      nextPreparation += 1;
      preparations.set(preparationRef, dto);
      const preview = dto.presentation?.preparationPreview ?? dto.presentation;
      return Object.freeze({
        ref: preparationRef,
        outbound: redactValue(preview?.disclosure ?? {}),
        validators: Object.freeze((preview?.validators ?? []).map((entry) => Object.freeze({ id: String(entry.id), ok: entry.ok === true, detail: redactText(entry.detail) }))),
        platform: redactText(preview?.disclosure?.platform ?? ''),
        suppressed: Object.freeze([]),
        autonomous: true,
        proof: Object.freeze({ receipt: proofValue(dto.renderedManifestSha256 ?? ''), journal: proofValue(dto.payloadSha256 ?? ''), anchor: proofValue(dto.authorityHead?.lastEventHash ?? ''), raw: proofValue(dto.requestId ?? '') }),
        raw: Object.freeze({ display: redactValue(preview?.disclosure ?? {}) }),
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
