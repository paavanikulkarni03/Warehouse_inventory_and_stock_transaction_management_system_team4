const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildVerificationReport, writeVerificationReports } = require('../kpiReporter');

const backendDir = path.resolve(__dirname, '../../../../');
const tmpUnitJson = path.resolve(__dirname, '../../../../../test-reports/.jest-unit.json');

fs.mkdirSync(path.dirname(tmpUnitJson), { recursive: true });

const res = spawnSync(
  process.execPath,
  [
    require.resolve('jest/bin/jest'),
    'src/engines/E1-allocation/tests',
    'src/engines/E3-concurrency/tests',
    'src/engines/E4-web/tests',
    'src/engines/E5-verification/tests',
    '--runInBand',
    '--json',
    `--outputFile=${tmpUnitJson}`,
  ],
  {
    cwd: backendDir,
    env: { ...process.env, NODE_ENV: 'test' },
    encoding: 'utf8',
  }
);

let unitSummary = null;
if (fs.existsSync(tmpUnitJson)) {
  unitSummary = JSON.parse(fs.readFileSync(tmpUnitJson, 'utf8'));
  fs.unlinkSync(tmpUnitJson);
}

const report = buildVerificationReport({
  unitSummary,
  dbSummary: null, // Real MySQL suites require local DB credentials in .env
  e2eStatus: 'NOT RUN (requires local MySQL .env credentials & running dev servers)',
});

const paths = writeVerificationReports(report);
console.log('Generated E5 verification reports:', paths);
if (res.status !== 0) {
  process.exit(res.status || 1);
}
