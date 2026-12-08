const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notification.controller');
const sharedAuth = require('../middlewares/sharedAuth.middleware');
const auth = require('../middlewares/auth.middleware');

router.get('/', sharedAuth, notificationController.getMyNotifications);
router.patch('/read-all', sharedAuth, notificationController.markAllNotificationsRead);
router.patch('/:id/read', sharedAuth, notificationController.markNotificationRead);
router.post('/broadcast', auth, notificationController.broadcastNotification);

module.exports = router;
