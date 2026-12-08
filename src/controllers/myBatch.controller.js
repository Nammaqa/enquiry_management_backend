const db = require('../models');
const { notifyBatchStudents, createNotification } = require('../utils/notify');

const Batch = db.Batch;
const Subject = db.Subject;
const User = db.User;
const Enquiry = db.Enquiry;
const Billing = db.Billing;
const Assignment = db.Assignment;
const AssignmentResponse = db.AssignmentResponse;
const Material = db.Material;
const MockInterview = db.MockInterview;
const Feedback = db.Feedback;
const Doubt = db.Doubt;
const Attendance = db.Attendance;

function classifyBatchGroup(status) {
  const s = String(status || '').toLowerCase().trim();
  if (s === 'completed' || s === 'closed') return 'completed';
  return 'active';
}

function formatPaymentAndLearnerType(student) {
  const s = student.toJSON ? student.toJSON() : student;
  const isUnpaidIntern = Boolean(s.isUnpaidIntern);
  let paymentStatus = 'not paid';
  if (!isUnpaidIntern && s.billing) {
    const amountPaid = parseFloat(s.billing.amountPaid || 0);
    const balance = parseFloat(s.billing.balance || 0);
    const packageCost = parseFloat(s.billing.packageCost || 0);
    if (packageCost > 0 && (balance === 0 || amountPaid >= packageCost)) {
      paymentStatus = 'fully paid';
    } else if (amountPaid > 0 && balance > 0) {
      paymentStatus = 'partially paid';
    }
  }
  return {
    id: s.id,
    name: s.name,
    email: s.email,
    phone: s.phone,
    candidateStatus: s.candidateStatus,
    isUnpaidIntern,
    type: isUnpaidIntern ? 'unpaid' : 'paid',
    typeLabel: isUnpaidIntern ? 'Unpaid' : 'Paid',
    learnerType: isUnpaidIntern ? 'unpaid-intern' : 'student',
    learnerRoleLabel: isUnpaidIntern ? 'Unpaid Intern' : 'Student',
    paymentStatus,
  };
}

const batchIncludes = [
  { model: Subject, as: 'subject', attributes: ['id', 'name', 'code', 'image'] },
  { model: User, as: 'instructor', attributes: ['id', 'name', 'email', 'phone_number'] },
  { model: User, as: 'creator', attributes: ['id', 'name', 'email'] },
];

async function buildEnrichedBatch(batchInstance) {
  const b = batchInstance.toJSON ? batchInstance.toJSON() : { ...batchInstance };
  const [bsEnquiries, primaryEnquiries] = await Promise.all([
    Enquiry.findAll({
      include: [
        {
          model: Batch,
          as: 'enrolledBatches',
          where: { id: b.id },
          attributes: [],
          through: { attributes: [] },
        },
        { model: Billing, as: 'billing', attributes: ['id', 'packageCost', 'amountPaid', 'balance'], required: false },
      ],
      attributes: ['id', 'name', 'email', 'phone', 'candidateStatus', 'isUnpaidIntern'],
    }),
    Enquiry.findAll({
      where: { batchId: b.id },
      include: [
        { model: Billing, as: 'billing', attributes: ['id', 'packageCost', 'amountPaid', 'balance'], required: false },
      ],
      attributes: ['id', 'name', 'email', 'phone', 'candidateStatus', 'isUnpaidIntern'],
    }),
  ]);

  const studentMap = new Map();
  [...bsEnquiries, ...primaryEnquiries].forEach((stu) => {
    if (!studentMap.has(stu.id)) {
      studentMap.set(stu.id, formatPaymentAndLearnerType(stu));
    }
  });
  const enrolledStudents = Array.from(studentMap.values());
  const batchGroup = classifyBatchGroup(b.status);

  return {
    ...b,
    batchGroup,
    isCompleted: batchGroup === 'completed',
    isActive: batchGroup === 'active',
    enrolledCount: enrolledStudents.length,
    studentCount: enrolledStudents.filter((s) => !s.isUnpaidIntern).length,
    unpaidInternCount: enrolledStudents.filter((s) => s.isUnpaidIntern).length,
    enrolledStudents,
  };
}

/**
 * GET /api/my-batches
 * Unified endpoint for Student, Unpaid Intern, Trainer (INSTRUCTOR), Admin, and Counsellor.
 */
