const express = require('express');
const router = express.Router();
const auth = require('../middlewares/auth.middleware');
const role = require('../middlewares/role.middleware');
const enquiryAuth = require('../middlewares/enquiryAuth.middleware');
const sharedAuth = require('../middlewares/sharedAuth.middleware');
const { extractRequestToken } = require('../utils/authCookie');
const { verifyToken } = require('../config/jwt');
const attendanceController = require('../controllers/attendance.controller');

const optionalAuth = async (req, res, next) => {
    const token = extractRequestToken(req);
    if (!token) {
        return next();
    }
    try {
        const payload = await verifyToken(token);
        if (payload.enquiryId) {
            req.enquiry = payload;
            req.isEnquiryStudent = true;
        } else if (payload.role) {
            req.user = payload;
            req.isEnquiryStudent = false;
        }
    } catch (_) {
        // Treat invalid optional auth token as unauthenticated
    }
    return next();
};

// ===================== INSTRUCTOR QR SESSION ENDPOINTS =====================
router.get('/instructor/options', auth, role(['INSTRUCTOR', 'ADMIN', 'COUNSELLOR']), attendanceController.getInstructorOptions);
router.get('/instructor/sessions', auth, role(['INSTRUCTOR', 'ADMIN', 'COUNSELLOR']), attendanceController.getInstructorSessions);
router.post('/instructor/manual-mark', auth, role(['INSTRUCTOR', 'ADMIN', 'COUNSELLOR']), attendanceController.instructorManualMark);

// Create attendance session + QR code
router.post('/session', auth, role(['INSTRUCTOR', 'ADMIN', 'COUNSELLOR']), attendanceController.createAttendanceSession);
// Validate QR session (works for scan page & live instructor polling)
router.get('/session/:token', optionalAuth, attendanceController.validateQrSession);
// Close attendance session
router.post('/session/:token/close', auth, role(['INSTRUCTOR', 'ADMIN', 'COUNSELLOR']), attendanceController.closeAttendanceSession);
router.patch('/session/:token/close', auth, role(['INSTRUCTOR', 'ADMIN', 'COUNSELLOR']), attendanceController.closeAttendanceSession);

// Legacy QR generation aliases
router.post('/generate-qr', auth, attendanceController.generateQrSession);
router.post('/generate-offline-qr', auth, attendanceController.generateOfflineQr);

// ===================== STUDENT ATTENDANCE ENDPOINTS =====================
// Mark student present (automatically identifies logged-in student)
router.post('/mark', enquiryAuth, attendanceController.markAttendance);
// Student attendance overview & history
router.get('/student', enquiryAuth, attendanceController.getStudentAttendance);
router.get('/student/history', enquiryAuth, attendanceController.getStudentAttendance);

// ===================== INSTRUCTOR SUMMARY (LEGACY ALIAS) =====================
router.get('/summary', auth, attendanceController.getInstructorAttendanceSummary);

// ===================== ADMIN DASHBOARD ENDPOINTS =====================
router.get('/admin/class-wise', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.getAdminClassWiseAttendance);
router.get('/admin/student-wise', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.getAdminStudentWiseAttendance);
router.get('/admin/records', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.getAdminAttendanceRecords);
router.post('/admin/correct', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.adminCorrectAttendance);
router.patch('/admin/records/:recordId', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.adminCorrectAttendance);
router.get('/admin/audit-logs', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.getAdminAuditLogs);
router.get('/admin/export', auth, role(['ADMIN', 'COUNSELLOR']), attendanceController.exportAdminAttendanceExcel);

// ===================== PRESENTATION ATTENDANCE =====================
router.post('/presentation', optionalAuth, attendanceController.submitPresentationAttendance);
router.get('/presentation', optionalAuth, attendanceController.getPresentationAttendances);
router.put('/presentation/:id/status', optionalAuth, attendanceController.reviewPresentationAttendance);
router.patch('/presentation/:id/status', optionalAuth, attendanceController.reviewPresentationAttendance);

module.exports = router;
