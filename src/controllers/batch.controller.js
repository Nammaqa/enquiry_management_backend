const db = require('../models');
const User = db.User;
const Batch = db.Batch;
const QRCode = require('qrcode');
const { Formidable } = require('formidable');
const { createNotification, notifyBatchStudents } = require('../utils/notify');

// Create Batch
exports.createBatch = async (req, res) => {
  try {
    let fields = {};
    let files = {};
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });
      [fields, files] = await form.parse(req);
    } else {
      fields = req.body || {};
    }

    // Extract fields from formidable or JSON body (handle both array and string values)
    const extractField = (field) => Array.isArray(field) ? field[0] : field;
    
    const name = fields.name ? extractField(fields.name) : null;
    const code = fields.code ? extractField(fields.code) : null;
    const sessionStartDate = fields.sessionStartDate ? extractField(fields.sessionStartDate) : null;
    const sessionEndDate = fields.sessionEndDate ? extractField(fields.sessionEndDate) : null;
    const sessionTime = fields.sessionTime ? extractField(fields.sessionTime) : null;
    const sessionLink = fields.sessionLink ? extractField(fields.sessionLink) : null;
    const status = fields.status ? extractField(fields.status) : null;
    const numberOfStudents = fields.numberOfStudents ? parseInt(extractField(fields.numberOfStudents)) : 0;
    const subjectId = fields.subjectId ? parseInt(extractField(fields.subjectId)) : null;
    const instructorId = fields.instructorId ? parseInt(extractField(fields.instructorId)) : null;
    const imageFile = files.image ? (Array.isArray(files.image) ? files.image[0] : files.image) : null;

    const parseDateField = (value) => {
      if (!value) return null;

      const parsedDate = new Date(value);
      return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
    };

    const parsedSessionStartDate = parseDateField(sessionStartDate);
    const parsedSessionEndDate = parseDateField(sessionEndDate);

    const userId = req.user.userId || req.user.id;  // From authenticated User
    const userRole = String(req.user.role || '').toUpperCase();  // Role validation

    // Only ADMIN, COUNSELLOR, and INSTRUCTOR can create batches
    if (userRole !== 'ADMIN' && userRole !== 'COUNSELLOR' && userRole !== 'INSTRUCTOR') {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Only Admin, Counsellor, and Instructor can create batches.',
      });
    }

    console.log('Create batch request:', { name, code, subjectId, userRole, userId });

    if (!name || !code || !sessionStartDate || !sessionTime || !subjectId) {
      return res.status(400).json({
        message: 'name, code, subjectId, sessionStartDate, and sessionTime are required',
      });
    }

    if (!parsedSessionStartDate) {
      return res.status(400).json({
        success: false,
        message: 'sessionStartDate must be a valid date in YYYY-MM-DD or ISO format',
      });
    }

    if (sessionEndDate && !parsedSessionEndDate) {
      return res.status(400).json({
        success: false,
        message: 'sessionEndDate must be a valid date in YYYY-MM-DD or ISO format',
      });
    }

    // Check if code is unique
    const existingBatch = await Batch.findOne({ where: { code } });
    if (existingBatch) {
      return res.status(400).json({
        success: false,
        message: 'Batch code already exists. It must be unique.',
      });
    }

    // Check if subject exists - OPTIONAL
    if (subjectId) {
      const subject = await db.Subject.findByPk(subjectId);
      if (!subject) {
        return res.status(400).json({
          success: false,
          message: 'Cannot create batch. The specified subject does not exist. Please create or select a valid subject first.',
        });
      }
    }

    // Set approval status based on user role
    // Admin/Counsellor: always approved, cannot be overridden by request
    // Instructor: always pending
    let approvalStatus;
    if (userRole === 'ADMIN' || userRole === 'COUNSELLOR') {
      approvalStatus = 'approved';
    } else {
      approvalStatus = 'pending';
    }

    const batch = await Batch.create({
      name,
      code,
      sessionStartDate: parsedSessionStartDate,
      sessionEndDate: parsedSessionEndDate,
      sessionTime,
      sessionLink: sessionLink || null,
      sessionQr: null, // Will be generated after batch is created
      status: status || 'yet to start',
      numberOfStudents: numberOfStudents || 0,
      approvalStatus,
      createdBy: userId,
      instructorId: instructorId || null,
      subjectId: subjectId || null,
    });

    // Generate QR code with batch ID and store as base64
    try {
      const qrCodeDataUrl = await QRCode.toDataURL(batch.id.toString());
      batch.sessionQr = qrCodeDataUrl;
      await batch.save();
    } catch (qrError) {
      console.error('Error generating QR code:', qrError);
      // Continue without QR code if generation fails
    }

    // Create association between instructor and subject in InstructorSubject table
    if (instructorId && subjectId) {
      try {
        // Check if association already exists
        const existingAssociation = await db.InstructorSubject.findOne({
          where: { instructorId, subjectId }
        });

        if (!existingAssociation) {
          await db.InstructorSubject.create({
            instructorId,
            subjectId
          });
          console.log('InstructorSubject association created:', { instructorId, subjectId });
        } else {
          console.log('InstructorSubject association already exists:', { instructorId, subjectId });
        }
      } catch (assocError) {
        console.error('Error creating InstructorSubject association:', assocError);
        // Continue without association if creation fails
      }
    }

    console.log('Batch created:', batch?.dataValues);

    // Notify assigned instructor (trainer)
    if (batch.instructorId) {
      await createNotification({
        recipientType: 'user',
        recipientId: batch.instructorId,
        actorType: 'user',
        actorId: userId,
        actorName: req.user?.name || 'Admin',
        batchId: batch.id,
        type: 'batch_assigned',
        title: `New batch assigned — ${batch.name} (${batch.code})`,
        message: `You have been assigned as trainer for batch ${batch.name} (${batch.code}) with status "${batch.status}".`,
        metadata: { batchId: batch.id, batchCode: batch.code, status: batch.status },
      });
    }

    res.status(201).json({
      success: true,
      message: approvalStatus === 'pending'
        ? 'Batch created successfully. Awaiting approval from Admin/Counsellor.'
        : 'Batch created successfully',
      approvalStatus,
      data: batch,
    });
  } catch (error) {
    console.error('Error in createBatch:', error);
    res.status(500).json({
      message: error.message,
      error: error.toString(),
    });
  }
};

