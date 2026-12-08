const db = require('../models');
const { Batch, Enquiry, Feedback, User } = db;
const { createNotification } = require('../utils/notify');

/**
 * Submit Class Feedback (Student -> Trainer)
 * POST /api/class-feedback?batchCode=ABC  OR body { batchId, email, rating, feedbackText }
 */
exports.submitFeedback = async (req, res) => {
    try {
        const { batchCode } = req.query;
        const { batchId, email, rating, feedbackText } = req.body || {};

        if ((!batchCode && !batchId) || (!email && !req.enquiry?.enquiryId) || !rating) {
            return res.status(400).json({
                success: false,
                message: 'batchCode (or batchId), email, and rating are required'
            });
        }

        // 1. Find Batch by code or ID
        const batch = batchId
            ? await Batch.findByPk(batchId)
            : await Batch.findOne({ where: { code: batchCode } });
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Batch not found' });
        }

        // 2. Find Student by enquiryId or email
        const studentQuery = req.enquiry?.enquiryId
            ? Enquiry.findByPk(req.enquiry.enquiryId, {
                include: [
                    { model: Batch, as: 'batch', required: false },
                    { model: Batch, as: 'enrolledBatches', required: false, through: { attributes: [] } }
                ]
            })
            : Enquiry.findOne({
                where: { email },
                include: [
                    { model: Batch, as: 'batch', required: false },
                    { model: Batch, as: 'enrolledBatches', required: false, through: { attributes: [] } }
                ]
            });

        const student = await studentQuery;
        if (!student) {
            return res.status(404).json({ success: false, message: 'Student not found with this email' });
        }

        // 3. Verify membership
        const isMember = (student.batch && student.batch.id === batch.id) ||
            (student.enrolledBatches && student.enrolledBatches.some(b => b.id === batch.id));

        if (!isMember) {
            return res.status(403).json({
                success: false,
                message: 'Access denied. You are not enrolled in this batch.'
            });
        }

        const instructorId = batch.instructorId || batch.createdBy;
        if (!instructorId) {
            return res.status(400).json({
                success: false,
                message: 'No instructor is assigned to this batch yet.'
            });
        }

        const feedback = await Feedback.create({
            enquiryId: student.id,
            batchId: batch.id,
            instructorId,
            rating: rating,
            direction: 'student_to_trainer',
            feedbackText: feedbackText ? (Array.isArray(feedbackText) ? feedbackText : [feedbackText]) : []
        });

        await createNotification({
            recipientType: 'user',
            recipientId: instructorId,
            actorType: 'enquiry',
            actorId: student.id,
            actorName: student.name,
            batchId: batch.id,
            type: 'feedback_received',
            title: `New ${rating}★ feedback from ${student.name}`,
            message: `${student.name} rated ${batch.name || batch.code} ${rating}/5${feedbackText ? `: "${feedbackText}"` : '.'}`,
            metadata: { batchId: batch.id, feedbackId: feedback.id, rating, tab: 'feedback' },
        });

        res.status(201).json({
            success: true,
            message: 'Feedback submitted successfully',
            data: feedback
        });

    } catch (error) {
        console.error('Error submitting feedback:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};

/**
 * Trainer writes feedback for a Student / Unpaid Intern
 * POST /api/class-feedback/trainer
 */
exports.submitTrainerFeedback = async (req, res) => {
    try {
        const instructorId = req.user?.userId || req.user?.id;
        const role = String(req.user?.role || '').toUpperCase();
        if (!instructorId || !['INSTRUCTOR', 'ADMIN', 'COUNSELLOR'].includes(role)) {
            return res.status(403).json({ success: false, message: 'Only trainers or staff can write student feedback' });
        }

        const { batchId, enquiryId, rating = 5, feedbackText } = req.body || {};
        if (!batchId || !enquiryId || !feedbackText) {
            return res.status(400).json({ success: false, message: 'batchId, enquiryId, and feedbackText are required' });
        }

        const [batch, student] = await Promise.all([Batch.findByPk(batchId), Enquiry.findByPk(enquiryId)]);
        if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });
        if (!student) return res.status(404).json({ success: false, message: 'Learner not found' });

        const feedback = await Feedback.create({
            enquiryId: student.id,
            batchId: batch.id,
            instructorId,
            rating: Math.min(5, Math.max(1, Number(rating) || 5)),
            direction: 'trainer_to_student',
            feedbackText: Array.isArray(feedbackText) ? feedbackText : [String(feedbackText).trim()],
        });

        await createNotification({
            recipientType: 'enquiry',
            recipientId: student.id,
            actorType: 'user',
            actorId: instructorId,
            actorName: req.user?.name || 'Trainer',
            batchId: batch.id,
            type: 'trainer_feedback',
            title: `Trainer feedback from ${req.user?.name || 'Trainer'}`,
            message: `${req.user?.name || 'Your trainer'} shared feedback for you in ${batch.name || batch.code}: "${String(feedbackText).trim()}"`,
            metadata: { batchId: batch.id, feedbackId: feedback.id, rating: feedback.rating, tab: 'feedback' },
        });

        const withIncludes = await Feedback.findByPk(feedback.id, {
            include: [
                { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'isUnpaidIntern'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
        });

        return res.status(201).json({
            success: true,
            message: 'Feedback sent to learner',
            data: withIncludes,
        });
    } catch (error) {
        console.error('Error in submitTrainerFeedback:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Get Batch Feedback (Unprotected)
 * GET /api/class-feedback/batch/:batchId
 */
exports.getBatchFeedback = async (req, res) => {
    try {
        const { batchId } = req.params;

        if (!batchId) {
            return res.status(400).json({ success: false, message: 'batchId parameter is required' });
        }

        const batch = await Batch.findByPk(batchId);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Batch not found' });
        }

        const feedbacks = await Feedback.findAll({
            where: { batchId: batch.id },
            include: [
                {
                    model: Enquiry,
                    as: 'enquiry',
                    attributes: ['id', 'name', 'email', 'isUnpaidIntern']
                },
                {
                    model: User,
                    as: 'instructor',
                    attributes: ['id', 'name', 'email']
                }
            ],
            order: [['createdAt', 'DESC']]
        });

        res.status(200).json({
            success: true,
            count: feedbacks.length,
            data: {
                batchName: batch.name,
                batchId: batch.id,
                batchCode: batch.code,
                feedbacks
            }
        });

    } catch (error) {
        console.error('Error fetching batch feedback:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};
