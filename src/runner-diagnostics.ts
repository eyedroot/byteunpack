export type RunnerDiagnostic = {
  message: string;
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
};

export class RunnerExecutionError extends Error {
  constructor(message: string, readonly diagnostics: readonly RunnerDiagnostic[]) {
    super(message);
  }
}