exports.getMyBatches = async (req, res) => {
  try {
    if (req.isEnquiryStudent && req.enquiry?.enquiryId) {
      const enquiryId = req.enquiry.enquiryId;
      const student = await Enquiry.findByPk(enquiryId, {
        include: [
          { model: Batch, as: 'batch', include: batchIncludes },
          { model: Batch, as: 'enrolledBatches', include: batchIncludes, through: { attributes: [] } },
          {
            model: db.Package,
            as: 'package',
            attributes: ['id', 'name', 'image'],
            include: [{ model: Subject, as: 'subjects', through: { attributes: [] }, attributes: ['id', 'name', 'code'] }],
          },
        ],
      });

      if (!student) {
        return res.status(404).json({ success: false, message: 'Student account not found' });
      }

      const batchMap = new Map();
      if (student.batch) batchMap.set(student.batch.id, student.batch);
      if (Array.isArray(student.enrolledBatches)) {
        student.enrolledBatches.forEach((b) => batchMap.set(b.id, b));
      }

      const enriched = await Promise.all(Array.from(batchMap.values()).map(buildEnrichedBatch));
      const activeBatches = enriched.filter((b) => b.batchGroup === 'active');
      const completedBatches = enriched.filter((b) => b.batchGroup === 'completed');

      return res.status(200).json({
        success: true,
        role: student.isUnpaidIntern ? 'intern' : 'student',
        isUnpaidIntern: Boolean(student.isUnpaidIntern),
        learnerType: student.isUnpaidIntern ? 'unpaid-intern' : 'student',
        count: enriched.length,
        data: enriched,
        activeBatches,
        completedBatches,
        enrollment: {
          package: student.package || null,
          subjectIds: student.subjectIds || [],
        },
      });
    }

    // Staff / Instructor
    const userId = req.user?.userId || req.user?.id;
    const role = String(req.user?.role || '').toUpperCase();
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const where = {};
    if (role === 'INSTRUCTOR') {
      where.instructorId = userId;
    }

    const batches = await Batch.findAll({
      where,
      include: batchIncludes,
      order: [['createdAt', 'DESC']],
    });

    const enriched = await Promise.all(batches.map(buildEnrichedBatch));
    const activeBatches = enriched.filter((b) => b.batchGroup === 'active');
    const completedBatches = enriched.filter((b) => b.batchGroup === 'completed');

    return res.status(200).json({
      success: true,
      role: role === 'INSTRUCTOR' ? 'trainer' : role.toLowerCase(),
      count: enriched.length,
      data: enriched,
      activeBatches,
      completedBatches,
    });
  } catch (error) {
    console.error('Error in getMyBatches:', error);
    return res.status(500).json({ success: false, message: 'Failed to load My Batches', error: error.message });
  }
};

/**
 * GET /api/my-batches/:batchId/workspace
 * Full batch workspace data for Trainer, Student, or Unpaid Intern.
 */