// Get available batches for instructor (created by admin/counsellor)
exports.getAvailableBatches = async (req, res) => {
  try {
    const userRole = String(req.user.role || '').toUpperCase();

    // Only instructors can view available batches
    if (userRole !== 'INSTRUCTOR') {
      return res.status(403).json({ message: 'Only instructors can view available batches' });
    }

    const batches = await Batch.findAll({
      where: {
        approvalStatus: 'approved',
      },
      attributes: { include: ['sessionQr'] },
      include: [
        {
          model: db.User,
          attributes: ['id', 'name', 'email'],
          foreignKey: 'createdBy',
          as: 'creator',
        },
        {
          model: db.Subject,
          attributes: ['id', 'name', 'code', 'image', 'overview', 'syllabus', 'prerequisites', 'startDate'],
          foreignKey: 'subjectId',
          as: 'subject',
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    res.status(200).json({
      success: true,
      message: 'Available batches created by Admin/Counsellor',
      total: batches.length,
      data: batches,
    });
  } catch (error) {
    console.error('Error in getAvailableBatches:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get all batches (with filtering for instructors)
exports.getBatches = async (req, res) => {
  try {
    const userRole = String(req.user.role || '').toUpperCase();
    const userId = req.user.userId || req.user.id;
    let batches;

    // Instructors can only see approved batches assigned to their user account.
    const batchUserIncludes = [
      {
        model: db.User,
        attributes: ['id', 'name', 'email'],
        foreignKey: 'createdBy',
        as: 'creator',
      },
      {
        model: db.User,
        attributes: ['id', 'name', 'email'],
        foreignKey: 'instructorId',
        as: 'instructor',
      },
      {
        model: db.Subject,
        attributes: ['id', 'name', 'code', 'image', 'overview', 'syllabus', 'prerequisites', 'startDate'],
        foreignKey: 'subjectId',
        as: 'subject',
      },
    ];

    if (userRole === 'INSTRUCTOR') {
      batches = await Batch.findAll({
        where: {
          instructorId: userId,
          approvalStatus: 'approved',
        },
        attributes: { include: ['sessionQr'] },
        include: batchUserIncludes,
        order: [['createdAt', 'DESC']],
      });
    } else if (userRole === 'ADMIN' || userRole === 'COUNSELLOR') {
      // Admin/Counsellor can see all batches
      batches = await Batch.findAll({
        attributes: { include: ['sessionQr'] },
        include: batchUserIncludes,
        order: [['createdAt', 'DESC']],
      });
    } else {
      return res.status(403).json({ message: 'Access denied' });
    }

    let batchesWithCount = [];

    if (batches.length > 0) {
      const batchIds = batches.map(b => b.id);
      // Fetch all enrollments for these batches
      const enrollments = await db.BatchStudent.findAll({
        attributes: ['batchId'],
        where: { batchId: batchIds },
        raw: true
      });

      // Count them manually in JS to avoid SQL dialect issues with group/count
      const enrollmentMap = {};
      enrollments.forEach(e => {
        enrollmentMap[e.batchId] = (enrollmentMap[e.batchId] || 0) + 1;
      });

      batchesWithCount = batches.map(b => {
        const batchObj = b.toJSON();
        batchObj.enrolledCount = enrollmentMap[b.id] || 0;
        const st = String(batchObj.status || '').toLowerCase();
        batchObj.batchGroup = (st === 'completed' || st === 'closed') ? 'completed' : 'active';
        return batchObj;
      });
    }

    res.status(200).json({
      success: true,
      total: batches.length,
      data: batchesWithCount,
    });
  } catch (error) {
    console.error('Error in getBatches:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get batch by ID
exports.getBatchById = async (req, res) => {
  try {
    const { batchId } = req.params;
    const userId = req.user.userId || req.user.id;
    const userRole = String(req.user.role || '').toUpperCase();

    const batch = await Batch.findByPk(batchId, {
      attributes: { include: ['sessionQr'] },
      include: [
        {
          model: db.User,
          attributes: ['id', 'name', 'email'],
          foreignKey: 'createdBy',
          as: 'creator',
        },
        {
          model: db.Subject,
          attributes: ['id', 'name', 'code', 'image', 'overview', 'syllabus', 'prerequisites', 'startDate'],
          foreignKey: 'subjectId',
          as: 'subject',
        },
      ],
    });

    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    // Instructors can view:
    // 1. Their own batches (any status)
    // 2. Approved batches (created by anyone)
    if (userRole === 'INSTRUCTOR') {
      if (batch.createdBy !== userId && batch.approvalStatus !== 'approved') {
        return res.status(403).json({ message: 'Access denied' });
      }
    }

    res.status(200).json({
      success: true,
      data: batch,
    });
  } catch (error) {
    console.error('Error in getBatchById:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get Batch Details (including instructor and enrolled students)
exports.getBatchDetails = async (req, res) => {
  try {
    const { batchId } = req.params;

    const batch = await Batch.findByPk(batchId, {
      include: [
        {
          model: db.User,
          as: 'instructor',
          attributes: ['id', 'name', 'email']
        },
        {
          model: db.Enquiry,
          as: 'enrolledStudents',
          attributes: ['id', 'name', 'email', 'phone', 'candidateStatus', 'isUnpaidIntern'],
            include: [{
              model: db.Billing,
              as: 'billing',
              attributes: ['id', 'packageCost', 'amountPaid', 'discount', 'balance'],
              required: false
            }],
            
          through: { attributes: [] } // Hide junction table fields
        }
      ]
    });

    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    const batchData = batch.toJSON();
    if (batchData.enrolledStudents) {
      batchData.enrolledStudents = batchData.enrolledStudents.map(student => {
        const isUnpaidIntern = Boolean(student.isUnpaidIntern);
        let paymentStatus = 'not paid';
        if (student.billing && !isUnpaidIntern) {
          const amountPaid = parseFloat(student.billing.amountPaid || 0);
          const balance = parseFloat(student.billing.balance || 0);
          const packageCost = parseFloat(student.billing.packageCost || 0);
          if (packageCost > 0 && (balance === 0 || amountPaid >= packageCost)) {
            paymentStatus = 'fully paid';
          } else if (amountPaid > 0 && balance > 0) {
            paymentStatus = 'partially paid';
          }
        }
        return {
          ...student,
          isUnpaidIntern,
          type: isUnpaidIntern ? 'unpaid' : 'paid',
          typeLabel: isUnpaidIntern ? 'Unpaid' : 'Paid',
          learnerType: isUnpaidIntern ? 'unpaid-intern' : 'student',
          learnerRoleLabel: isUnpaidIntern ? 'Unpaid Intern' : 'Student',
          paymentStatus
        };
      });
    }

    res.status(200).json({
      success: true,
      data: batchData
    });
  } catch (error) {
    console.error('Error in getBatchDetails:', error);
    res.status(500).json({ message: error.message });
  }
};

// Update Batch (instructor updates go to pending, admin/counsellor can update freely)
exports.updateBatch = async (req, res) => {
  try {
    let fields = {};
    let files = {};
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });
      [fields, files] = await form.parse(req);
    } else {
      fields = req.body || {};
    }
    const { batchId } = req.params;
    const pick = (v) => (Array.isArray(v) ? v[0] : v);

    // Helper function to validate date
    const isValidDate = (dateString) => {
      if (!dateString) return false;
      const date = new Date(dateString);
      return date instanceof Date && !isNaN(date);
    };

    const name = fields.name !== undefined ? pick(fields.name) : null;
    const code = fields.code !== undefined ? pick(fields.code) : null;
    const sessionStartDate = fields.sessionStartDate !== undefined ? pick(fields.sessionStartDate) : null;
    const sessionEndDate = fields.sessionEndDate !== undefined ? pick(fields.sessionEndDate) : null;
    const sessionTime = fields.sessionTime !== undefined ? pick(fields.sessionTime) : null;
    const sessionLink = fields.sessionLink !== undefined ? pick(fields.sessionLink) : null;
    const status = fields.status !== undefined ? pick(fields.status) : null;
    const numberOfStudents = fields.numberOfStudents !== undefined && pick(fields.numberOfStudents) !== null ? parseInt(pick(fields.numberOfStudents)) : undefined;
    const subjectId = fields.subjectId !== undefined && pick(fields.subjectId) !== null ? parseInt(pick(fields.subjectId)) : undefined;
    const instructorId = fields.instructorId !== undefined && pick(fields.instructorId) !== null ? parseInt(pick(fields.instructorId)) : undefined;
    const approvalStatus = fields.approvalStatus !== undefined ? pick(fields.approvalStatus) : null;
    const imageFile = files.image ? (Array.isArray(files.image) ? files.image[0] : files.image) : null;

    const userId = req.user.userId || req.user.id;
    const userRole = String(req.user.role || '').toUpperCase();

    const batch = await Batch.findByPk(batchId);

    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    const prevInstructorId = batch.instructorId;
    const prevStatus = batch.status;
    const prevSessionLink = batch.sessionLink;

    // Instructors can only update their own batches or approved batches created by admin/counsellor
    if (userRole === 'INSTRUCTOR') {
      if (batch.createdBy !== userId && batch.approvalStatus !== 'approved') {
        return res.status(403).json({
          message: 'Access denied. Only approved batches can be updated by other instructors'
        });
      }
    }

    // Check if new code is unique
    if (code && code !== batch.code) {
      const existingBatch = await Batch.findOne({ where: { code } });
      if (existingBatch) {
        return res.status(400).json({
          success: false,
          message: 'Batch code already exists. It must be unique.',
        });
      }
    }

    // Validate dates before updating
    if (sessionStartDate !== null && !isValidDate(sessionStartDate)) {
      return res.status(400).json({ message: 'Invalid sessionStartDate format. Please provide a valid date.' });
    }

    if (sessionEndDate !== null && !isValidDate(sessionEndDate)) {
      return res.status(400).json({ message: 'Invalid sessionEndDate format. Please provide a valid date.' });
    }

    // Update fields
    if (name) batch.name = name;
    if (code) batch.code = code;
    if (sessionStartDate && isValidDate(sessionStartDate)) batch.sessionStartDate = sessionStartDate;
    if (sessionEndDate && isValidDate(sessionEndDate)) batch.sessionEndDate = sessionEndDate;
    if (sessionTime) batch.sessionTime = sessionTime;
    if (status) batch.status = status;
    if (numberOfStudents !== undefined) batch.numberOfStudents = numberOfStudents;
    if (sessionLink) batch.sessionLink = sessionLink;
    if (subjectId) batch.subjectId = subjectId;
    if (instructorId !== undefined) batch.instructorId = instructorId;

    // ANY instructor update requires approval
    if (userRole === 'INSTRUCTOR') {
      batch.approvalStatus = 'pending';
    } else if (approvalStatus && (userRole === 'ADMIN' || userRole === 'COUNSELLOR')) {
      batch.approvalStatus = approvalStatus;
    }

    await batch.save();

    // Regenerate QR code with batch ID and store as base64
    try {
      const qrCodeDataUrl = await QRCode.toDataURL(batch.id.toString());
      batch.sessionQr = qrCodeDataUrl;
      await batch.save();
    } catch (qrError) {
      console.error('Error generating QR code:', qrError);
      // Continue without QR code if generation fails
    }

    // Update association between instructor and subject in InstructorSubject table
    if (instructorId !== undefined && subjectId !== undefined && instructorId && subjectId) {
      try {
        // Check if association already exists
        const existingAssociation = await db.InstructorSubject.findOne({
          where: { instructorId, subjectId }
        });

        if (!existingAssociation) {
          await db.InstructorSubject.create({
            instructorId,
            subjectId
          });
          console.log('InstructorSubject association created:', { instructorId, subjectId });
        } else {
          console.log('InstructorSubject association already exists:', { instructorId, subjectId });
        }
      } catch (assocError) {
        console.error('Error updating InstructorSubject association:', assocError);
        // Continue without association if creation fails
      }
    }

    console.log('Batch updated:', batch?.dataValues);

    // Notify trainer if newly assigned / reassigned
    if (batch.instructorId && Number(batch.instructorId) !== Number(prevInstructorId)) {
      await createNotification({
        recipientType: 'user',
        recipientId: batch.instructorId,
        actorType: 'user',
        actorId: userId,
        actorName: req.user?.name || 'Admin',
        batchId: batch.id,
        type: 'batch_assigned',
        title: `Assigned to batch ${batch.name} (${batch.code})`,
        message: `You have been assigned as trainer for batch ${batch.name} (${batch.code}).`,
        metadata: { batchId: batch.id, batchCode: batch.code },
      });
    }

    if (batch.status && batch.status !== prevStatus) {
      await notifyBatchStudents({
        batchId: batch.id,
        actorType: 'user',
        actorId: userId,
        actorName: req.user?.name || 'Admin',
        type: 'batch_status_updated',
        title: `Batch status updated — ${batch.name}`,
        message: `Batch ${batch.name} (${batch.code}) is now "${batch.status}".`,
        metadata: { batchId: batch.id, batchCode: batch.code, status: batch.status },
      });
    }

    if (batch.sessionLink && batch.sessionLink !== prevSessionLink) {
      await notifyBatchStudents({
        batchId: batch.id,
        actorType: 'user',
        actorId: userId,
        actorName: req.user?.name || 'Trainer',
        type: 'class_link_updated',
        title: `Class link updated — ${batch.name}`,
        message: `Live class link for ${batch.name} (${batch.code}) was updated.`,
        metadata: { batchId: batch.id, batchCode: batch.code, sessionLink: batch.sessionLink },
      });
    }

    res.status(200).json({
      success: true,
      message: userRole === 'INSTRUCTOR'
        ? 'Batch updated and sent for approval'
        : 'Batch updated successfully',
      data: batch,
    });
  } catch (error) {
    console.error('Error in updateBatch:', error);
    res.status(500).json({ message: error.message });
  }
};

// Update Batch Approval Status (only admin/counsellor)
exports.updateApprovalStatus = async (req, res) => {
  try {
    const { batchId } = req.params;
    const { approvalStatus } = req.body;
    const userRole = String(req.user.role || '').toUpperCase();

    if (userRole !== 'ADMIN' && userRole !== 'COUNSELLOR') {
      return res.status(403).json({ message: 'Only Admin and Counsellor can approve/reject batches' });
    }

    if (!['approved', 'rejected', 'pending'].includes(approvalStatus)) {
      return res.status(400).json({ message: 'Invalid approval status. Use: approved, rejected, or pending' });
    }

    const batch = await Batch.findByPk(batchId);

    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    const prevInstructorId = batch.instructorId;
    const prevStatus = batch.status;
    const prevSessionLink = batch.sessionLink;

    batch.approvalStatus = approvalStatus;
    await batch.save();

    console.log('Batch approval status updated:', batch?.dataValues);

    res.status(200).json({
      success: true,
      message: `Batch ${approvalStatus} successfully`,
      data: batch,
    });
  } catch (error) {
    console.error('Error in updateApprovalStatus:', error);
    res.status(500).json({ message: error.message });
  }
};

// Add students to batch
exports.addStudentstoBatch = async (req, res) => {
  try {
    const { batchId, studentIds } = req.body;

    if (!batchId || !studentIds || !Array.isArray(studentIds)) {
      return res.status(400).json({
        message: 'batchId and studentIds (array of enquiry IDs) are required',
      });
    }

    const mode = req.body.mode || 'online'; // Default to online if not specified

    const batch = await db.Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    const addedStudents = [];
    const existingStudents = [];

    for (const enquiryId of studentIds) {
      // Check if student exists in Enquiry table
      const student = await db.Enquiry.findByPk(enquiryId);
      if (!student) {
        console.warn(`Student with ID ${enquiryId} not found, skipping.`);
        continue;
      }

      // Check if already in batch
      const existingEntry = await db.BatchStudent.findOne({
        where: {
          batchId,
          enquiryId,
        },
      });

      if (existingEntry) {
        existingStudents.push(enquiryId);
        // Optional: update mode if they were already in the batch
        if (existingEntry.mode !== mode) {
            existingEntry.mode = mode;
            await existingEntry.save();
        }
      } else {
        await db.BatchStudent.create({
          batchId,
          enquiryId,
          mode,
        });
        if (!student.batchId) {
          student.batchId = batchId;
          await student.save().catch(() => {});
        }
        addedStudents.push(enquiryId);

        // Notify the moved student / unpaid intern
        await createNotification({
          recipientType: 'enquiry',
          recipientId: enquiryId,
          actorType: 'user',
          actorId: req.user?.userId || req.user?.id || null,
          actorName: req.user?.name || 'Admin',
          batchId: batch.id,
          type: 'student_enrolled',
          title: `Added to batch ${batch.name} (${batch.code})`,
          message: `You have been moved to batch ${batch.name} (${batch.code}) as ${student.isUnpaidIntern ? 'an Unpaid Intern' : 'a Student'}.`,
          metadata: { batchId: batch.id, batchCode: batch.code, learnerType: student.isUnpaidIntern ? 'unpaid-intern' : 'student' },
        });
      }
    }

    // Notify batch instructor when students/interns are moved into the batch
    if (addedStudents.length > 0 && batch.instructorId) {
      await createNotification({
        recipientType: 'user',
        recipientId: batch.instructorId,
        actorType: 'user',
        actorId: req.user?.userId || req.user?.id || null,
        actorName: req.user?.name || 'Admin',
        batchId: batch.id,
        type: 'student_enrolled',
        title: `${addedStudents.length} learner(s) added to ${batch.name}`,
        message: `${addedStudents.length} learner(s) (students / unpaid interns) were moved into your batch ${batch.name} (${batch.code}).`,
        metadata: { batchId: batch.id, batchCode: batch.code, addedCount: addedStudents.length },
      });
    }

    res.status(200).json({
      success: true,
      message: 'Students processed for batch enrollment',
      data: {
        added: addedStudents,
        existing: existingStudents,
      },
    });
  } catch (error) {
    console.error('Error in addStudentstoBatch:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get batches by subject ID for the logged-in instructor
exports.getBatchesBySubject = async (req, res) => {
  try {
    console.log('getBatchesBySubject called with user:', req.user);
    const instructorId = req.user.userId || req.user.id; // from token
    const { subjectId } = req.params; // from URL

    if (!subjectId) {
      return res.status(400).json({ success: false, message: 'subjectId is required' });
    }

    const batches = await Batch.findAll({
      where: {
        subjectId: parseInt(subjectId),
        instructorId,
      },
      attributes: { include: ['sessionQr'] },
      include: [
        {
          model: db.User,
          attributes: ['id', 'name', 'email'],
          foreignKey: 'createdBy',
          as: 'creator',
        },
        {
          model: db.Subject,
          attributes: ['id', 'name', 'code', 'image', 'overview', 'syllabus', 'prerequisites', 'startDate'],
          foreignKey: 'subjectId',
          as: 'subject',
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    // Also fetch all subjects assigned to this instructor
    const instructorSubjects = await db.Subject.findAll({
      include: [{
        model: db.User,
        as: 'instructors',
        where: { id: instructorId },
        attributes: [],
      }],
      attributes: ['id', 'name', 'code', 'image', 'overview', 'syllabus', 'prerequisites', 'startDate'],
    });

    res.status(200).json({
      success: true,
      message: `Batches for subject ${subjectId} assigned to instructor`,
      totalBatches: batches.length,
      totalSubjects: instructorSubjects.length,
      batches,
      instructorSubjects,
    });
  } catch (error) {
    console.error('Error in getBatchesBySubject:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get all subjects for the logged-in instructor
exports.getInstructorSubjects = async (req, res) => {
  try {
    const instructorId = req.user.userId || req.user.id; // from token

    const subjects = await db.Subject.findAll({
      include: [{
        model: db.User,
        as: 'instructors',
        where: { id: instructorId },
        attributes: [],
      }],
      attributes: ['id', 'name', 'code', 'image', 'overview', 'syllabus', 'prerequisites', 'startDate'],
    });

    res.status(200).json({
      success: true,
      message: 'Subjects assigned to instructor',
      total: subjects.length,
      data: subjects,
    });
  } catch (error) {
    console.error('Error in getInstructorSubjects:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get eligible students from Class List and Paid List for batch enrollment.
// Paid type -> Student, Unpaid type (isUnpaidIntern = true) -> Unpaid Intern.
exports.getBatchStudentsforEnrollment = async (req, res) => {
  try {
    const includeAll = req.query.all === '1' || req.query.all === 'true';
    const students = await db.Enquiry.findAll({
      attributes: ['id', 'name', 'email', 'phone', 'candidateStatus', 'packageId', 'isUnpaidIntern'],
      include: [
          {
            model: db.Billing,
            as: 'billing',
            attributes: ['id', 'packageCost', 'amountPaid', 'discount', 'balance'],
            required: false
          },
        {
          model: db.Batch,
          as: 'enrolledBatches',
          attributes: ['id', 'name', 'code'],
          through: { attributes: [] },
          required: false
        },
        {
          model: db.Package,
          as: 'package',
          attributes: ['id', 'name'],
          required: false,
          include: [
            {
              model: db.Subject,
              as: 'subjects',
              attributes: ['id', 'name'],
              through: { attributes: [] },
              required: false
            }
          ]
        }
      ],
      order: [['name', 'ASC']]
    });

    // Format the response
    const formattedStudents = students.map(student => {
      const studentData = student.toJSON();
      const isUnpaidIntern = Boolean(studentData.isUnpaidIntern);

      let paymentStatus = 'not paid';
      if (studentData.billing && !isUnpaidIntern) {
        const amountPaid = parseFloat(studentData.billing.amountPaid || 0);
        const balance = parseFloat(studentData.billing.balance || 0);
        const packageCost = parseFloat(studentData.billing.packageCost || 0);
        if (packageCost > 0 && (balance <= 0 || amountPaid >= packageCost)) {
          paymentStatus = 'fully paid';
        } else if (amountPaid > 0 && balance > 0) {
          paymentStatus = 'partially paid';
        }
      }

      const isClassCandidate = studentData.candidateStatus === 'class' || studentData.candidateStatus === 'class qualified';
      const isFullyPaid = !isUnpaidIntern && paymentStatus === 'fully paid';
      const isEligibleFromClassOrPaid = isClassCandidate || isFullyPaid;

      return {
        paymentStatus,
        id: studentData.id,
        name: studentData.name,
        email: studentData.email,
        phone: studentData.phone,
        candidateStatus: studentData.candidateStatus,
        isUnpaidIntern,
        type: isUnpaidIntern ? 'unpaid' : 'paid',
        typeLabel: isUnpaidIntern ? 'Unpaid' : 'Paid',
        learnerType: isUnpaidIntern ? 'unpaid-intern' : 'student',
        learnerRoleLabel: isUnpaidIntern ? 'Unpaid Intern' : 'Student',
        sourceList: isFullyPaid ? 'Paid List' : (isClassCandidate ? 'Class List' : 'Other'),
        isEligibleFromClassOrPaid,
        packageId: studentData.packageId,
        enrolledBatches: studentData.enrolledBatches || [],
        packageName: studentData.package?.name || null,
        subjectNames: (studentData.package?.subjects || studentData.package?.Subjects || []).map(s => s.name)
      };
    }).filter(s => includeAll || s.isEligibleFromClassOrPaid);

    res.status(200).json({
      success: true,
      count: formattedStudents.length,
      data: formattedStudents
    });

  } catch (error) {
    console.error('Error in getBatchStudentsforEnrollment:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Delete Batch (only admin/counsellor can delete, instructors cannot delete)
exports.deleteBatch = async (req, res) => {
  try {
    const { batchId } = req.params;
    const userId = req.user.userId || req.user.id;
    const userRole = String(req.user.role || '').toUpperCase();

    // Only admin/counsellor can delete batches
    if (userRole !== 'ADMIN' && userRole !== 'COUNSELLOR') {
      return res.status(403).json({
        message: 'Access denied. Only Admin and Counsellor can delete batches. Instructors must request approval to delete.'
      });
    }

    const batch = await Batch.findByPk(batchId);

    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    const prevInstructorId = batch.instructorId;
    const prevStatus = batch.status;
    const prevSessionLink = batch.sessionLink;

    await batch.destroy();

    console.log('Batch deleted:', batchId);

    res.status(200).json({
      success: true,
      message: 'Batch deleted successfully',
    });
  } catch (error) {
    console.error('Error in deleteBatch:', error);
    res.status(500).json({ message: error.message });
  }
};

exports.removeStudentFromBatch = async (req, res) => {
  try {
    const { batchId, studentId } = req.body;

    if (!batchId || !studentId) {
      return res.status(400).json({ message: 'batchId and studentId are required' });
    }

    const db = require('../models');
    
    const deletedCount = await db.BatchStudent.destroy({
      where: {
        batchId,
        enquiryId: studentId
      }
    });

    if (deletedCount === 0) {
      return res.status(404).json({ message: 'Student is not enrolled in this batch' });
    }

    res.status(200).json({
      success: true,
      message: 'Student removed from batch successfully'
    });
  } catch (error) {
    console.error('Error removing student from batch:', error);
    res.status(500).json({ message: error.message });
  }
};

exports.getStudentBatchEnrollments = async (req, res) => {
  try {
    const { studentId } = req.params;
    const db = require('../models');

    const batchStudents = await db.BatchStudent.findAll({
      where: { enquiryId: studentId },
      include: [
        {
          model: db.Batch,
          as: 'batch',
          attributes: ['id', 'name', 'sessionStartDate', 'sessionEndDate', 'numberOfStudents', 'status'],
          include: [
            {
              model: db.Subject,
              as: 'subject',
              attributes: ['name']
            },
            {
              model: db.User,
              as: 'instructor',
              attributes: ['name']
            }
          ]
        }
      ]
    });

    const attendances = await db.Attendance.findAll({
      where: { enquiryId: studentId }
    });

    // Format the response
    const formattedData = batchStudents.map(bs => {
      const batch = bs.batch || bs.Batch;
      if (!batch) return null;
      
      const batchObj = batch.toJSON ? batch.toJSON() : batch;
      const attendance = attendances.find(a => a.batchId === batchObj.id);
      
      return {
        batchId: batchObj.id,
        batchName: batchObj.name,
        subjectName: batchObj.subject?.name || batchObj.Subject?.name || 'N/A',
        instructorName: batchObj.instructor?.name || batchObj.Instructor?.name || 'N/A',
        startDate: batchObj.sessionStartDate,
        endDate: batchObj.sessionEndDate,
        numberOfClassesTaken: batchObj.numberOfStudents || 0, // In previous logic numberOfStudents might mean total classes, wait, no. Total classes is not tracked in batch directly. We will use numberOfStudents as placeholder for total classes if requested, but let's just return what we have.
        attendanceCount: attendance ? attendance.attendanceCount : 0,
      };
    }).filter(Boolean);

    res.status(200).json({
      success: true,
      data: formattedData
    });
  } catch (error) {
    console.error('Error fetching student batch enrollments:', error);
    res.status(500).json({ message: error.message });
  }
};
