const express = require('express');
const router = express.Router();
const myBatchController = require('../controllers/myBatch.controller');
const sharedAuth = require('../middlewares/sharedAuth.middleware');
const auth = require('../middlewares/auth.middleware');

router.get('/', sharedAuth, myBatchController.getMyBatches);
router.get('/:batchId/workspace', sharedAuth, myBatchController.getBatchWorkspace);
router.patch('/:batchId/class-link', auth, myBatchController.updateClassLink);
router.patch('/:batchId/status', auth, myBatchController.updateBatchStatus);

module.exports = router;
