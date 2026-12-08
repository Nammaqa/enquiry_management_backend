const db = require('../models');

/**
 * Create one notification record safely (never breaks primary flow on failure).
 */
async function createNotification({
  recipientType,
  recipientId,
  actorType = 'system',
  actorId = null,
  actorName = 'System',
  batchId = null,
  type,
  title,
  message,
  metadata = null,
}) {
  if (!recipientType || !recipientId || !type || !title || !message) return null;
  try {
    return await db.Notification.create({
      recipientType,
      recipientId: Number(recipientId),
      actorType,
      actorId: actorId ? Number(actorId) : null,
      actorName: actorName ? String(actorName).slice(0, 120) : 'System',
      batchId: batchId ? Number(batchId) : null,
      type: String(type).slice(0, 64),
      title: String(title).slice(0, 255),
      message: String(message),
      metadata,
      isRead: false,
    });
  } catch (err) {
    console.warn('Notification creation failed:', err.message);
    return null;
  }
}

/**
 * Get all unique Enquiry IDs enrolled in a batch (via BatchStudent or Enquiry.batchId).
 */
async function getBatchLearnerIds(batchId) {
  if (!batchId) return [];
  const [bsRows, primaryRows] = await Promise.all([
    db.BatchStudent.findAll({ where: { batchId }, attributes: ['enquiryId'], raw: true }),
    db.Enquiry.findAll({ where: { batchId }, attributes: ['id'], raw: true }),
  ]);
  const ids = new Set();
  bsRows.forEach((r) => r.enquiryId && ids.add(Number(r.enquiryId)));
  primaryRows.forEach((r) => r.id && ids.add(Number(r.id)));
  return Array.from(ids);
}

/**
 * Notify every student and unpaid intern enrolled in a batch.
 */
async function notifyBatchStudents({
  batchId,
  actorType = 'user',
  actorId = null,
  actorName = 'Trainer',
  type,
  title,
  message,
  metadata = null,
  excludeEnquiryId = null,
}) {
  try {
    const learnerIds = await getBatchLearnerIds(batchId);
    const targets = excludeEnquiryId
      ? learnerIds.filter((id) => Number(id) !== Number(excludeEnquiryId))
      : learnerIds;
    if (targets.length === 0) return [];

    const rows = targets.map((enquiryId) => ({
      recipientType: 'enquiry',
      recipientId: enquiryId,
      actorType,
      actorId: actorId ? Number(actorId) : null,
      actorName: actorName ? String(actorName).slice(0, 120) : 'Trainer',
      batchId: Number(batchId),
      type: String(type).slice(0, 64),
      title: String(title).slice(0, 255),
      message: String(message),
      metadata,
      isRead: false,
    }));

    return await db.Notification.bulkCreate(rows);
  } catch (err) {
    console.warn('notifyBatchStudents failed:', err.message);
    return [];
  }
}

module.exports = {
  createNotification,
  getBatchLearnerIds,
  notifyBatchStudents,
};
