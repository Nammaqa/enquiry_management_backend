const db = require('../models');
const { uploadImage, uploadDocument } = require('../utils/cloudinary');
const { createNotification } = require('../utils/notify');
const { Formidable } = require('formidable');
const fs = require('fs');
const path = require('path');

const AssignmentResponse = db.AssignmentResponse;
const Assignment = db.Assignment;
const Batch = db.Batch;
const Enquiry = db.Enquiry;
const User = db.User;

/**
 * CREATE Assignment Response (STUDENTS/ENQUIRIES)
 * POST /api/assignment-responses
 * Supports multiple file uploads.
 */
exports.createAssignmentResponse = async (req, res) => {
  try {
    let assignmentId, batchId, submissionNotes;
    let filesArray = [];
    const contentType = req.headers['content-type'] || '';

    if (contentType.includes('multipart/form-data')) {
      try {
        const form = new Formidable({
          maxFileSize: 10 * 1024 * 1024, // 10MB limit
          keepExtensions: true
        });
        const [fields, files] = await form.parse(req);
        
        assignmentId = fields.assignmentId ? fields.assignmentId[0] : null;
        batchId = fields.batchId ? fields.batchId[0] : null;
        submissionNotes = fields.submissionNotes ? fields.submissionNotes[0] : null;

        const uploadedFiles = files.submissionFiles || [];
        filesArray = Array.isArray(uploadedFiles) ? uploadedFiles : [uploadedFiles];
      } catch (parseError) {
        return res.status(400).json({ message: 'Error parsing form data', error: parseError.message });
      }
    } else {
      assignmentId = req.body?.assignmentId;
      batchId = req.body?.batchId;
      submissionNotes = req.body?.submissionNotes;
    }

    const enquiryId = req.enquiry?.enquiryId; // Get from student token middleware

    // Validate required fields
    if (!assignmentId || !batchId) {
      return res.status(400).json({
        message: 'assignmentId and batchId are required',
      });
    }

    assignmentId = parseInt(assignmentId, 10);
    batchId = parseInt(batchId, 10);
    if (isNaN(assignmentId) || isNaN(batchId)) {
      return res.status(400).json({ message: 'assignmentId and batchId must be valid numbers' });
    }

    if (!enquiryId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    // Check if assignment exists
    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    // Check if batch exists
    const batch = await Batch.findByPk(batchId);
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    // Check if enquiry exists
    const enquiry = await Enquiry.findByPk(enquiryId);
    if (!enquiry) {
      return res.status(404).json({ message: 'Enquiry not found or deleted' });
    }

    // Handle multiple file uploads to Cloudinary
    let submissionFileUrls = [];

    if (filesArray.length > 0 && filesArray[0] !== undefined) {
      const uploadPromises = filesArray.map(async (file, index) => {
        try {
          const fileBuffer = await fs.promises.readFile(file.filepath);
          const ext = path.extname(file.originalFilename || file.newFilename || '');
          const fileName = `assignment-response-${assignmentId}-${enquiryId}-${Date.now()}-${index}${ext}`;
          const uploadResult = await uploadDocument(fileBuffer, fileName);

          // Cleanup local temp file
          await fs.promises.unlink(file.filepath).catch(() => { });

          return {
            url: uploadResult.secure_url,
            publicId: uploadResult.public_id // e.g., "enquiry_system/filename"
          };
        } catch (error) {
          console.error(`Error uploading file ${index}:`, error);
          return null;
        }
      });

      const results = await Promise.all(uploadPromises);
      submissionFileUrls = results.filter(item => item !== null);
    }

    // Create assignment response record
    const response = await AssignmentResponse.create({
      assignmentId,
      batchId,
      enquiryId,
      submissionNotes: submissionNotes || null,
      submissionFiles: submissionFileUrls.length > 0 ? submissionFileUrls : null, // Store array of {url, publicId} as JSON or null
      status: 'submitted',
      submittedOn: new Date(),
    });

    if (batch.instructorId) {
      await createNotification({
        recipientType: 'user',
        recipientId: batch.instructorId,
        actorType: 'enquiry',
        actorId: enquiryId,
        actorName: enquiry.name,
        batchId: batch.id,
        type: 'assignment_submitted',
        title: `Assignment submitted — ${assignment.title}`,
        message: `${enquiry.name} (${enquiry.isUnpaidIntern ? 'Unpaid Intern' : 'Student'}) submitted "${assignment.title}" in ${batch.name || batch.code}.`,
        metadata: { batchId: batch.id, assignmentId: assignment.id, responseId: response.id, tab: 'assign' },
      });
    }

    res.status(201).json({
      success: true,
      message: 'Assignment response submitted successfully',
      data: response,
    });
  } catch (error) {
    console.error('Error in createAssignmentResponse:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * GET Student's Assignment Submissions
 * GET /api/assignment-responses/my-submissions
 */
exports.getStudentSubmissions = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;

    if (!enquiryId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const { assignmentId, batchId } = req.query;

    const where = { enquiryId };
    if (assignmentId) where.assignmentId = assignmentId;
    if (batchId) where.batchId = batchId;

    const submissions = await AssignmentResponse.findAll({
      where,
      include: [
        {
          model: Assignment,
          as: 'assignment',
          attributes: ['id', 'title', 'description', 'dueDate']
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code']
        }
      ],
      order: [['submittedOn', 'DESC']]
    });

    res.status(200).json({
      success: true,
      count: submissions.length,
      data: submissions
    });
  } catch (error) {
    console.error('Error in getStudentSubmissions:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * UPDATE Student's Assignment Submission
 * PUT /api/assignment-responses/:id
 * Allows updating notes and replacing files.
 */
exports.updateStudentSubmission = async (req, res) => {
  try {
    const { id } = req.params;
    const enquiryId = req.enquiry?.enquiryId;

    if (!enquiryId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const submission = await AssignmentResponse.findOne({
      where: { id, enquiryId }
    });

    console.log(`DEBUG: updateStudentSubmission - Searching for id: ${id}, enquiryId: ${enquiryId}`);

    if (!submission) {
      console.log(`DEBUG: updateStudentSubmission - Submission NOT found for id: ${id}, enquiryId: ${enquiryId}`);
      return res.status(404).json({ message: 'Submission not found or unauthorized' });
    }

    // Prevent editing if already reviewed
    if (submission.status === 'reviewed') {
      return res.status(400).json({ message: 'Cannot edit an assignment that has already been reviewed' });
    }

    let submissionNotes;
    let filesArray = [];
    const contentType = req.headers['content-type'] || '';

    if (contentType.includes('multipart/form-data')) {
      try {
        const form = new Formidable({
          maxFileSize: 10 * 1024 * 1024,
          keepExtensions: true
        });
        const [fields, files] = await form.parse(req);
        submissionNotes = fields.submissionNotes ? fields.submissionNotes[0] : null;

        const uploadedFiles = files.submissionFiles || [];
        filesArray = Array.isArray(uploadedFiles) ? uploadedFiles : [uploadedFiles];
      } catch (parseError) {
        return res.status(400).json({ message: 'Error parsing form data', error: parseError.message });
      }
    } else {
      submissionNotes = req.body?.submissionNotes;
    }

    let updateData = {};
    if (submissionNotes) updateData.submissionNotes = submissionNotes;

    // Handle file updates (replaces old files if new ones are provided)

    if (filesArray.length > 0 && filesArray[0] !== undefined) {
      // 1. Delete old files from Cloudinary
      if (submission.submissionFiles && Array.isArray(submission.submissionFiles)) {
        const { deleteImage } = require('../utils/cloudinary');
        for (const fileObj of submission.submissionFiles) {
          if (fileObj.publicId) {
            await deleteImage(fileObj.publicId).catch(err => {
              console.error('Error deleting old file from Cloudinary:', err);
            });
          }
        }
      }

      // 2. Upload new files
      const uploadPromises = filesArray.map(async (file, index) => {
        try {
          const fileBuffer = await fs.promises.readFile(file.filepath);
          const ext = path.extname(file.originalFilename || file.newFilename || '');
          const fileName = `assignment-response-${submission.assignmentId}-${enquiryId}-${Date.now()}-${index}${ext}`;
          const uploadResult = await uploadDocument(fileBuffer, fileName);
          await fs.promises.unlink(file.filepath).catch(() => { });
          return {
            url: uploadResult.secure_url,
            publicId: uploadResult.public_id
          };
        } catch (error) {
          console.error(`Error uploading file ${index}:`, error);
          return null;
        }
      });

      const results = await Promise.all(uploadPromises);
      updateData.submissionFiles = results.filter(item => item !== null);
    }

    await submission.update(updateData);

    res.status(200).json({
      success: true,
      message: 'Submission updated successfully',
      data: submission
    });
  } catch (error) {
    console.error('Error in updateStudentSubmission:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * DELETE Student's Assignment Submission
 * DELETE /api/assignment-responses/:id
 */
exports.deleteStudentSubmission = async (req, res) => {
  try {
    const { id } = req.params;
    const enquiryId = req.enquiry?.enquiryId;

    if (!enquiryId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const submission = await AssignmentResponse.findOne({
      where: { id, enquiryId }
    });

    console.log(`DEBUG: deleteStudentSubmission - Searching for id: ${id}, enquiryId: ${enquiryId}`);

    if (!submission) {
      console.log(`DEBUG: deleteStudentSubmission - Submission NOT found for id: ${id}, enquiryId: ${enquiryId}`);
      return res.status(404).json({ message: 'Submission not found or unauthorized' });
    }

    // Prevent deletion if already reviewed
    if (submission.status === 'reviewed') {
      return res.status(400).json({ message: 'Cannot delete an assignment that has already been reviewed' });
    }

    // 1. Delete all associated files from Cloudinary
    if (submission.submissionFiles && Array.isArray(submission.submissionFiles)) {
      const { deleteImage } = require('../utils/cloudinary');
      for (const fileObj of submission.submissionFiles) {
        if (fileObj.publicId) {
          await deleteImage(fileObj.publicId).catch(err => {
            console.error('Error deleting file from Cloudinary:', err);
          });
        }
      }
    }

    // 2. Delete database record
    await submission.destroy();

    res.status(200).json({
      success: true,
      message: 'Submission deleted successfully'
    });
  } catch (error) {
    console.error('Error in deleteStudentSubmission:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};
/**
 * GET All Assignment Responses (Instructors/Admins)
 * GET /api/assignment-responses?assignmentId=X&batchId=Y
 */
exports.getAllResponses = async (req, res) => {
  try {
    const { assignmentId, batchId } = req.query;

    const where = {};
    if (assignmentId) where.assignmentId = assignmentId;
    if (batchId) where.batchId = batchId;

    if (req.isEnquiryStudent && req.enquiry?.enquiryId) {
      where.enquiryId = req.enquiry.enquiryId;
    }

    const submissions = await AssignmentResponse.findAll({
      where,
      include: [
        {
          model: Assignment,
          as: 'assignment',
          attributes: ['id', 'title', 'description', 'dueDate']
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code']
        },
        {
          model: Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'phone']
        }
      ],
      order: [['submittedOn', 'DESC']]
    });

    res.status(200).json({
      success: true,
      count: submissions.length,
      data: submissions
    });
  } catch (error) {
    console.error('Error in getAllResponses:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * REVIEW Assignment Response (Instructor / Admin / Counsellor)
 * POST /api/assignment-responses/:id/review
 * PUT  /api/assignment-responses/:id/review
 */
exports.reviewAssignmentResponse = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      status,
      instructorComments,
      comments,
      feedback,
      reviewNotes,
      score,
      rubricScores,
    } = req.body || {};

    const reviewerId = req.user?.userId || req.user?.id;
    const userRole = String(req.user?.role || '').toUpperCase();

    if (!reviewerId && !req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const response = await AssignmentResponse.findByPk(id, {
      include: [
        {
          model: Assignment,
          as: 'assignment',
          attributes: ['id', 'title', 'description', 'dueDate', 'createdBy', 'batchId']
        },
        {
          model: Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'candidateStatus']
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code']
        }
      ]
    });

    if (!response) {
      return res.status(404).json({ message: 'Assignment response not found' });
    }

    // Role check: Only instructor, admin, or counsellor can review
    if (userRole && !['ADMIN', 'COUNSELLOR', 'INSTRUCTOR'].includes(userRole)) {
      return res.status(403).json({ message: 'Access denied. Only instructors or admins can review submissions.' });
    }

    const commentText = instructorComments !== undefined
      ? instructorComments
      : (comments !== undefined ? comments : (feedback !== undefined ? feedback : reviewNotes));

    const validStatuses = ['assigned', 'submitted', 'reviewed'];
    const newStatus = status && validStatuses.includes(status) ? status : 'reviewed';

    const updateData = {
      status: newStatus,
      reviewedBy: reviewerId || response.reviewedBy,
      reviewedOn: new Date()
    };

    if (commentText !== undefined) {
      updateData.instructorComments = commentText;
    }
    if (score !== undefined && score !== null && score !== '') {
      const numericScore = Number(score);
      if (!Number.isNaN(numericScore)) updateData.score = numericScore;
    }
    if (rubricScores !== undefined) {
      updateData.rubricScores = rubricScores;
    }

    await response.update(updateData);

    await createNotification({
      recipientType: 'enquiry',
      recipientId: response.enquiryId,
      actorType: 'user',
      actorId: reviewerId,
      actorName: req.user?.name || 'Trainer',
      batchId: response.batchId,
      type: 'assignment_graded',
      title: `Assignment graded — ${response.assignment?.title || 'Assignment'}`,
      message: `${req.user?.name || 'Your trainer'} reviewed "${response.assignment?.title || 'your assignment'}"${updateData.score !== undefined ? ` (${updateData.score}/5)` : ''}${commentText ? `: "${commentText}"` : '.'}`,
      metadata: { batchId: response.batchId, assignmentId: response.assignmentId, responseId: response.id, score: updateData.score ?? null, tab: 'assign' },
    });

    const updatedResponse = await AssignmentResponse.findByPk(id, {
      include: [
        {
          model: Assignment,
          as: 'assignment',
          attributes: ['id', 'title', 'description', 'dueDate', 'createdBy', 'batchId']
        },
        {
          model: Enquiry,
          as: 'enquiry',
          attributes: ['id', 'name', 'email', 'candidateStatus']
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code']
        },
        {
          model: User,
          as: 'reviewer',
          attributes: ['id', 'name', 'email', 'role']
        }
      ]
    });

    return res.status(200).json({
      success: true,
      message: 'Assignment reviewed successfully',
      data: updatedResponse
    });
  } catch (error) {
    console.error('Error in reviewAssignmentResponse:', error);
    return res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

