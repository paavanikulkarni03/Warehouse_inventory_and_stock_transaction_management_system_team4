const express = require('express');
const orderController = require('../controllers/orderController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/checkout', authenticate, authorize('CUSTOMER'), orderController.checkout);
router.get('/', authenticate, orderController.listOrders);
router.get('/:id', authenticate, orderController.getOrderDetails);
router.patch('/:id/status', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), orderController.updateOrderStatus);

module.exports = router;
