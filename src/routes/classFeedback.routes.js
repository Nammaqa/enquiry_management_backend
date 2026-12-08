const express = require('express');
const router = express.Router();
const classFeedbackController = require('../controllers/classFeedback.controller');
const auth = require('../middlewares/auth.middleware');

router.post('/', classFeedbackController.submitFeedback);
router.post('/trainer', auth, classFeedbackController.submitTrainerFeedback);
router.get('/batch/:batchId', classFeedbackController.getBatchFeedback);

module.exports = router;