exports.getBatchWorkspace = async (req, res) => {
  try {
    const batchId = parseInt(req.params.batchId, 10);
    if (!batchId || Number.isNaN(batchId)) {
      return res.status(400).json({ success: false, message: 'Invalid batchId' });
    }

    const batch = await Batch.findByPk(batchId, { include: batchIncludes });
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    const enrichedBatch = await buildEnrichedBatch(batch);

    // Authorization check
    let enquiryId = null;
    if (req.isEnquiryStudent && req.enquiry?.enquiryId) {
      enquiryId = Number(req.enquiry.enquiryId);
      const isMember = enrichedBatch.enrolledStudents.some((s) => Number(s.id) === enquiryId);
      if (!isMember) {
        return res.status(403).json({ success: false, message: 'You are not enrolled in this batch' });
      }
    } else if (req.user) {
      const userId = Number(req.user.userId || req.user.id);
      const role = String(req.user.role || '').toUpperCase();
      if (role === 'INSTRUCTOR' && Number(batch.instructorId) !== userId && Number(batch.createdBy) !== userId) {
        return res.status(403).json({ success: false, message: 'You are not assigned as instructor for this batch' });
      }
    } else {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const submissionWhere = { batchId };
    const mockWhere = { batchId };
    const doubtWhere = { batchId };
    if (enquiryId) {
      submissionWhere.enquiryId = enquiryId;
      mockWhere.enquiryId = enquiryId;
      doubtWhere.enquiryId = enquiryId;
    }

    const [assignments, submissions, materials, mockInterviews, feedbacks, doubts, attendances] = await Promise.all([
      Assignment.findAll({
        where: { batchId },
        include: [
          { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
          { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        ],
        order: [['createdDate', 'DESC']],
      }),
      AssignmentResponse.findAll({
        where: submissionWhere,
        include: [
          { model: Assignment, as: 'assignment', attributes: ['id', 'title', 'description', 'deliverable', 'dueDate'] },
          { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'isUnpaidIntern'] },
          { model: User, as: 'reviewer', attributes: ['id', 'name', 'email'] },
        ],
        order: [['submittedOn', 'DESC']],
      }),
      Material.findAll({
        where: { batchId },
        include: [
          { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
          { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        ],
        order: [['uploadedOn', 'DESC']],
      }),
      MockInterview.findAll({
        where: mockWhere,
        include: [
          { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'phone', 'isUnpaidIntern'] },
          { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      Feedback.findAll({
        where: { batchId },
        include: [
          { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'isUnpaidIntern'] },
          { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      Doubt.findAll({
        where: doubtWhere,
        include: [
          { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
          { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'isUnpaidIntern'] },
          { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
          { model: User, as: 'responder', attributes: ['id', 'name', 'email'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      Attendance.findAll({
        where: { batchId },
        attributes: ['enquiryId', 'attendanceCount'],
        raw: true,
      }),
    ]);

    const attMap = {};
    attendances.forEach((a) => {
      attMap[a.enquiryId] = (attMap[a.enquiryId] || 0) + (a.attendanceCount || 0);
    });

    enrichedBatch.enrolledStudents = enrichedBatch.enrolledStudents.map((s) => ({
      ...s,
      attendanceCount: attMap[s.id] || 0,
    }));

    return res.status(200).json({
      success: true,
      data: {
        batch: enrichedBatch,
        assignments,
        submissions,
        materials,
        mockInterviews,
        feedbacks,
        doubts,
      },
    });
  } catch (error) {
    console.error('Error in getBatchWorkspace:', error);
    return res.status(500).json({ success: false, message: 'Failed to load batch workspace', error: error.message });
  }
};

/**
 * PATCH /api/my-batches/:batchId/class-link
 * Assigned instructor (or Admin/Counsellor) updates the live class link & notifies learners.
 */
exports.updateClassLink = async (req, res) => {
  try {
    const batchId = parseInt(req.params.batchId, 10);
    const { sessionLink } = req.body || {};
    const userId = req.user?.userId || req.user?.id;
    const role = String(req.user?.role || '').toUpperCase();

    const batch = await Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    if (role === 'INSTRUCTOR' && Number(batch.instructorId) !== Number(userId) && Number(batch.createdBy) !== Number(userId)) {
      return res.status(403).json({ success: false, message: 'Only the assigned trainer can update this batch class link' });
    }
    if (!['INSTRUCTOR', 'ADMIN', 'COUNSELLOR'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const cleanLink = sessionLink ? String(sessionLink).trim() : null;
    batch.sessionLink = cleanLink;
    await batch.save();

    await notifyBatchStudents({
      batchId: batch.id,
      actorType: 'user',
      actorId: userId,
      actorName: req.user?.name || 'Trainer',
      type: 'class_link_updated',
      title: `Class link updated — ${batch.name || batch.code}`,
      message: cleanLink
        ? `${req.user?.name || 'Your trainer'} updated the live class link for ${batch.name || batch.code}.`
        : `Class link was cleared for ${batch.name || batch.code}.`,
      metadata: { batchId: batch.id, batchCode: batch.code, sessionLink: cleanLink, tab: 'assign' },
    });

    return res.status(200).json({
      success: true,
      message: 'Class link updated and students notified',
      data: batch,
    });
  } catch (error) {
    console.error('Error in updateClassLink:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * PATCH /api/my-batches/:batchId/status
 * Update batch status ('yet to start' | 'In progress' | 'completed') and notify learners.
 */
exports.updateBatchStatus = async (req, res) => {
  try {
    const batchId = parseInt(req.params.batchId, 10);
    const { status } = req.body || {};
    const userId = req.user?.userId || req.user?.id;
    const role = String(req.user?.role || '').toUpperCase();

    if (!['yet to start', 'In progress', 'completed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be "yet to start", "In progress", or "completed"' });
    }

    const batch = await Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    if (role === 'INSTRUCTOR' && Number(batch.instructorId) !== Number(userId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    if (!['INSTRUCTOR', 'ADMIN', 'COUNSELLOR'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    batch.status = status;
    await batch.save();

    await notifyBatchStudents({
      batchId: batch.id,
      actorType: 'user',
      actorId: userId,
      actorName: req.user?.name || 'Admin',
      type: 'batch_status_updated',
      title: `Batch status: ${status} — ${batch.name || batch.code}`,
      message: `Batch ${batch.name || batch.code} is now marked as "${status}".`,
      metadata: { batchId: batch.id, batchCode: batch.code, status },
    });

    if (batch.instructorId && Number(batch.instructorId) !== Number(userId)) {
      await createNotification({
        recipientType: 'user',
        recipientId: batch.instructorId,
        actorType: 'user',
        actorId: userId,
        actorName: req.user?.name || 'Admin',
        batchId: batch.id,
        type: 'batch_status_updated',
        title: `Batch status updated — ${batch.name || batch.code}`,
        message: `Batch ${batch.name || batch.code} status changed to "${status}".`,
        metadata: { batchId: batch.id, batchCode: batch.code, status },
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Batch status updated',
      data: batch,
    });
  } catch (error) {
    console.error('Error in updateBatchStatus:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};
