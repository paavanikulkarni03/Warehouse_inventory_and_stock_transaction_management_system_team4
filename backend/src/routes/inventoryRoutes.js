const express = require('express');
const inventoryController = require('../controllers/inventoryController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), inventoryController.getInventory);
router.patch('/adjust', authenticate, authorize('WAREHOUSE_MANAGER', 'ADMIN'), inventoryController.adjustInventory);

module.exports = router;
