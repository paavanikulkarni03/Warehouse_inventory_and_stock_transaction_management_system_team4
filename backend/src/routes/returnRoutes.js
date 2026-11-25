const express = require('express');
const returnController = require('../controllers/returnController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, returnController.listReturns);
router.post('/', authenticate, authorize('CUSTOMER'), returnController.requestReturn);
router.get('/:id/recommendations', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), returnController.getReturnRecommendations);
router.patch('/:id/inspect', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), returnController.inspectReturn);

module.exports = router;
