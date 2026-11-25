const fs = require('fs');
const path = require('path');
const { getTraceabilitySummary } = require('./traceabilityMatrix');

const REPORTS_DIR = path.resolve(__dirname, '../../../../test-reports');

/**
 * Generates an honest verification & KPI report from actual Jest JSON outputs.
 * Never fabricates results for unexecuted suites; labels them strictly as NOT RUN.
 */
function buildVerificationReport({ unitSummary = null, dbSummary = null, e2eStatus = 'NOT RUN' } = {}) {
  const traceability = getTraceabilitySummary();

  const unitPassed = unitSummary ? unitSummary.numPassedTests : 0;
  const unitFailed = unitSummary ? unitSummary.numFailedTests : 0;
  const unitTotal = unitSummary ? unitSummary.numTotalTests : 0;

  const dbStatus = dbSummary
    ? dbSummary.numFailedTests === 0 && dbSummary.numTotalTests > 0
      ? 'PASSED'
      : 'FAILED'
    : 'NOT RUN (requires local MySQL .env credentials)';

  return {
    generatedAt: new Date().toISOString(),
    locationScope: 'Hubballi, Karnataka, India',
    traceability: {
      totalRequirements: traceability.totalRequirements,
      mappedRequirements: traceability.mappedRequirements,
      coveragePercent: traceability.coveragePercent,
    },
    suites: {
      'E1+E3+E4+E5 Unit & Contract Tests': {
        status: unitSummary ? (unitFailed === 0 ? 'PASSED' : 'FAILED') : 'NOT RUN',
        passed: unitPassed,
        failed: unitFailed,
        skipped: unitSummary ? unitSummary.numPendingTests : 0,
        total: unitTotal,
      },
      'E2 & API Real-MySQL Integration Tests': {
        status: dbStatus,
        passed: dbSummary ? dbSummary.numPassedTests : 0,
        failed: dbSummary ? dbSummary.numFailedTests : 0,
        skipped: dbSummary ? dbSummary.numPendingTests : 0,
        total: dbSummary ? dbSummary.numTotalTests : 0,
      },
      'Playwright Browser E2E Tests': {
        status: e2eStatus,
        passed: 0,
        failed: 0,
        skipped: 0,
        total: 0,
      },
    },
  };
}

function writeVerificationReports(report) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const jsonPath = path.join(REPORTS_DIR, 'verification-summary.json');
  const mdPath = path.join(REPORTS_DIR, 'verification-summary.md');

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));

  const lines = [
    '# E5 Verification & KPI Summary Report',
    '',
    `- **Generated At:** ${report.generatedAt}`,
    `- **Service Area:** ${report.locationScope}`,
    `- **Requirement Traceability:** ${report.traceability.mappedRequirements}/${report.traceability.totalRequirements} (${report.traceability.coveragePercent}%)`,
    '',
    '## Suite Execution Results (Actuals Only)',
    '',
    '| Suite | Status | Passed | Failed | Skipped | Total |',
    '|---|---|---:|---:|---:|---:|',
  ];

  for (const [name, s] of Object.entries(report.suites)) {
    lines.push(`| ${name} | ${s.status} | ${s.passed} | ${s.failed} | ${s.skipped} | ${s.total} |`);
  }

  fs.writeFileSync(mdPath, lines.join('\n') + '\n');
  return { jsonPath, mdPath };
}

module.exports = {
  buildVerificationReport,
  writeVerificationReports,
};
