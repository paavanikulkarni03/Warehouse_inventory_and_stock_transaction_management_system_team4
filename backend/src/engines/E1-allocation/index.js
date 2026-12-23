const hubballiLocations = require('./hubballiLocations');
const haversine = require('./haversine');
const allocator = require('./allocator');
const minHeap = require('./minHeap');
const priorityQueue = require('./priorityQueue');
const binarySearch = require('./binarySearch');
const productAllocation = require('./productAllocation');
const warehouseRecommendation = require('./warehouseRecommendation');
const simultaneousOrders = require('./simultaneousOrders');

module.exports = {
  ...hubballiLocations,
  ...haversine,
  ...allocator,
  ...minHeap,
  ...priorityQueue,
  ...binarySearch,
  ...productAllocation,
  ...warehouseRecommendation,
  ...simultaneousOrders,
};
