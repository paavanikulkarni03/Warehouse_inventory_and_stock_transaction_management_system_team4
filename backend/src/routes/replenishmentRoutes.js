const express = require('express');
const replenishmentController = require('../controllers/replenishmentController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), replenishmentController.listReplenishments);
router.post('/expire-overdue', authenticate, authorize('WAREHOUSE_MANAGER', 'ADMIN'), replenishmentController.expireOverdue);
router.post('/:id/fulfill', authenticate, authorize('WAREHOUSE_MANAGER', 'ADMIN'), replenishmentController.fulfillReplenishment);

module.exports = router;
