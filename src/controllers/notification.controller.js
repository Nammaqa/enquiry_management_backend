const db = require('../models');
const { createNotification, notifyBatchStudents } = require('../utils/notify');

const Notification = db.Notification;
const Batch = db.Batch;

/**
 * GET /api/notifications
 * Returns notifications for the currently authenticated User or Enquiry Student/Intern.
 */
exports.getMyNotifications = async (req, res) => {
  try {
    const recipientType = req.isEnquiryStudent ? 'enquiry' : 'user';
    const recipientId = req.isEnquiryStudent
      ? req.enquiry?.enquiryId
      : (req.user?.userId || req.user?.id);

    if (!recipientId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const where = {
      recipientType,
      recipientId: Number(recipientId),
    };

    if (req.query.batchId) {
      const bid = parseInt(req.query.batchId, 10);
      if (!Number.isNaN(bid)) where.batchId = bid;
    }
    if (req.query.unreadOnly === 'true' || req.query.unreadOnly === '1') {
      where.isRead = false;
    }

    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);

    const [items, unreadCount] = await Promise.all([
      Notification.findAll({
        where,
        include: [
          { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'], required: false },
        ],
        order: [['createdAt', 'DESC']],
        limit,
      }),
      Notification.count({
        where: {
          recipientType,
          recipientId: Number(recipientId),
          isRead: false,
        },
      }),
    ]);

    return res.status(200).json({
      success: true,
      unreadCount,
      count: items.length,
      data: items,
    });
  } catch (error) {
    console.error('Error in getMyNotifications:', error);
    return res.status(500).json({ success: false, message: 'Failed to load notifications', error: error.message });
  }
};

/**
 * PATCH /api/notifications/:id/read
 */
exports.markNotificationRead = async (req, res) => {
  try {
    const { id } = req.params;
    const recipientType = req.isEnquiryStudent ? 'enquiry' : 'user';
    const recipientId = req.isEnquiryStudent
      ? req.enquiry?.enquiryId
      : (req.user?.userId || req.user?.id);

    const notif = await Notification.findByPk(id);
    if (!notif) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    if (notif.recipientType !== recipientType || Number(notif.recipientId) !== Number(recipientId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    await notif.update({ isRead: true, readAt: new Date() });
    return res.status(200).json({ success: true, data: notif });
  } catch (error) {
    console.error('Error in markNotificationRead:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * PATCH /api/notifications/read-all
 */
exports.markAllNotificationsRead = async (req, res) => {
  try {
    const recipientType = req.isEnquiryStudent ? 'enquiry' : 'user';
    const recipientId = req.isEnquiryStudent
      ? req.enquiry?.enquiryId
      : (req.user?.userId || req.user?.id);

    if (!recipientId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const [updatedCount] = await Notification.update(
      { isRead: true, readAt: new Date() },
      {
        where: {
          recipientType,
          recipientId: Number(recipientId),
          isRead: false,
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read',
      updatedCount,
    });
  } catch (error) {
    console.error('Error in markAllNotificationsRead:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /api/notifications/broadcast
 * Trainer/Admin/Counsellor sends an announcement notification to one or all assigned batches.
 */
exports.broadcastNotification = async (req, res) => {
  try {
    const userId = req.user?.userId || req.user?.id;
    const role = String(req.user?.role || '').toUpperCase();
    const actorName = req.user?.name || 'Trainer';

    if (!userId || !['INSTRUCTOR', 'ADMIN', 'COUNSELLOR', 'HR'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Only staff or trainers can send batch announcements' });
    }

    const { batchId, target = 'all', title, message } = req.body || {};
    const cleanMessage = String(message || '').trim();
    if (!cleanMessage) {
      return res.status(400).json({ success: false, message: 'message is required' });
    }

    let targetBatches = [];
    if (batchId && batchId !== 'all') {
      const b = await Batch.findByPk(batchId);
      if (!b) return res.status(404).json({ success: false, message: 'Batch not found' });
      targetBatches = [b];
    } else if (role === 'INSTRUCTOR') {
      targetBatches = await Batch.findAll({ where: { instructorId: userId } });
    } else if (target === 'all') {
      targetBatches = await Batch.findAll();
    }

    let sentCount = 0;
    for (const b of targetBatches) {
      const created = await notifyBatchStudents({
        batchId: b.id,
        actorType: 'user',
        actorId: userId,
        actorName,
        type: 'announcement',
        title: title ? String(title).trim() : `Announcement — ${b.name || b.code}`,
        message: cleanMessage,
        metadata: { batchId: b.id, batchCode: b.code, tab: 'notifications' },
      });
      sentCount += created.length;
    }

    // Also record a confirmation copy for the sender if helpful? Keep sender's inbox clean; return count.
    return res.status(201).json({
      success: true,
      message: `Notification sent to ${sentCount} learner(s) across ${targetBatches.length} batch(es)`,
      sentCount,
      batchCount: targetBatches.length,
    });
  } catch (error) {
    console.error('Error in broadcastNotification:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};
