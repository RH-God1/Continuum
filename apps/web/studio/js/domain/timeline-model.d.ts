export interface TimelineTask {
  readonly state: string;
  readonly confirmedAt: string | null;
  readonly latestAt: string | null;
  readonly recovered: boolean;
}
export interface TimelineStep {
  readonly id: string;
  readonly labelKey: string;
  readonly narrativeKey: string;
  readonly hue: string;
  readonly phase: 'complete' | 'current' | 'upcoming';
  readonly at: string | null;
  readonly elapsedMs: number;
  readonly pulse: boolean;
}
export declare const buildTimelineModel: (
  task: TimelineTask,
  now: string,
) => {
  readonly steps: readonly TimelineStep[];
  readonly threadEdges: readonly (readonly string[])[];
  readonly longWait: boolean;
};
