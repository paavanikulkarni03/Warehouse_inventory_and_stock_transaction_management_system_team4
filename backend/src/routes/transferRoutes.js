const express = require('express');
const transferController = require('../controllers/transferController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), transferController.listTransfers);
router.post('/', authenticate, authorize('WAREHOUSE_MANAGER', 'ADMIN'), transferController.createTransfer);

module.exports = router;
