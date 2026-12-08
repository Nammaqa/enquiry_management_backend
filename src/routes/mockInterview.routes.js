const express = require('express');
const router = express.Router();
const mockInterviewController = require('../controllers/mockInterview.controller');
const auth = require('../middlewares/auth.middleware');
const enquiryAuth = require('../middlewares/enquiryAuth.middleware');

// POST: Student books a self-serve mock interview slot
router.post('/student-book', enquiryAuth, mockInterviewController.studentBookMockInterview);

// POST: Schedule a mock interview for a batch student
router.post('/schedule', auth, mockInterviewController.scheduleMockInterview);
router.post('/schedule-bulk', auth, mockInterviewController.scheduleBulkMockInterviews);
router.post('/rating', auth, mockInterviewController.createMockRating);

// GET: Get all mock interviews for a specific batch
router.get('/batch/:batchId', auth, mockInterviewController.getBatchMockInterviews);

// GET: Get all students in a batch (for dropdown selection)
router.get('/batch/:batchId/students', auth, mockInterviewController.getMockInterviewStudents);

// PUT: Update interview status (attended/not-attended)
router.put('/:interviewId/status', auth, mockInterviewController.updateInterviewStatus);

// PUT: Add feedback and score to mock interview
router.put('/:interviewId/feedback', auth, mockInterviewController.addInterviewFeedback);

// PUT: Update mock interview details (date, time, mode, link, student name)
router.put('/:interviewId', auth, mockInterviewController.updateMockInterview);

// DELETE: Delete mock interview
router.delete('/:interviewId', auth, mockInterviewController.deleteMockInterview);

module.exports = router;
