const express = require('express');
const adminController = require('../controllers/adminController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/roles', authenticate, authorize('ADMIN'), adminController.getRoles);
router.get('/users', authenticate, authorize('ADMIN'), adminController.getUsers);
router.post('/users', authenticate, authorize('ADMIN'), adminController.createStaffOrUser);
router.patch('/users/:id', authenticate, authorize('ADMIN'), adminController.updateUser);
router.get('/audits', authenticate, authorize('ADMIN'), adminController.getAudits);
router.get('/reservations', authenticate, authorize('SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN'), adminController.getReservations);
router.get('/reports/summary', authenticate, authorize('WAREHOUSE_MANAGER', 'ADMIN'), adminController.getReportsSummary);
router.get('/reports/engines', authenticate, authorize('WAREHOUSE_MANAGER', 'ADMIN'), adminController.getEngineMetrics);

module.exports = router;
