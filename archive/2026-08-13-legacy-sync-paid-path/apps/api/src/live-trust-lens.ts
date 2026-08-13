/**
 * Production Personal Trust Lens Minds provider.
 *
 * The API process receives no credential. It selects only fixed Broker
 * operations over a local Unix Socket; the native Broker alone reads
 * Keychain and constructs authenticated Minds requests. The provider mints
 * an egress approval only while server.ts proves that one exact two-step UI
 * confirmation has been consumed.
 */
import {
  BrokerMindsClient,
  MindsApiError,
  MindsRuntimeControl,
  VerifiableMindsAdapter,
  createMindsBrokerInvoker,
  createMindsEgressApproval,
  type NativeBrokerCall,
} from '@continuum/minds-adapter';
import {
  MindsBackedPersonalTrustLensExplainer,
  SQLiteMindsAuditSink,
  StoreBackedMindsAdmission,
  type LiveEnvironmentConfig,
  type PersonalTrustLensExplanationProvider,
} from '@continuum/controller';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import {
  DEFAULT_BROKER_SOCKET,
  callBroker,
} from '@continuum/secret-broker/channel';

import type { TrustLensConfirmedExecutionGuard } from './server.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1_000;
const APPROVAL_TTL_MS = 10 * 60 * 1_000;

export interface BrokerTrustLensFactoryOptions {
  readonly config: LiveEnvironmentConfig;
  readonly socketPath?: string;
  readonly nativeBrokerCall?: NativeBrokerCall;
  readonly now?: () => Date;
  readonly interactionIdFactory?: () => string;
}

export type BrokerTrustLensProviderFactory = (
  store: ContinuumSQLiteStore,
  confirmation: TrustLensConfirmedExecutionGuard,
) => PersonalTrustLensExplanationProvider;

export const createBrokerTrustLensProviderFactory = (
  options: BrokerTrustLensFactoryOptions,
): BrokerTrustLensProviderFactory => {
  const now = options.now ?? (() => new Date());
  const socketPath = options.socketPath ?? DEFAULT_BROKER_SOCKET;
  const nativeBrokerCall: NativeBrokerCall =
    options.nativeBrokerCall ??
    ((action, parameters, brokerOptions) =>
      callBroker(action, parameters, brokerOptions));

  return (store, confirmation) => {
    const client = new BrokerMindsClient({
      invoke: createMindsBrokerInvoker({
        callBroker: nativeBrokerCall,
        socketPath,
        createError: (input) => new MindsApiError(input),
      }),
    });
    const admission = new StoreBackedMindsAdmission({
      store,
      config: options.config,
      windowStartIso: () =>
        new Date(now().getTime() - ONE_DAY_MS).toISOString(),
      // The browser surface deliberately has no retry override. A dangling
      // STARTED interaction must be reviewed through the operator CLI first.
      acknowledgedInteractionIds: () => [],
      // These return true only because the provider can be reached solely
      // from server.ts after its exact confirmation token is consumed; the
      // guard below re-proves that fact against the actual context bytes.
      cognitionSpendApproved: () => true,
      personalMemoryEgressApproved: () => true,
    });
    const adapter = new VerifiableMindsAdapter({
      mindId: options.config.mindId,
      client,
      audit: new SQLiteMindsAuditSink(store),
      runtimeControl: new MindsRuntimeControl({
        maxCallsPerWindow: 4,
        windowMs: 60_000,
      }),
      minimumCognitionBalance: options.config.minimumCognitionBalance,
      maxPromptUtf8Bytes: 1_048_576,
      timeoutMs: 280_000,
      admission,
      now,
      ...(options.interactionIdFactory === undefined
        ? {}
        : { interactionIdFactory: options.interactionIdFactory }),
    });
    return new MindsBackedPersonalTrustLensExplainer(
      adapter,
      async (context) => {
        confirmation.assertConfirmed(context);
        const approvedAt = now();
        return {
          egressApproval: createMindsEgressApproval({
            workspaceId: context.workspaceId,
            task: 'explanation',
            privateInput: context,
            approvedBy: options.config.operatorUserId,
            approvedAt: approvedAt.toISOString(),
            expiresAt: new Date(
              approvedAt.getTime() + APPROVAL_TTL_MS,
            ).toISOString(),
          }),
        };
      },
    );
  };
};
