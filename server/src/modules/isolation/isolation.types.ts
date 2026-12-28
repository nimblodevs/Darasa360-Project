export interface IsolationTestResult {
  id: string;
  criterion: string;
  category: 'Auth & 2FA' | 'Organizations & Scope' | 'DB Constraints & RLS' | 'Audit & Boundaries';
  name: string;
  expected: string;
  actual: string;
  status: 'PASSED' | 'FAILED';
  durationMs: number;
}

export interface IsolationSuiteReport {
  runAt: string;
  total: number;
  passed: number;
  failed: number;
  results: IsolationTestResult[];
  boundaryViolations: Array<{
    file: string;
    importedPath: string;
    reason: string;
  }>;
}
