import { describe, expect, it } from 'vitest';

import {
  UNUSED_MINDS_CREDENTIAL_ENVIRONMENT_NAMES,
  scrubUnusedMindsCredentials,
} from '../src/runtime-security.js';

describe('the credential-opaque API process boundary', () => {
  it('removes every legacy Minds credential alias while retaining unrelated config', () => {
    const environment: NodeJS.ProcessEnv = {
      MINDS_BUILDER_API_KEY: 'must-disappear',
      BUILDER_API_KEY: 'must-also-disappear',
      CONTINUUM_DB_PATH: '/kept',
    };
    expect(scrubUnusedMindsCredentials(environment)).toEqual(
      UNUSED_MINDS_CREDENTIAL_ENVIRONMENT_NAMES,
    );
    expect(environment).toEqual({ CONTINUUM_DB_PATH: '/kept' });
    expect(scrubUnusedMindsCredentials(environment)).toEqual([]);
  });
});
