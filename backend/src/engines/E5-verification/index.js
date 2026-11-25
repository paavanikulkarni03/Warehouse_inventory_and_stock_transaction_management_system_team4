const traceability = require('./traceabilityMatrix');
const kpiReporter = require('./kpiReporter');

module.exports = {
  ...traceability,
  ...kpiReporter,
};
