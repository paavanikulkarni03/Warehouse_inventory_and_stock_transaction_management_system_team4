const express = require('express');
const warehouseController = require('../controllers/warehouseController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', warehouseController.getWarehouses);
router.get('/presets', warehouseController.getHubballiPresets);
router.post('/', authenticate, authorize('ADMIN'), warehouseController.createWarehouse);
router.put('/:id', authenticate, authorize('ADMIN'), warehouseController.updateWarehouse);

module.exports = router;
