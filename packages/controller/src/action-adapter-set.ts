/**
 * The canonical set of execution adapters, in one place, so the API server
 * and the behavioral pin ("every adapter-backed capability has an adapter")
 * build the registry from the same list instead of two hand copies that can
 * drift. Each adapter is included only when its ports are supplied; the gate
 * refuses an adapter-backed capability whose adapter is absent, loudly.
 */
import {
  createContinuityBriefExporter,
  type ActionAdapter,
} from './action-adapters.js';
import {
  createFollowUpPrepareAdapter,
  type FollowUpConfirmationPort,
  type FollowUpResolverPort,
} from './followup-prepare.js';

export interface ActionAdapterPorts {
  /** Absolute root for `export.continuity.brief`; omit to leave it unregistered. */
  readonly exportRoot?: string;
  /** Ports for `creation.followup.prepare`; omit to leave it unregistered. */
  readonly followUp?: {
    readonly resolver: FollowUpResolverPort;
    readonly confirmations: FollowUpConfirmationPort;
  };
}

export const createActionAdapters = (
  ports: ActionAdapterPorts,
): readonly ActionAdapter[] => [
  ...(ports.exportRoot === undefined
    ? []
    : [createContinuityBriefExporter(ports.exportRoot)]),
  ...(ports.followUp === undefined
    ? []
    : [createFollowUpPrepareAdapter(ports.followUp)]),
];
