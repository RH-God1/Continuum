export interface ProofValue {
  readonly visible: string;
  readonly copy: string;
}

export declare const redactText: (value: unknown) => string;
export declare const redactValue: (value: unknown, key?: string) => unknown;
export declare const proofValue: (value: unknown) => ProofValue;

