const db = require('../models');
const MockInterview = db.MockInterview;
const Enquiry = db.Enquiry;
const Batch = db.Batch;
const BatchStudent = db.BatchStudent;
const User = db.User;
const { Formidable } = require('formidable');
const fs = require('fs').promises;
const path = require('path');
const { uploadDocument, deleteDocument } = require('../utils/cloudinary');
const { createNotification } = require('../utils/notify');

async function parseBodyOrForm(req) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });
    return await form.parse(req);
  }
  return [req.body || {}, {}];
}

function pickField(val) {
  return Array.isArray(val) ? val[0] : val;
}

function addMinutesToHHMM(hhmm, mins) {
  const [h, m] = String(hhmm || '10:00').split(':').map(Number);
  const total = (Number.isFinite(h) ? h : 10) * 60 + (Number.isFinite(m) ? m : 0) + mins;
  const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

async function isEnquiryInBatch(batchId, enquiryId) {
  const [bs, enq] = await Promise.all([
    BatchStudent.findOne({ where: { batchId, enquiryId } }),
    Enquiry.findByPk(enquiryId, { attributes: ['id', 'batchId'] }),
  ]);
  return Boolean(bs) || (enq && Number(enq.batchId) === Number(batchId));
}

// POST API: Schedule Mock Interview for Batch Students (supports JSON and FormData)
exports.scheduleMockInterview = async (req, res) => {
  try {
    const [fields, files] = await parseBodyOrForm(req);

    const batchId = pickField(fields.batchId);
    const enquiryIdParam = pickField(fields.enquiryId);
    const studentName = pickField(fields.studentName);
    const studentEmail = pickField(fields.studentEmail);
    const interviewDate = pickField(fields.interviewDate);
    const interviewTime = pickField(fields.interviewTime);
    const mode = pickField(fields.mode) || 'online';
    const interviewLink = pickField(fields.interviewLink);
    const topic = pickField(fields.topic) || null;
    const description = pickField(fields.description) || null;

    const instructorId = req.user.userId || req.user.id;

    if (!batchId || (!studentEmail && !enquiryIdParam) || !interviewDate || !interviewTime) {
      return res.status(400).json({
        success: false,
        message: 'batchId, student (email or enquiryId), interviewDate, and interviewTime are required',
      });
    }

    if (!['online', 'offline'].includes(String(mode).toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: 'mode must be either "online" or "offline"',
      });
    }

    const normalizedMode = String(mode).toLowerCase();

    const batch = await Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    const enquiry = enquiryIdParam
      ? await Enquiry.findByPk(enquiryIdParam)
      : await Enquiry.findOne({ where: { email: studentEmail } });

    if (!enquiry) {
      return res.status(404).json({ success: false, message: 'Student not found' });
    }

    const enrolled = await isEnquiryInBatch(batch.id, enquiry.id);
    if (!enrolled) {
      return res.status(404).json({ success: false, message: 'Student not enrolled in this batch' });
    }

    const instructor = await User.findByPk(instructorId);
    if (!instructor) {
      return res.status(404).json({ success: false, message: 'Instructor not found' });
    }

    let finalInterviewLink = interviewLink ? String(interviewLink).trim() : null;
    if (normalizedMode === 'online' && !finalInterviewLink) {
      const chars = 'abcdefghijklmnopqrstuvwxyz';
      const randomString = (length) => Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      const sName = encodeURIComponent(studentName || enquiry.name || 'Student');
      const iName = encodeURIComponent(instructor.name || 'Instructor');
      finalInterviewLink = `https://meet.google.com/${randomString(3)}-${randomString(4)}-${randomString(3)}?student=${sName}&instructor=${iName}`;
    }

    let documentUrl = null;
    const uploadedFile = files.document ? (Array.isArray(files.document) ? files.document[0] : files.document) : null;

    if (uploadedFile) {
      const fileBuffer = await fs.readFile(uploadedFile.filepath);
      const ext = path.extname(uploadedFile.originalFilename || uploadedFile.newFilename || '');
      const uniqueName = `mock-interview-${batchId}-${enquiry.id}-${Date.now()}${ext}`;
      try {
        const uploadResult = await uploadDocument(fileBuffer, uniqueName);
        documentUrl = uploadResult.secure_url;
      } catch (uploadError) {
        return res.status(400).json({ success: false, message: 'Failed to upload document', error: uploadError.message });
      } finally {
        await fs.unlink(uploadedFile.filepath).catch(() => {});
      }
    }

    const mockInterview = await MockInterview.create({
      batchId: batch.id,
      enquiryId: enquiry.id,
      instructorId,
      studentName: studentName || enquiry.name,
      studentEmail: enquiry.email,
      topic,
      description,
      interviewDate,
      interviewTime,
      mode: normalizedMode,
      interviewLink: normalizedMode === 'online' ? finalInterviewLink : null,
      documentUpload: documentUrl,
      status: 'scheduled',
    });

    await createNotification({
      recipientType: 'enquiry',
      recipientId: enquiry.id,
      actorType: 'user',
      actorId: instructorId,
      actorName: instructor.name,
      batchId: batch.id,
      type: 'mock_scheduled',
      title: `Mock interview scheduled${topic ? `: ${topic}` : ''}`,
      message: `${instructor.name} scheduled your mock interview on ${interviewDate} at ${interviewTime} (${normalizedMode}).`,
      metadata: { batchId: batch.id, mockId: mockInterview.id, tab: 'mock' },
    });

    res.status(201).json({
      success: true,
      message: 'Mock interview scheduled successfully',
      data: mockInterview,
    });
  } catch (error) {
    console.error('Error in scheduleMockInterview:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST API: Bulk schedule mock interviews for selected students (30 min + 5 min break per student)
exports.scheduleBulkMockInterviews = async (req, res) => {
  try {
    const { batchId, enquiryIds, interviewDate, startTime = '10:00', mode = 'online', interviewLink, topic = 'Mock Interview', description } = req.body || {};
    const instructorId = req.user.userId || req.user.id;

    if (!batchId || !Array.isArray(enquiryIds) || enquiryIds.length === 0 || !interviewDate) {
      return res.status(400).json({ success: false, message: 'batchId, enquiryIds array, and interviewDate are required' });
    }

    const batch = await Batch.findByPk(batchId);
    if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });

    const instructor = await User.findByPk(instructorId);
    const normalizedMode = String(mode).toLowerCase() === 'offline' ? 'offline' : 'online';

    const createdSlots = [];
    let currentSlot = startTime;

    for (const eid of enquiryIds) {
      const student = await Enquiry.findByPk(eid);
      if (!student) continue;

      const slotTime = currentSlot;
      currentSlot = addMinutesToHHMM(currentSlot, 35);

      let link = interviewLink ? String(interviewLink).trim() : null;
      if (normalizedMode === 'online' && !link) {
        const chars = 'abcdefghijklmnopqrstuvwxyz';
        const rand = (len) => Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        link = `https://meet.google.com/${rand(3)}-${rand(4)}-${rand(3)}`;
      }

      const mock = await MockInterview.create({
        batchId: batch.id,
        enquiryId: student.id,
        instructorId,
        studentName: student.name,
        studentEmail: student.email,
        topic,
        description: description || `Trainer-scheduled mock interview (${topic})`,
        interviewDate,
        interviewTime: slotTime,
        mode: normalizedMode,
        interviewLink: normalizedMode === 'online' ? link : null,
        status: 'scheduled',
      });

      await createNotification({
        recipientType: 'enquiry',
        recipientId: student.id,
        actorType: 'user',
        actorId: instructorId,
        actorName: instructor?.name || 'Trainer',
        batchId: batch.id,
        type: 'mock_scheduled',
        title: `Mock interview scheduled: ${topic}`,
        message: `${instructor?.name || 'Your trainer'} scheduled your mock interview for ${interviewDate} at ${slotTime} (${normalizedMode}).`,
        metadata: { batchId: batch.id, mockId: mock.id, tab: 'mock' },
      });

      createdSlots.push(mock);
    }

    return res.status(201).json({
      success: true,
      message: `${createdSlots.length} mock interview(s) scheduled & learners notified`,
      data: createdSlots,
    });
  } catch (error) {
    console.error('Error in scheduleBulkMockInterviews:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET API: Get all mock interviews for a specific batch
exports.getBatchMockInterviews = async (req, res) => {
  try {
    const { batchId } = req.params;

    if (!batchId) {
      return res.status(400).json({
        success: false,
        message: 'batchId is required',
      });
    }

    // Check if batch exists
    const batch = await Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({
        success: false,
        message: 'Batch not found',
      });
    }

    // Get all mock interviews for this batch
    const mockInterviews = await MockInterview.findAll({
      where: { batchId },
      include: [
        {
          model: Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone', 'candidateStatus'],
        },
        {
          model: User,
          as: 'instructor',
          attributes: ['id', 'name', 'email'],
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code'],
        },
      ],
      order: [['interviewDate', 'ASC'], ['interviewTime', 'ASC']],
    });

    res.status(200).json({
      success: true,
      message: 'Mock interviews retrieved successfully',
      total: mockInterviews.length,
      batchName: batch.name,
      batchCode: batch.code,
      data: mockInterviews,
    });
  } catch (error) {
    console.error('Error in getBatchMockInterviews:', error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// GET API: Get all students for a specific batch for mock interview scheduling
exports.getMockInterviewStudents = async (req, res) => {
  try {
    const { batchId } = req.params;

    if (!batchId) {
      return res.status(400).json({
        success: false,
        message: 'batchId is required',
      });
    }

    // Check if batch exists
    const batch = await Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({
        success: false,
        message: 'Batch not found',
      });
    }

    // Get all students enrolled in this batch
    const batchStudents = await BatchStudent.findAll({
      where: { batchId },
      include: [
        {
          model: Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone', 'candidateStatus'],
        },
      ],
      order: [[{ model: Enquiry, as: 'enquiry' }, 'name', 'ASC']],
    });

    const students = batchStudents
      .filter(bs => bs.enquiry) // Filter out any null enquiries just in case
      .map(bs => ({
        id: bs.enquiry.id,
        name: bs.enquiry.name,
        email: bs.enquiry.email,
        phone: bs.enquiry.phone,
        status: bs.enquiry.candidateStatus,
        enrolledAt: bs.createdAt
      }));

    res.status(200).json({
      success: true,
      message: 'Batch students retrieved successfully',
      total: students.length,
      batchName: batch.name,
      batchCode: batch.code,
      data: students,
    });
  } catch (error) {
    console.error('Error in getMockInterviewStudents:', error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// PUT API: Update interview status (attended/not-attended)
exports.updateInterviewStatus = async (req, res) => {
  try {
    const { interviewId } = req.params;
    const { status } = req.body;

    // Validate interviewId
    if (!interviewId) {
      return res.status(400).json({
        success: false,
        message: 'interviewId is required',
      });
    }

    // Validate status
    if (!status) {
      return res.status(400).json({
        success: false,
        message: 'status is required',
      });
    }

    const validStatuses = ['scheduled', 'attended', 'not-attended', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `status must be one of: ${validStatuses.join(', ')}`,
      });
    }

    // Find the interview
    const interview = await MockInterview.findByPk(interviewId);
    if (!interview) {
      return res.status(404).json({
        success: false,
        message: 'Interview not found',
      });
    }

    // Update the status
    interview.status = status;
    await interview.save();

    // Fetch the updated interview with associations
    const updatedInterview = await MockInterview.findByPk(interviewId, {
      include: [
        {
          model: Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone', 'candidateStatus'],
        },
        {
          model: User,
          as: 'instructor',
          attributes: ['id', 'name', 'email'],
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code'],
        },
      ],
    });

    res.status(200).json({
      success: true,
      message: 'Interview status updated successfully',
      data: updatedInterview,
    });
  } catch (error) {
    console.error('Error in updateInterviewStatus:', error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// PUT API: Add feedback and score to mock interview
exports.addInterviewFeedback = async (req, res) => {
  try {
    const { interviewId } = req.params;
    const { feedbackText, feedback, score, techScore, commScore, probScore } = req.body || {};
    const finalFeedback = feedbackText !== undefined ? feedbackText : feedback;

    if (!interviewId) {
      return res.status(400).json({ success: false, message: 'interviewId is required' });
    }

    const interview = await MockInterview.findByPk(interviewId);
    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found' });
    }

    let scoreNum = score !== undefined && score !== null && score !== '' ? Number(score) : null;
    if (scoreNum === null && (techScore || commScore || probScore)) {
      const vals = [techScore, commScore, probScore].map(Number).filter((n) => !Number.isNaN(n));
      if (vals.length) {
        scoreNum = Number(((vals.reduce((a, b) => a + b, 0) / vals.length) * 2).toFixed(1));
      }
    }

    if (scoreNum !== null && (Number.isNaN(scoreNum) || scoreNum < 0 || scoreNum > 10)) {
      return res.status(400).json({ success: false, message: 'score must be between 0 and 10' });
    }

    if (finalFeedback && String(finalFeedback).trim()) {
      interview.feedback = String(finalFeedback).trim();
    }
    if (scoreNum !== null) interview.score = scoreNum;
    if (techScore !== undefined) interview.techScore = Number(techScore);
    if (commScore !== undefined) interview.commScore = Number(commScore);
    if (probScore !== undefined) interview.probScore = Number(probScore);
    if (interview.status === 'scheduled' || interview.status === 'requested') {
      interview.status = 'attended';
    }
    await interview.save();

    await createNotification({
      recipientType: 'enquiry',
      recipientId: interview.enquiryId,
      actorType: 'user',
      actorId: req.user?.userId || req.user?.id || interview.instructorId,
      actorName: req.user?.name || 'Trainer',
      batchId: interview.batchId,
      type: 'mock_rated',
      title: `Mock interview feedback posted${interview.score !== null ? ` (${interview.score}/10)` : ''}`,
      message: `${req.user?.name || 'Your trainer'} recorded feedback for your mock interview${interview.topic ? ` on "${interview.topic}"` : ''}.`,
      metadata: { batchId: interview.batchId, mockId: interview.id, tab: 'mock' },
    });

    const updatedInterview = await MockInterview.findByPk(interviewId, {
      include: [
        { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'phone', 'candidateStatus'] },
        { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
      ],
    });

    res.status(200).json({
      success: true,
      message: 'Interview feedback and score added successfully',
      data: updatedInterview,
    });
  } catch (error) {
    console.error('Error in addInterviewFeedback:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST API: Record standalone Mock Rating + Feedback for a student in a batch
exports.createMockRating = async (req, res) => {
  try {
    const { batchId, enquiryId, topic = 'Mock Interview', feedback, techScore, commScore, probScore, score } = req.body || {};
    const instructorId = req.user?.userId || req.user?.id;

    if (!batchId || !enquiryId) {
      return res.status(400).json({ success: false, message: 'batchId and enquiryId are required' });
    }

    const [batch, student] = await Promise.all([Batch.findByPk(batchId), Enquiry.findByPk(enquiryId)]);
    if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });
    if (!student) return res.status(404).json({ success: false, message: 'Student not found' });

    const vals = [techScore, commScore, probScore].map(Number).filter((n) => !Number.isNaN(n) && n > 0);
    const computedScore = score !== undefined && score !== null
      ? Number(score)
      : vals.length
      ? Number(((vals.reduce((a, b) => a + b, 0) / vals.length) * 2).toFixed(1))
      : 8;

    const created = await MockInterview.create({
      batchId: batch.id,
      enquiryId: student.id,
      instructorId,
      studentName: student.name,
      studentEmail: student.email,
      topic,
      interviewDate: new Date().toISOString().slice(0, 10),
      interviewTime: new Date().toTimeString().slice(0, 5),
      mode: 'online',
      status: 'attended',
      feedback: feedback ? String(feedback).trim() : null,
      score: computedScore,
      techScore: techScore ? Number(techScore) : null,
      commScore: commScore ? Number(commScore) : null,
      probScore: probScore ? Number(probScore) : null,
      outOf: 10,
    });

    await createNotification({
      recipientType: 'enquiry',
      recipientId: student.id,
      actorType: 'user',
      actorId: instructorId,
      actorName: req.user?.name || 'Trainer',
      batchId: batch.id,
      type: 'mock_rated',
      title: `Mock rating recorded — ${computedScore}/10`,
      message: `${req.user?.name || 'Your trainer'} rated your ${topic} mock interview (${computedScore}/10)${feedback ? `: "${feedback}"` : '.'}`,
      metadata: { batchId: batch.id, mockId: created.id, tab: 'mock' },
    });

    return res.status(201).json({
      success: true,
      message: 'Mock rating saved and learner notified',
      data: created,
    });
  } catch (error) {
    console.error('Error in createMockRating:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PUT API: Update mock interview details (supports JSON and FormData; promotes requested -> scheduled)
exports.updateMockInterview = async (req, res) => {
  try {
    const { interviewId } = req.params;
    const [fields, files] = await parseBodyOrForm(req);

    const interviewDate = pickField(fields.interviewDate);
    const interviewTime = pickField(fields.interviewTime);
    const mode = pickField(fields.mode);
    const interviewLink = pickField(fields.interviewLink);
    const studentName = pickField(fields.studentName);
    const topic = pickField(fields.topic);
    const description = pickField(fields.description);
    const status = pickField(fields.status);
    const removeDocument = pickField(fields.removeDocument) || 'false';

    if (!interviewId) {
      return res.status(400).json({ success: false, message: 'interviewId is required' });
    }

    const interview = await MockInterview.findByPk(interviewId);
    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found' });
    }

    if (mode && !['online', 'offline'].includes(String(mode).toLowerCase())) {
      return res.status(400).json({ success: false, message: 'mode must be either "online" or "offline"' });
    }

    const normalizedMode = mode ? String(mode).toLowerCase() : interview.mode;

    let finalInterviewLink = interviewLink !== undefined ? interviewLink : interview.interviewLink;
    if (normalizedMode === 'online' && !finalInterviewLink) {
      const chars = 'abcdefghijklmnopqrstuvwxyz';
      const randomString = (length) => Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      const instructor = await User.findByPk(interview.instructorId);
      const sName = encodeURIComponent(studentName || interview.studentName || 'Student');
      const iName = encodeURIComponent((instructor && instructor.name) || 'Instructor');
      finalInterviewLink = `https://meet.google.com/${randomString(3)}-${randomString(4)}-${randomString(3)}?student=${sName}&instructor=${iName}`;
    }

    if (interviewDate) interview.interviewDate = interviewDate;
    if (interviewTime) interview.interviewTime = interviewTime;
    if (mode) interview.mode = normalizedMode;
    if (finalInterviewLink !== undefined) interview.interviewLink = normalizedMode === 'offline' ? null : finalInterviewLink;
    if (studentName) interview.studentName = studentName;
    if (topic !== undefined) interview.topic = topic;
    if (description !== undefined) interview.description = description;
    if (status && ['requested', 'scheduled', 'attended', 'not-attended', 'cancelled'].includes(status)) {
      interview.status = status;
    } else if (interview.status === 'requested' && interviewDate && interviewTime) {
      interview.status = 'scheduled';
    }

    const uploadedFile = files.document ? (Array.isArray(files.document) ? files.document[0] : files.document) : null;
    if (uploadedFile) {
      const fileBuffer = await fs.readFile(uploadedFile.filepath);
      const ext = path.extname(uploadedFile.originalFilename || uploadedFile.newFilename || '');
      const uniqueName = `mock-interview-${interviewId}-${Date.now()}${ext}`;
      try {
        const uploadResult = await uploadDocument(fileBuffer, uniqueName);
        interview.documentUpload = uploadResult.secure_url;
      } finally {
        await fs.unlink(uploadedFile.filepath).catch(() => {});
      }
    }

    if (removeDocument === 'true' && interview.documentUpload) {
      interview.documentUpload = null;
    }

    await interview.save();

    await createNotification({
      recipientType: 'enquiry',
      recipientId: interview.enquiryId,
      actorType: 'user',
      actorId: req.user?.userId || req.user?.id || interview.instructorId,
      actorName: req.user?.name || 'Trainer',
      batchId: interview.batchId,
      type: 'mock_scheduled',
      title: `Mock interview ${interview.status === 'scheduled' ? 'scheduled' : 'updated'}`,
      message: `Your mock interview${interview.topic ? ` (${interview.topic})` : ''} is ${interview.status} for ${interview.interviewDate || 'TBA'} at ${interview.interviewTime || 'TBA'}.`,
      metadata: { batchId: interview.batchId, mockId: interview.id, tab: 'mock' },
    });

    const updatedInterview = await MockInterview.findByPk(interviewId, {
      include: [
        { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'phone', 'candidateStatus'] },
        { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
      ],
    });

    res.status(200).json({
      success: true,
      message: 'Mock interview updated successfully',
      data: updatedInterview,
    });
  } catch (error) {
    console.error('Error in updateMockInterview:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE API: Delete mock interview with form data and document cleanup
exports.deleteMockInterview = async (req, res) => {
  const form = new Formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024, keepExtensions: true });

  try {
    const { interviewId } = req.params;
    const [fields] = await form.parse(req);

    // Validate interviewId
    if (!interviewId) {
      return res.status(400).json({
        success: false,
        message: 'interviewId is required',
      });
    }

    // Find the interview
    const interview = await MockInterview.findByPk(interviewId);
    if (!interview) {
      return res.status(404).json({
        success: false,
        message: 'Interview not found',
      });
    }

    // Store interview details for response before deleting
    const deletedInterviewData = {
      id: interview.id,
      studentName: interview.studentName,
      studentEmail: interview.studentEmail,
      interviewDate: interview.interviewDate,
      interviewTime: interview.interviewTime,
      documentUrl: interview.documentUpload,
    };

    // Delete associated document from Cloudinary if it exists
    if (interview.documentUpload) {
      try {
        const publicId = interview.documentUpload.split('/').pop().split('.')[0];
        await deleteDocument(`enquiry_system/${publicId}`);
        console.log('Document deleted successfully from Cloudinary');
      } catch (deleteError) {
        console.warn('Failed to delete document from Cloudinary:', deleteError);
      }
    }

    // Delete the interview record
    await interview.destroy();

    res.status(200).json({
      success: true,
      message: 'Mock interview and associated documents deleted successfully',
      data: deletedInterviewData,
    });
  } catch (error) {
    console.error('Error in deleteMockInterview:', error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// POST API: Student requests or books a mock interview slot for their batch
exports.studentBookMockInterview = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;
    if (!enquiryId) {
      return res.status(401).json({ success: false, message: 'Student authentication required' });
    }

    const { batchId, interviewDate, interviewTime, mode, topic, trainerName, description, status } = req.body || {};
    const parsedBatchId = parseInt(batchId, 10);

    if (!parsedBatchId || Number.isNaN(parsedBatchId)) {
      return res.status(400).json({
        success: false,
        message: 'batchId is required',
      });
    }

    const normalizedMode = String(mode || 'online').toLowerCase();
    if (!['online', 'offline'].includes(normalizedMode)) {
      return res.status(400).json({
        success: false,
        message: 'mode must be either "online" or "offline"',
      });
    }

    const batch = await Batch.findByPk(parsedBatchId);
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Batch not found' });
    }

    const student = await Enquiry.findByPk(enquiryId, {
      include: [
        {
          model: Batch,
          as: 'enrolledBatches',
          where: { id: parsedBatchId },
          required: false,
          through: { attributes: [] },
          attributes: ['id'],
        },
      ],
    });

    if (!student) {
      return res.status(404).json({ success: false, message: 'Student not found' });
    }

    const isEnrolled =
      Number(student.batchId) === parsedBatchId ||
      (Array.isArray(student.enrolledBatches) && student.enrolledBatches.length > 0);

    if (!isEnrolled) {
      return res.status(403).json({ success: false, message: 'You are not enrolled in this batch' });
    }

    let instructorId = batch.instructorId || batch.createdBy;
    if (trainerName) {
      const matchedTrainer = await User.findOne({
        where: { name: String(trainerName).trim(), role: 'INSTRUCTOR' },
      });
      if (matchedTrainer) instructorId = matchedTrainer.id;
    }

    if (!instructorId) {
      return res.status(400).json({ success: false, message: 'No instructor assigned to this batch yet' });
    }

    const targetStatus = status === 'scheduled' ? 'scheduled' : 'requested';
    let interviewLink = null;
    if (targetStatus === 'scheduled' && normalizedMode === 'online') {
      const chars = 'abcdefghijklmnopqrstuvwxyz';
      const rand = (len) => Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      interviewLink = `https://meet.google.com/${rand(3)}-${rand(4)}-${rand(3)}`;
    }

    const created = await MockInterview.create({
      batchId: parsedBatchId,
      enquiryId,
      instructorId,
      studentName: student.name,
      studentEmail: student.email,
      topic: topic ? String(topic).trim() : 'Mock Interview Request',
      description: description ? String(description).trim() : null,
      interviewDate: interviewDate || null,
      interviewTime: interviewTime || null,
      mode: normalizedMode,
      interviewLink,
      status: targetStatus,
    });

    await createNotification({
      recipientType: 'user',
      recipientId: instructorId,
      actorType: 'enquiry',
      actorId: enquiryId,
      actorName: student.name,
      batchId: batch.id,
      type: 'mock_requested',
      title: `Mock interview request — ${student.name}`,
      message: `${student.name} (${student.isUnpaidIntern ? 'Unpaid Intern' : 'Student'}) requested a mock interview${topic ? ` on "${topic}"` : ''} in ${batch.name || batch.code}.`,
      metadata: { batchId: batch.id, mockId: created.id, tab: 'mock' },
    });

    const withIncludes = await MockInterview.findByPk(created.id, {
      include: [
        { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
      ],
    });

    return res.status(201).json({
      success: true,
      message: 'Mock interview request sent to trainer',
      data: withIncludes,
    });
  } catch (error) {
    console.error('Error in studentBookMockInterview:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};
