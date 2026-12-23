const fs = require('fs');
const path = require('path');
const E5 = require('../index');

describe('E5 – Requirements and Verification Engine', () => {
  test('maps all 20 required scenarios to existing test files', () => {
    const summary = E5.getTraceabilitySummary();
    expect(summary.totalRequirements).toBe(20);
    expect(summary.mappedRequirements).toBe(20);
    expect(summary.coveragePercent).toBe(100);

    const repoRoot = path.resolve(__dirname, '../../../../../');
    for (const req of summary.requirements) {
      for (const relPath of req.suites) {
        expect(fs.existsSync(path.join(repoRoot, relPath))).toBe(true);
      }
    }
  });

  test('never fabricates unexecuted DB or E2E results in verification report', () => {
    const report = E5.buildVerificationReport({
      unitSummary: { numPassedTests: 18, numFailedTests: 0, numPendingTests: 0, numTotalTests: 18 },
      dbSummary: null,
      e2eStatus: 'NOT RUN',
    });

    expect(report.suites['E1+E3+E4+E5 Unit & Contract Tests'].status).toBe('PASSED');
    expect(report.suites['E2 & API Real-MySQL Integration Tests'].status).toMatch(/NOT RUN/);
    expect(report.suites['Playwright Browser E2E Tests'].status).toBe('NOT RUN');
  });
});
