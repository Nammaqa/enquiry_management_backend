const db = require('../models');
const {
    Attendance,
    AttendanceSession,
    AttendanceRecord,
    AttendanceAuditLog,
    Enquiry,
    Subject,
    Package,
    Batch,
    User,
    Instructor,
    InstructorSubject,
    BatchStudent,
    PresentationAttendance,
    sequelize,
} = db;
const { Op } = require('sequelize');
const QRCode = require('qrcode');
const crypto = require('crypto');
const { uploadImage } = require('../utils/cloudinary');
const { createNotification } = require('../utils/notify');
const { buildXlsxBuffer } = require('../utils/xlsxExport');

const OFFLINE_ATTENDANCE_RADIUS_METERS = Number(process.env.OFFLINE_ATTENDANCE_RADIUS_METERS || 15);
const OFFLINE_ATTENDANCE_LOCATION_NAME = process.env.OFFLINE_ATTENDANCE_LOCATION_NAME ||
    '1st Floor, #940, above Skanda Interiors, near Deepa Complex, Papreddy Palya, 2nd Stage, Nagarbhavi, Bengaluru, Karnataka 560072';

// Haversine formula to calculate distance between two points in meters
function getDistanceFromLatLonInM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = deg2rad(lat2 - lat1);
    const dLon = deg2rad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function deg2rad(deg) {
    return deg * (Math.PI / 180);
}

function makeAttendanceSessionCode(batchId) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let rand = '';
    for (let i = 0; i < 6; i += 1) {
        rand += chars[Math.floor(Math.random() * chars.length)];
    }
    return `NQA-ATT-${batchId}-${rand}`;
}

function resolveFrontendBaseUrl(req, explicitUrl = '') {
    const candidates = [
        explicitUrl,
        req.headers?.origin,
        process.env.FRONTEND_URL,
        process.env.APP_URL,
        'https://nammaqa.com',
    ];
    for (const c of candidates) {
        const clean = String(c || '').trim().replace(/\/+$/, '');
        if (/^https?:\/\//i.test(clean)) return clean;
    }
    return 'https://nammaqa.com';
}

function extractAttendanceToken(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return { token: '', code: '', batchId: null, subjectId: null };

    if (raw.startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            return {
                token: String(parsed.token || parsed.qrToken || parsed.qrSessionId || '').trim(),
                code: String(parsed.code || parsed.sessionCode || '').trim(),
                batchId: parsed.batchId != null ? parseInt(parsed.batchId, 10) : null,
                subjectId: parsed.subjectId != null ? parseInt(parsed.subjectId, 10) : null,
            };
        } catch (_) {}
    }

    if (/^https?:\/\//i.test(raw) || raw.includes('/attendance/scan/') || raw.includes('code=') || raw.includes('token=')) {
        try {
            const u = new URL(raw, 'https://nammaqa.com');
            const scanMatch = u.pathname.match(/\/attendance\/scan\/([^/?#]+)/i);
            const pathToken = scanMatch ? decodeURIComponent(scanMatch[1]).trim() : '';
            const queryToken = (u.searchParams.get('token') || u.searchParams.get('code') || '').trim();
            const bid = u.searchParams.get('batchId');
            const sid = u.searchParams.get('subjectId');
            return {
                token: pathToken || queryToken,
                code: queryToken || pathToken,
                batchId: bid ? parseInt(bid, 10) : null,
                subjectId: sid ? parseInt(sid, 10) : null,
            };
        } catch (_) {}
    }

    return { token: raw, code: raw, batchId: null, subjectId: null };
}

async function getEnrolledStudentsForBatch(batchId) {
    const [bsEnquiries, primaryEnquiries] = await Promise.all([
        Enquiry.findAll({
            include: [
                {
                    model: Batch,
                    as: 'enrolledBatches',
                    where: { id: batchId },
                    attributes: [],
                    through: { attributes: ['mode'] },
                },
            ],
            attributes: ['id', 'name', 'email', 'phone', 'candidateStatus', 'isUnpaidIntern', 'batchId'],
        }),
        Enquiry.findAll({
            where: { batchId },
            attributes: ['id', 'name', 'email', 'phone', 'candidateStatus', 'isUnpaidIntern', 'batchId'],
        }),
    ]);

    const map = new Map();
    [...bsEnquiries, ...primaryEnquiries].forEach((stu) => {
        if (!map.has(stu.id)) {
            map.set(stu.id, {
                enquiryId: stu.id,
                id: stu.id,
                name: stu.name,
                email: stu.email || '',
                phone: stu.phone || '',
                candidateStatus: stu.candidateStatus || '',
                isUnpaidIntern: Boolean(stu.isUnpaidIntern),
                learnerType: stu.isUnpaidIntern ? 'unpaid-intern' : 'student',
            });
        }
    });
    return Array.from(map.values());
}

async function findSessionByTokenOrId(rawIdentifier) {
    const clean = String(rawIdentifier || '').trim();
    if (!clean) return null;

    const { token, code } = extractAttendanceToken(clean);
    const lookup = token || code || clean;

    let session = await AttendanceSession.findOne({
        where: {
            [Op.or]: [
                { qrToken: lookup },
                { sessionCode: { [Op.iLike]: lookup } },
            ],
        },
        include: [
            { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status', 'subjectId', 'instructorId'] },
            { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
            { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
        ],
        order: [['id', 'DESC']],
    });

    if (!session && /^\d+$/.test(lookup)) {
        session = await AttendanceSession.findByPk(parseInt(lookup, 10), {
            include: [
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status', 'subjectId', 'instructorId'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
        });
    }

    if (!session) {
        // Check previousCodes JSONB if rotated
        const candidates = await AttendanceSession.findAll({
            where: {
                previousCodes: { [Op.contains]: [lookup] },
            },
            include: [
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status', 'subjectId', 'instructorId'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
            order: [['id', 'DESC']],
            limit: 1,
        }).catch(() => []);
        session = candidates[0] || null;
    }

    return session;
}

function normalizeLocationPayload({ latitude, longitude, locationAccuracy, locationAddress } = {}) {
    const lat = latitude !== undefined && latitude !== null && latitude !== '' ? Number(latitude) : null;
    const lng = longitude !== undefined && longitude !== null && longitude !== '' ? Number(longitude) : null;
    const acc = locationAccuracy !== undefined && locationAccuracy !== null && locationAccuracy !== '' ? Number(locationAccuracy) : null;
    const validCoords =
        lat !== null &&
        lng !== null &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180;
    const cleanAddr = String(locationAddress || '').trim();
    const formattedCoords = validCoords ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : '';
    return {
        latitude: validCoords ? lat : null,
        longitude: validCoords ? lng : null,
        locationAccuracy: validCoords && acc !== null && Number.isFinite(acc) ? Math.round(acc) : null,
        locationAddress: cleanAddr || (formattedCoords ? `GPS (${formattedCoords})` : null),
    };
}

function doesStudentIdentifierMatch(student, rawIdentifier) {
    const clean = String(rawIdentifier || '').trim().toLowerCase();
    if (!clean) return true;
    const idStr = String(student.id || '').trim().toLowerCase();
    const nameStr = String(student.name || '').trim().toLowerCase();
    const usernameStr = String(student.username || '').trim().toLowerCase();
    const emailStr = String(student.email || '').trim().toLowerCase();
    const phoneStr = String(student.phone || '').replace(/\D/g, '');
    const cleanDigits = clean.replace(/\D/g, '');

    if (clean === idStr || clean === nameStr || (usernameStr && clean === usernameStr) || (emailStr && clean === emailStr)) {
        return true;
    }
    if (cleanDigits && phoneStr && cleanDigits.length >= 10 && phoneStr.endsWith(cleanDigits.slice(-10))) {
        return true;
    }
    // Also accept student codes ending in the numeric student ID (e.g. NQA-ST24-0042 or ST-42)
    if (cleanDigits && idStr && Number(cleanDigits) === Number(idStr)) {
        return true;
    }
    // Allow partial name match (e.g. first name) when at least 3 chars
    if (clean.length >= 3 && nameStr && (nameStr.includes(clean) || clean.includes(nameStr))) {
        return true;
    }
    return false;
}

async function buildStudentQuickSummary(enquiryId, currentBatchId = null, currentSubjectId = null) {
    const student = await Enquiry.findByPk(enquiryId, {
        include: [
            { model: Batch, as: 'batch', attributes: ['id'] },
            { model: Batch, as: 'enrolledBatches', attributes: ['id'], through: { attributes: [] } },
        ],
        attributes: ['id', 'name', 'email', 'batchId'],
    });
    const batchIds = new Set();
    if (student?.batchId) batchIds.add(Number(student.batchId));
    if (student?.batch?.id) batchIds.add(Number(student.batch.id));
    if (Array.isArray(student?.enrolledBatches)) {
        student.enrolledBatches.forEach((b) => batchIds.add(Number(b.id)));
    }
    if (currentBatchId) batchIds.add(Number(currentBatchId));
    const batchIdList = Array.from(batchIds).filter((n) => Number.isFinite(n));

    const [records, sessions] = await Promise.all([
        AttendanceRecord.findAll({
            where: { enquiryId },
            include: [
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
            ],
            order: [['sessionDate', 'DESC'], ['markedAt', 'DESC'], ['id', 'DESC']],
        }),
        batchIdList.length > 0
            ? AttendanceSession.findAll({
                  where: { batchId: { [Op.in]: batchIdList } },
                  attributes: ['id', 'batchId', 'subjectId'],
              })
            : Promise.resolve([]),
    ]);

    const present = records.filter((r) => String(r.status).toUpperCase() === 'PRESENT').length;
    const late = records.filter((r) => String(r.status).toUpperCase() === 'LATE').length;
    const absent = records.filter((r) => String(r.status).toUpperCase() === 'ABSENT').length;
    const excused = records.filter((r) => String(r.status).toUpperCase() === 'EXCUSED').length;
    const attended = present + late;
    const total = Math.max(sessions.length, records.length);
    const overallPercentage = total > 0 ? Math.round((attended / total) * 100) : 0;

    const matchingRecs = records.filter((r) => {
        if (currentBatchId && Number(r.batchId) !== Number(currentBatchId)) return false;
        if (currentSubjectId && r.subjectId && Number(r.subjectId) !== Number(currentSubjectId)) return false;
        return true;
    });
    const matchingSessions = sessions.filter((s) => {
        if (currentBatchId && Number(s.batchId) !== Number(currentBatchId)) return false;
        if (currentSubjectId && s.subjectId && Number(s.subjectId) !== Number(currentSubjectId)) return false;
        return true;
    });
    const subjectAttended = matchingRecs.filter((r) => ['PRESENT', 'LATE'].includes(String(r.status).toUpperCase())).length;
    const subjectTotal = Math.max(matchingSessions.length, matchingRecs.length);
    const subjectPercentage = subjectTotal > 0 ? Math.round((subjectAttended / subjectTotal) * 100) : 0;

    return {
        studentId: enquiryId,
        studentName: student?.name || '',
        overallPercentage,
        attended,
        total,
        present,
        late,
        absent,
        excused,
        subjectAttended,
        subjectTotal,
        subjectPercentage,
        recentHistory: records.slice(0, 6).map((r) => ({
            id: r.id,
            batchName: r.batch?.name || `Batch #${r.batchId}`,
            subjectName: r.subject?.name || r.subjectName || 'Session',
            status: String(r.status || 'PRESENT').toUpperCase(),
            sessionDate: r.sessionDate,
            markedAt: r.markedAt,
            locationAddress: r.locationAddress || null,
            latitude: r.latitude ?? null,
            longitude: r.longitude ?? null,
        })),
    };
}

async function syncLegacyAttendanceDelta(enquiryId, batchId, subjectId, instructorId, delta) {
    if (!enquiryId || !batchId || !delta) return;
    try {
        const where = { enquiryId, batchId };
        if (subjectId) where.subjectId = subjectId;
        let rec = await Attendance.findOne({ where });
        if (!rec && delta > 0) {
            rec = await Attendance.create({
                enquiryId,
                batchId,
                subjectId: subjectId || null,
                instructorId: instructorId || null,
                attendanceCount: 0,
            });
        }
        if (rec) {
            rec.attendanceCount = Math.max(0, Number(rec.attendanceCount || 0) + delta);
            await rec.save();
        }
    } catch (err) {
        console.warn('Legacy attendances sync skipped:', err.message);
    }
}

async function buildSessionPayload(session, req = null, includeRoster = true) {
    const s = session.toJSON ? session.toJSON() : { ...session };
    const now = new Date();
    const isPastExpiry = s.expiresAt ? now > new Date(s.expiresAt) : false;
    let effectiveStatus = String(s.status || (s.isActive === false ? 'CLOSED' : 'ACTIVE')).toUpperCase();
    if (effectiveStatus === 'ACTIVE' && isPastExpiry) {
        effectiveStatus = 'EXPIRED';
    }

    const records = await AttendanceRecord.findAll({
        where: { sessionId: s.id },
        order: [['markedAt', 'DESC'], ['id', 'DESC']],
    });

    const enrolledStudents = includeRoster ? await getEnrolledStudentsForBatch(s.batchId) : [];
    const presentLike = records.filter((r) => ['PRESENT', 'LATE'].includes(String(r.status).toUpperCase()));
    const recordByEnquiry = new Map(records.map((r) => [String(r.enquiryId), r]));
    const pendingStudents = includeRoster
        ? enrolledStudents.filter((stu) => !recordByEnquiry.has(String(stu.enquiryId)))
        : [];

    const frontendBase = req ? resolveFrontendBaseUrl(req) : (process.env.FRONTEND_URL || 'https://nammaqa.com');
    const attendanceUrl = s.qrToken ? `${frontendBase}/attendance/scan/${s.qrToken}` : '';

    return {
        id: s.id,
        batchId: s.batchId,
        classId: s.batchId,
        subjectId: s.subjectId || s.batch?.subjectId || null,
        packageId: s.packageId || null,
        instructorId: s.instructorId || s.batch?.instructorId || null,
        token: s.qrToken,
        qrToken: s.qrToken,
        sessionCode: s.sessionCode,
        topic: s.topic || s.subject?.name || s.batch?.name || 'Class Session',
        status: effectiveStatus,
        isActive: effectiveStatus === 'ACTIVE',
        valid: effectiveStatus === 'ACTIVE',
        sessionDate: s.sessionDate,
        startedAt: s.startedAt || s.createdAt,
        expiresAt: s.expiresAt,
        closedAt: s.closedAt || null,
        attendanceUrl,
        classInfo: s.batch
            ? { id: s.batch.id, name: s.batch.name, code: s.batch.code, status: s.batch.status }
            : { id: s.batchId, name: `Batch #${s.batchId}`, code: '' },
        subjectInfo: s.subject
            ? { id: s.subject.id, name: s.subject.name, code: s.subject.code }
            : null,
        instructorInfo: s.instructor
            ? { id: s.instructor.id, name: s.instructor.name, email: s.instructor.email }
            : null,
        liveCount: presentLike.length,
        presentCount: records.filter((r) => String(r.status).toUpperCase() === 'PRESENT').length,
        lateCount: records.filter((r) => String(r.status).toUpperCase() === 'LATE').length,
        absentCount: records.filter((r) => String(r.status).toUpperCase() === 'ABSENT').length,
        excusedCount: records.filter((r) => String(r.status).toUpperCase() === 'EXCUSED').length,
        enrolledCount: Math.max(enrolledStudents.length, presentLike.length),
        attendees: includeRoster
            ? records.map((r) => ({
                  id: r.id,
                  sessionId: r.sessionId,
                  enquiryId: r.enquiryId,
                  studentId: r.enquiryId,
                  name: r.studentName || `Student #${r.enquiryId}`,
                  email: r.studentEmail || '',
                  status: String(r.status || 'PRESENT').toUpperCase(),
                  markedBy: r.markedBy || 'qr_scan',
                  markedAt: r.markedAt,
                  notes: r.notes || '',
                  latitude: r.latitude ?? null,
                  longitude: r.longitude ?? null,
                  locationAccuracy: r.locationAccuracy ?? null,
                  locationAddress: r.locationAddress || null,
                  studentIdentifierInput: r.studentIdentifierInput || null,
              }))
            : [],
        pendingStudents,
    };
}

// ============================================================================
// INSTRUCTOR: OPTIONS, CREATE SESSION, VALIDATE SESSION, CLOSE SESSION
// ============================================================================

// GET /api/attendance/instructor/options
exports.getInstructorOptions = async (req, res) => {
    try {
        const userId = req.user?.userId;
        const role = String(req.user?.role || '').toUpperCase();

        const batchWhere =
            role === 'ADMIN' || role === 'COUNSELLOR'
                ? {}
                : {
                      [Op.or]: [
                          { instructorId: userId },
                          { createdBy: userId },
                      ],
                  };

        const batches = await Batch.findAll({
            where: batchWhere,
            include: [
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
            order: [['id', 'DESC']],
        });

        // For INSTRUCTOR, load only the subjects taken by this instructor
        let subjects = [];
        if (role !== 'ADMIN' && role !== 'COUNSELLOR' && userId) {
            const subjectIdSet = new Set();
            const [directLinks, profile] = await Promise.all([
                InstructorSubject.findAll({
                    where: { instructorId: userId },
                    attributes: ['subjectId'],
                    raw: true,
                }).catch(() => []),
                Instructor.findOne({
                    where: { userId },
                    include: [{ model: Subject, as: 'subjects', attributes: ['id'], through: { attributes: [] } }],
                }).catch(() => null),
            ]);

            directLinks.forEach((l) => l?.subjectId && subjectIdSet.add(Number(l.subjectId)));
            if (Array.isArray(profile?.subjects)) {
                profile.subjects.forEach((s) => s?.id && subjectIdSet.add(Number(s.id)));
            }
            batches.forEach((b) => b?.subjectId && subjectIdSet.add(Number(b.subjectId)));

            const ids = Array.from(subjectIdSet).filter((n) => Number.isFinite(n));
            if (ids.length > 0) {
                subjects = await Subject.findAll({
                    where: { id: { [Op.in]: ids } },
                    attributes: ['id', 'name', 'code'],
                    order: [['name', 'ASC']],
                });
            }
        }

        if (subjects.length === 0 && (role === 'ADMIN' || role === 'COUNSELLOR')) {
            subjects = await Subject.findAll({
                attributes: ['id', 'name', 'code'],
                order: [['name', 'ASC']],
            });
        }

        const enrichedClasses = await Promise.all(
            batches.map(async (b) => {
                const enrolled = await getEnrolledStudentsForBatch(b.id);
                return {
                    id: b.id,
                    name: b.name,
                    code: b.code,
                    status: b.status,
                    subjectId: b.subjectId,
                    subject: b.subject || null,
                    instructorId: b.instructorId,
                    instructor: b.instructor || null,
                    enrolledCount: enrolled.length,
                    enrolledStudents: enrolled,
                };
            })
        );

        return res.status(200).json({
            success: true,
            classes: enrichedClasses,
            subjects,
        });
    } catch (error) {
        console.error('Error fetching instructor attendance options:', error);
        return res.status(500).json({ success: false, message: 'Failed to load instructor options', error: error.message });
    }
};

// POST /api/attendance/session
exports.createAttendanceSession = async (req, res) => {
    try {
        const { classId, batchId, subjectId, durationMinutes, topic, frontendUrl, closeExisting } = req.body || {};
        const resolvedBatchId = parseInt(classId || batchId, 10);
        const instructorId = req.user?.userId;
        const role = String(req.user?.role || '').toUpperCase();

        if (!resolvedBatchId || Number.isNaN(resolvedBatchId)) {
            return res.status(400).json({ success: false, message: 'classId (or batchId) is required' });
        }

        const batch = await Batch.findByPk(resolvedBatchId, {
            include: [{ model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] }],
        });
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Class/Batch not found' });
        }

        if (
            String(batch.instructorId) !== String(instructorId) &&
            String(batch.createdBy) !== String(instructorId) &&
            role !== 'ADMIN' &&
            role !== 'COUNSELLOR'
        ) {
            return res.status(403).json({ success: false, message: 'Not authorized to start attendance for this class' });
        }

        const resolvedSubjectId = subjectId ? parseInt(subjectId, 10) : (batch.subjectId || null);
        let subject = null;
        if (resolvedSubjectId) {
            subject = await Subject.findByPk(resolvedSubjectId, { attributes: ['id', 'name', 'code'] });
        }

        // Expire any stale ACTIVE sessions for this batch
        await AttendanceSession.update(
            { status: 'EXPIRED', isActive: false },
            {
                where: {
                    batchId: resolvedBatchId,
                    status: 'ACTIVE',
                    expiresAt: { [Op.lt]: new Date() },
                },
            }
        );

        if (closeExisting) {
            await AttendanceSession.update(
                { status: 'CLOSED', isActive: false, closedAt: new Date(), closedBy: instructorId },
                {
                    where: {
                        batchId: resolvedBatchId,
                        status: 'ACTIVE',
                    },
                }
            );
        }

        const mins = Math.min(180, Math.max(1, Number(durationMinutes) || 5));
        const token = crypto.randomUUID();
        const sessionCode = makeAttendanceSessionCode(resolvedBatchId);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + mins * 60 * 1000);
        const frontendBase = resolveFrontendBaseUrl(req, frontendUrl);
        const attendanceUrl = `${frontendBase}/attendance/scan/${token}`;
        const qrCode = await QRCode.toDataURL(attendanceUrl, {
            width: 320,
            margin: 2,
            color: { dark: '#001848', light: '#FFFFFF' },
        });

        const session = await AttendanceSession.create({
            batchId: resolvedBatchId,
            subjectId: resolvedSubjectId,
            instructorId: instructorId || batch.instructorId || null,
            qrToken: token,
            sessionCode,
            previousCodes: [],
            topic: topic ? String(topic).trim() : (subject?.name || batch.subject?.name || batch.name || 'Class Session'),
            status: 'ACTIVE',
            isActive: true,
            sessionDate: now.toISOString().slice(0, 10),
            startedAt: now,
            expiresAt,
        });

        // Keep legacy batch QR fields updated for backwards compatibility
        batch.sessionQr = JSON.stringify({
            batchId: resolvedBatchId,
            subjectId: resolvedSubjectId,
            instructorId,
            qrSessionId: token,
            sessionCode,
            attendanceUrl,
            expiresAt: expiresAt.toISOString(),
        });
        batch.sessionStartDate = now;
        batch.sessionEndDate = expiresAt;
        await batch.save().catch(() => {});

        const fullSession = await AttendanceSession.findByPk(session.id, {
            include: [
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status', 'subjectId', 'instructorId'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
        });

        const payload = await buildSessionPayload(fullSession, req, true);

        return res.status(201).json({
            success: true,
            message: 'Attendance session started',
            qrCode,
            token,
            sessionCode,
            attendanceUrl,
            expiresAt: session.expiresAt,
            session: payload,
        });
    } catch (error) {
        console.error('Error creating attendance session:', error);
        return res.status(500).json({ success: false, message: 'Failed to create attendance session', error: error.message });
    }
};

// GET /api/attendance/session/:token
exports.validateQrSession = async (req, res) => {
    try {
        const { token } = req.params;
        const session = await findSessionByTokenOrId(token);

        if (!session) {
            return res.status(404).json({
                success: false,
                valid: false,
                status: 'INVALID',
                message: 'Invalid or unknown attendance QR code.',
            });
        }

        if (session.status === 'ACTIVE' && new Date() > new Date(session.expiresAt)) {
            session.status = 'EXPIRED';
            session.isActive = false;
            await session.save().catch(() => {});
        }

        const isStaffViewer = Boolean(
            req.user && ['INSTRUCTOR', 'ADMIN', 'COUNSELLOR'].includes(String(req.user.role || '').toUpperCase())
        );

        const payload = await buildSessionPayload(session, req, isStaffViewer);
        const frontendBase = resolveFrontendBaseUrl(req);
        const attendanceUrl = session.qrToken ? `${frontendBase}/attendance/scan/${session.qrToken}` : '';
        const qrCode = attendanceUrl && payload.valid
            ? await QRCode.toDataURL(attendanceUrl, { width: 320, margin: 2, color: { dark: '#001848', light: '#FFFFFF' } })
            : null;

        let statusMessage = 'Attendance session is active.';
        if (payload.status === 'CLOSED') statusMessage = 'Attendance session has been closed.';
        else if (payload.status === 'EXPIRED') statusMessage = 'QR code has expired.';

        let myRecord = null;
        if (req.isEnquiryStudent && req.enquiry?.enquiryId) {
            const rec = await AttendanceRecord.findOne({
                where: { sessionId: session.id, enquiryId: req.enquiry.enquiryId },
            });
            if (rec) {
                myRecord = {
                    id: rec.id,
                    status: rec.status,
                    markedAt: rec.markedAt,
                    markedBy: rec.markedBy,
                };
            }
        }

        return res.status(200).json({
            success: true,
            valid: payload.valid,
            status: payload.status,
            message: statusMessage,
            qrCode,
            attendanceUrl,
            expiresAt: payload.expiresAt,
            session: payload,
            myRecord,
        });
    } catch (error) {
        console.error('Error validating QR session:', error);
        return res.status(500).json({ success: false, message: 'Failed to validate QR session', error: error.message });
    }
};

// POST / PATCH /api/attendance/session/:token/close
exports.closeAttendanceSession = async (req, res) => {
    try {
        const { token } = req.params;
        const userId = req.user?.userId;
        const role = String(req.user?.role || '').toUpperCase();

        const session = await findSessionByTokenOrId(token);
        if (!session) {
            return res.status(404).json({ success: false, message: 'Attendance session not found' });
        }

        const batch = session.batch || (await Batch.findByPk(session.batchId));
        if (
            String(session.instructorId) !== String(userId) &&
            String(batch?.instructorId) !== String(userId) &&
            String(batch?.createdBy) !== String(userId) &&
            role !== 'ADMIN' &&
            role !== 'COUNSELLOR'
        ) {
            return res.status(403).json({ success: false, message: 'Not authorized to close this attendance session' });
        }

        if (session.status !== 'CLOSED') {
            session.status = 'CLOSED';
            session.isActive = false;
            session.closedAt = new Date();
            session.closedBy = userId || null;
            await session.save();
        }

        // Record ABSENT for any enrolled students in this class who did not scan before closing
        const enrolled = await getEnrolledStudentsForBatch(session.batchId);
        const existingRecords = await AttendanceRecord.findAll({
            where: { sessionId: session.id },
            attributes: ['enquiryId'],
        });
        const markedSet = new Set(existingRecords.map((r) => String(r.enquiryId)));
        const absentRows = enrolled
            .filter((stu) => !markedSet.has(String(stu.enquiryId)))
            .map((stu) => ({
                sessionId: session.id,
                batchId: session.batchId,
                subjectId: session.subjectId || batch?.subjectId || null,
                packageId: session.packageId || null,
                enquiryId: stu.enquiryId,
                studentName: stu.name,
                studentEmail: stu.email || null,
                subjectName: session.subject?.name || session.topic || batch?.name || null,
                status: 'ABSENT',
                markedBy: 'session_close',
                sessionDate: session.sessionDate || new Date().toISOString().slice(0, 10),
                markedAt: new Date(),
            }));

        if (absentRows.length > 0) {
            await AttendanceRecord.bulkCreate(absentRows, { ignoreDuplicates: true }).catch(() => {});
        }

        const payload = await buildSessionPayload(session, req, true);
        return res.status(200).json({
            success: true,
            message: 'Attendance session closed',
            session: payload,
        });
    } catch (error) {
        console.error('Error closing attendance session:', error);
        return res.status(500).json({ success: false, message: 'Failed to close attendance session', error: error.message });
    }
};

// GET /api/attendance/instructor/sessions
exports.getInstructorSessions = async (req, res) => {
    try {
        const userId = req.user?.userId;
        const role = String(req.user?.role || '').toUpperCase();
        const { batchId, subjectId, limit = 20 } = req.query;

        const where = {};
        if (batchId) where.batchId = parseInt(batchId, 10);
        if (subjectId) where.subjectId = parseInt(subjectId, 10);
        if (role !== 'ADMIN' && role !== 'COUNSELLOR') {
            const myBatches = await Batch.findAll({
                where: { [Op.or]: [{ instructorId: userId }, { createdBy: userId }] },
                attributes: ['id'],
                raw: true,
            });
            const ids = myBatches.map((b) => b.id);
            if (!batchId) {
                where[Op.or] = [
                    { instructorId: userId },
                    ...(ids.length > 0 ? [{ batchId: { [Op.in]: ids } }] : []),
                ];
            }
        }

        const sessions = await AttendanceSession.findAll({
            where,
            include: [
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status', 'subjectId', 'instructorId'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
            order: [['createdAt', 'DESC'], ['id', 'DESC']],
            limit: Math.min(100, Math.max(1, parseInt(limit, 10) || 20)),
        });

        const formatted = await Promise.all(
            sessions.map(async (sess) => {
                if (sess.status === 'ACTIVE' && new Date() > new Date(sess.expiresAt)) {
                    sess.status = 'EXPIRED';
                    sess.isActive = false;
                    await sess.save().catch(() => {});
                }
                return buildSessionPayload(sess, req, false);
            })
        );

        return res.status(200).json({ success: true, data: formatted });
    } catch (error) {
        console.error('Error fetching instructor sessions:', error);
        return res.status(500).json({ success: false, message: 'Failed to fetch sessions', error: error.message });
    }
};

// POST /api/attendance/instructor/manual-mark
exports.instructorManualMark = async (req, res) => {
    try {
        const { sessionId, token, batchId, subjectId, enquiryId, status = 'PRESENT', notes = '' } = req.body || {};
        const userId = req.user?.userId;
        const role = String(req.user?.role || '').toUpperCase();
        const normalizedStatus = String(status || 'PRESENT').toUpperCase();

        if (!['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].includes(normalizedStatus)) {
            return res.status(400).json({ success: false, message: 'Invalid status' });
        }

        const session = await findSessionByTokenOrId(token || sessionId);
        if (!session) {
            return res.status(404).json({ success: false, message: 'Attendance session not found' });
        }

        const batch = session.batch || (await Batch.findByPk(session.batchId || batchId));
        if (
            String(session.instructorId) !== String(userId) &&
            String(batch?.instructorId) !== String(userId) &&
            role !== 'ADMIN' &&
            role !== 'COUNSELLOR'
        ) {
            return res.status(403).json({ success: false, message: 'Not authorized to mark attendance for this session' });
        }

        const student = await Enquiry.findByPk(parseInt(enquiryId, 10), { attributes: ['id', 'name', 'email'] });
        if (!student) {
            return res.status(404).json({ success: false, message: 'Student not found' });
        }

        let record = await AttendanceRecord.findOne({
            where: { sessionId: session.id, enquiryId: student.id },
        });

        const wasPresent = record && ['PRESENT', 'LATE'].includes(String(record.status).toUpperCase());
        const isNowPresent = ['PRESENT', 'LATE'].includes(normalizedStatus);

        if (!record) {
            record = await AttendanceRecord.create({
                sessionId: session.id,
                batchId: session.batchId,
                subjectId: session.subjectId || subjectId || batch?.subjectId || null,
                enquiryId: student.id,
                studentName: student.name,
                studentEmail: student.email || null,
                subjectName: session.subject?.name || session.topic || batch?.name || null,
                status: normalizedStatus,
                markedBy: 'instructor_manual',
                sessionDate: session.sessionDate || new Date().toISOString().slice(0, 10),
                markedAt: new Date(),
                notes: notes || null,
            });
        } else {
            record.status = normalizedStatus;
            record.markedBy = 'instructor_manual';
            record.correctedBy = userId;
            record.correctedAt = new Date();
            if (notes) record.notes = notes;
            await record.save();
        }

        if (!wasPresent && isNowPresent) {
            await syncLegacyAttendanceDelta(student.id, session.batchId, session.subjectId || batch?.subjectId, userId, 1);
        } else if (wasPresent && !isNowPresent) {
            await syncLegacyAttendanceDelta(student.id, session.batchId, session.subjectId || batch?.subjectId, userId, -1);
        }

        const payload = await buildSessionPayload(session, req, true);
        return res.status(200).json({
            success: true,
            message: `${student.name} marked ${normalizedStatus.toLowerCase()}`,
            session: payload,
        });
    } catch (error) {
        console.error('Error in instructor manual mark:', error);
        return res.status(500).json({ success: false, message: 'Failed to mark attendance', error: error.message });
    }
};

// Generate QR Code Session (Legacy compatibility wrapper -> delegates to createAttendanceSession)
exports.generateQrSession = async (req, res) => {
    return exports.createAttendanceSession(req, res);
};

// Generate Offline QR (Instructor / Admin)
exports.generateOfflineQr = async (req, res) => {
    try {
        const { batchId, latitude, longitude } = req.body;
        const instructorId = req.user.userId;
        const role = req.user.role;

        if (!batchId || !latitude || !longitude) {
            return res.status(400).json({ success: false, message: 'batchId, latitude, and longitude are required' });
        }

        const centerLatitude = Number(latitude);
        const centerLongitude = Number(longitude);
        if (!Number.isFinite(centerLatitude) || !Number.isFinite(centerLongitude) ||
            centerLatitude < -90 || centerLatitude > 90 || centerLongitude < -180 || centerLongitude > 180) {
            return res.status(400).json({ success: false, message: 'latitude and longitude must be valid coordinates' });
        }

        const batch = await Batch.findByPk(batchId);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Batch not found' });
        }

        if (String(batch.instructorId) !== String(instructorId) && String(batch.createdBy) !== String(instructorId) && role !== 'ADMIN' && role !== 'COUNSELLOR') {
            return res.status(403).json({ success: false, message: 'Not authorized for this batch' });
        }

        const offlineQrId = crypto.randomBytes(16).toString('hex');
        const qrData = {
            batchId,
            offlineQrId,
            type: 'offline',
            locationName: OFFLINE_ATTENDANCE_LOCATION_NAME,
            radiusMeters: OFFLINE_ATTENDANCE_RADIUS_METERS
        };

        const qrCode = await QRCode.toDataURL(JSON.stringify(qrData));

        batch.latitude = centerLatitude;
        batch.longitude = centerLongitude;
        batch.offlineQr = JSON.stringify(qrData);
        await batch.save();

        res.status(200).json({
            success: true,
            message: 'Offline QR generated and location set',
            data: {
                qrCode,
                latitude: centerLatitude,
                longitude: centerLongitude,
                locationName: OFFLINE_ATTENDANCE_LOCATION_NAME,
                radiusMeters: OFFLINE_ATTENDANCE_RADIUS_METERS
            }
        });
    } catch (error) {
        console.error('Error generating offline QR:', error);
        res.status(500).json({ success: false, message: 'Failed to generate offline QR', error: error.message });
    }
};

// ============================================================================
// STUDENT: MARK ATTENDANCE (QR SCAN / TOKEN / CODE) & ATTENDANCE HISTORY
// ============================================================================

// POST /api/attendance/mark
exports.markAttendance = async (req, res) => {
    try {
        const rawInput =
            req.body?.token ||
            req.body?.qrToken ||
            req.body?.sessionCode ||
            req.body?.code ||
            req.body?.qrSessionId;
        const {
            latitude,
            longitude,
            locationAccuracy,
            locationAddress,
            studentIdentifier,
            studentName: bodyStudentName,
            studentId: bodyStudentId,
            markedBy,
        } = req.body || {};
        const enquiryId = req.enquiry?.enquiryId;
        const enteredIdentifier = String(studentIdentifier || bodyStudentName || bodyStudentId || '').trim();
        const loc = normalizeLocationPayload({ latitude, longitude, locationAccuracy, locationAddress });

        if (!enquiryId) {
            return res.status(401).json({
                success: false,
                message: 'Please log in with your student or intern account to mark attendance.',
            });
        }

        if (!rawInput) {
            return res.status(400).json({ success: false, message: 'Attendance QR token is required.' });
        }

        const parsed = extractAttendanceToken(rawInput);
        const lookupToken = parsed.token || parsed.code || String(rawInput).trim();

        // 1. Try new AttendanceSession table first (supports UUID qrToken & sessionCode)
        const session = await findSessionByTokenOrId(lookupToken);

        if (session) {
            if (session.status === 'CLOSED' || session.isActive === false) {
                return res.status(400).json({
                    success: false,
                    message: 'Attendance session has been closed.',
                });
            }

            if (session.status === 'EXPIRED' || new Date() > new Date(session.expiresAt)) {
                if (session.status === 'ACTIVE') {
                    session.status = 'EXPIRED';
                    session.isActive = false;
                    await session.save().catch(() => {});
                }
                return res.status(400).json({
                    success: false,
                    message: 'QR code has expired.',
                });
            }

            if (session.status !== 'ACTIVE') {
                return res.status(400).json({
                    success: false,
                    message: 'Attendance session is not active.',
                });
            }

            const student = await Enquiry.findByPk(enquiryId, {
                include: [
                    { model: Batch, as: 'batch', where: { id: session.batchId }, required: false },
                    { model: Batch, as: 'enrolledBatches', where: { id: session.batchId }, required: false, through: { attributes: [] } },
                ],
            });

            if (!student) {
                return res.status(404).json({ success: false, message: 'Student account not found.' });
            }

            if (enteredIdentifier && !doesStudentIdentifierMatch(student, enteredIdentifier)) {
                return res.status(403).json({
                    success: false,
                    message: `Entered Name / Student ID ("${enteredIdentifier}") does not match your logged-in account (${student.name}, ID #${student.id}).`,
                });
            }

            const isEnrolled =
                String(student.batchId) === String(session.batchId) ||
                (student.batch && String(student.batch.id) === String(session.batchId)) ||
                (student.enrolledBatches && student.enrolledBatches.some((b) => String(b.id) === String(session.batchId)));

            if (!isEnrolled) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not enrolled in this class.',
                });
            }

            const candStatus = String(student.candidateStatus || '').toLowerCase();
            const isEligible =
                ['class', 'class qualified', 'class list', 'enrolled', 'in class'].includes(candStatus) ||
                Boolean(student.isUnpaidIntern);
            if (!isEligible) {
                return res.status(403).json({
                    success: false,
                    message: 'Attendance is available only for enrolled classroom students or interns.',
                });
            }

            const existingRecord = await AttendanceRecord.findOne({
                where: { sessionId: session.id, enquiryId },
            });

            const subjectName = session.subject?.name || session.topic || session.batch?.name || 'Class Session';
            const batchName = session.batch?.name || session.batch?.code || `Batch #${session.batchId}`;

            if (existingRecord && ['PRESENT', 'LATE'].includes(String(existingRecord.status).toUpperCase())) {
                const summary = await buildStudentQuickSummary(
                    enquiryId,
                    session.batchId,
                    session.subjectId || session.batch?.subjectId || null
                );
                return res.status(200).json({
                    success: true,
                    alreadyMarked: true,
                    message: 'Your attendance is already marked.',
                    data: {
                        record: existingRecord,
                        batchName,
                        subjectName,
                        markedAt: existingRecord.markedAt,
                        location: {
                            latitude: existingRecord.latitude ?? loc.latitude,
                            longitude: existingRecord.longitude ?? loc.longitude,
                            locationAccuracy: existingRecord.locationAccuracy ?? loc.locationAccuracy,
                            locationAddress: existingRecord.locationAddress || loc.locationAddress,
                        },
                        summary,
                    },
                });
            }

            let record;
            try {
                if (existingRecord) {
                    existingRecord.status = 'PRESENT';
                    existingRecord.markedBy = markedBy || 'qr_scan';
                    existingRecord.markedAt = new Date();
                    if (loc.latitude !== null) existingRecord.latitude = loc.latitude;
                    if (loc.longitude !== null) existingRecord.longitude = loc.longitude;
                    if (loc.locationAccuracy !== null) existingRecord.locationAccuracy = loc.locationAccuracy;
                    if (loc.locationAddress) existingRecord.locationAddress = loc.locationAddress;
                    if (enteredIdentifier) existingRecord.studentIdentifierInput = enteredIdentifier;
                    record = await existingRecord.save();
                } else {
                    record = await AttendanceRecord.create({
                        sessionId: session.id,
                        batchId: session.batchId,
                        subjectId: session.subjectId || session.batch?.subjectId || null,
                        packageId: session.packageId || null,
                        enquiryId,
                        studentName: student.name,
                        studentEmail: student.email || null,
                        subjectName,
                        status: 'PRESENT',
                        markedBy: markedBy || 'qr_scan',
                        sessionDate: session.sessionDate || new Date().toISOString().slice(0, 10),
                        markedAt: new Date(),
                        latitude: loc.latitude,
                        longitude: loc.longitude,
                        locationAccuracy: loc.locationAccuracy,
                        locationAddress: loc.locationAddress,
                        studentIdentifierInput: enteredIdentifier || student.name,
                    });
                }
            } catch (createErr) {
                if (createErr.name === 'SequelizeUniqueConstraintError' || createErr?.original?.code === '23505') {
                    const summary = await buildStudentQuickSummary(
                        enquiryId,
                        session.batchId,
                        session.subjectId || session.batch?.subjectId || null
                    );
                    return res.status(200).json({
                        success: true,
                        alreadyMarked: true,
                        message: 'Your attendance is already marked.',
                        data: { batchName, subjectName, summary },
                    });
                }
                throw createErr;
            }

            await syncLegacyAttendanceDelta(
                enquiryId,
                session.batchId,
                session.subjectId || session.batch?.subjectId,
                session.instructorId || session.batch?.instructorId,
                1
            );

            const summary = await buildStudentQuickSummary(
                enquiryId,
                session.batchId,
                session.subjectId || session.batch?.subjectId || null
            );

            return res.status(200).json({
                success: true,
                alreadyMarked: false,
                message: 'Attendance marked successfully!',
                data: {
                    record,
                    sessionId: session.id,
                    batchId: session.batchId,
                    subjectId: session.subjectId,
                    batchName,
                    subjectName,
                    markedAt: record.markedAt,
                    location: {
                        latitude: record.latitude,
                        longitude: record.longitude,
                        locationAccuracy: record.locationAccuracy,
                        locationAddress: record.locationAddress,
                    },
                    summary,
                },
            });
        }

        // 2. Fallback: Legacy Batch.offlineQr / Batch.sessionQr support
        const batches = await Batch.findAll({
            where: {
                [Op.or]: [
                    { sessionQr: { [Op.like]: `%${lookupToken}%` } },
                    { offlineQr: { [Op.like]: `%${lookupToken}%` } },
                ],
            },
        });

        if (batches.length === 0) {
            return res.status(404).json({ success: false, message: 'Invalid or expired QR session.' });
        }

        const batch = batches[0];
        let sessionData;
        let isOfflineMode = false;
        try {
            if (batch.offlineQr && batch.offlineQr.includes(lookupToken)) {
                sessionData = JSON.parse(batch.offlineQr);
                isOfflineMode = true;
            } else {
                sessionData = JSON.parse(batch.sessionQr);
            }
        } catch (e) {
            return res.status(500).json({ success: false, message: 'Failed to parse session data' });
        }

        if (!isOfflineMode) {
            if (sessionData.qrSessionId !== lookupToken) {
                return res.status(400).json({ success: false, message: 'Invalid QR session data' });
            }
            if (new Date() > new Date(batch.sessionEndDate)) {
                return res.status(400).json({ success: false, message: 'QR code has expired.' });
            }
        } else if (sessionData.offlineQrId !== lookupToken) {
            return res.status(400).json({ success: false, message: 'Invalid Offline QR session data' });
        }

        const student = await Enquiry.findByPk(enquiryId, {
            include: [
                { model: Batch, as: 'batch', where: { id: batch.id }, required: false },
                { model: Batch, as: 'enrolledBatches', where: { id: batch.id }, required: false, through: { attributes: [] } },
            ],
        });

        if (!student) {
            return res.status(404).json({ success: false, message: 'Student account not found' });
        }

        if (!['class', 'class qualified'].includes(String(student.candidateStatus || '').toLowerCase()) && !student.isUnpaidIntern) {
            return res.status(403).json({ success: false, message: 'Attendance is available only after classroom eligibility is approved.' });
        }

        const isEnrolled =
            (student.batch && String(student.batch.id) === String(batch.id)) ||
            (student.enrolledBatches && student.enrolledBatches.some((b) => String(b.id) === String(batch.id)));

        if (!isEnrolled) {
            return res.status(403).json({ success: false, message: 'You are not enrolled in this class.' });
        }

        const batchStudent = await BatchStudent.findOne({ where: { batchId: batch.id, enquiryId } });
        const studentMode = batchStudent ? batchStudent.mode : 'online';

        if (isOfflineMode) {
            if (studentMode !== 'offline') {
                return res.status(403).json({ success: false, message: 'You are not registered for offline classes.' });
            }
            const studentLatitude = Number(latitude);
            const studentLongitude = Number(longitude);
            if (!Number.isFinite(studentLatitude) || !Number.isFinite(studentLongitude) ||
                studentLatitude < -90 || studentLatitude > 90 || studentLongitude < -180 || studentLongitude > 180) {
                return res.status(400).json({ success: false, message: 'Location (latitude, longitude) is required for offline attendance.' });
            }
            if (!Number.isFinite(Number(batch.latitude)) || !Number.isFinite(Number(batch.longitude))) {
                return res.status(409).json({ success: false, message: 'Offline attendance location has not been configured for this batch.' });
            }
            const distance = getDistanceFromLatLonInM(studentLatitude, studentLongitude, batch.latitude, batch.longitude);
            if (distance > OFFLINE_ATTENDANCE_RADIUS_METERS) {
                return res.status(403).json({
                    success: false,
                    message: `You are not within the attendance location (${Math.round(distance)} meters away; maximum allowed is ${OFFLINE_ATTENDANCE_RADIUS_METERS} meters).`,
                });
            }
        } else if (studentMode !== 'online') {
            return res.status(403).json({ success: false, message: 'You are registered for offline classes. Please scan the center QR code.' });
        }

        let attendance = await Attendance.findOne({
            where: {
                batchId: batch.id,
                subjectId: sessionData.subjectId || batch.subjectId,
                enquiryId,
            },
        });

        if (!attendance) {
            attendance = await Attendance.create({
                batchId: batch.id,
                subjectId: sessionData.subjectId || batch.subjectId,
                enquiryId,
                instructorId: sessionData.instructorId || batch.instructorId,
                attendanceCount: 0,
            });
        }

        const nowLocal = new Date().toDateString();
        const lastUpdatedLocal = attendance.updatedAt ? new Date(attendance.updatedAt).toDateString() : null;

        if (attendance.attendanceCount > 0 && lastUpdatedLocal === nowLocal) {
            return res.status(200).json({
                success: true,
                alreadyMarked: true,
                message: 'Your attendance is already marked.',
            });
        }

        attendance.attendanceCount += 1;
        await attendance.save();

        return res.status(200).json({
            success: true,
            alreadyMarked: false,
            message: 'Attendance marked successfully!',
            data: { attendanceCount: attendance.attendanceCount },
        });
    } catch (error) {
        console.error('Error marking attendance:', error);
        return res.status(500).json({ success: false, message: 'Unable to mark attendance.', error: error.message });
    }
};

// Get Instructor Attendance Summary (existing endpoint preserved)
exports.getInstructorAttendanceSummary = async (req, res) => {
    try {
        const { batchId, subjectId } = req.query;

        if (!batchId) {
            return res.status(400).json({ success: false, message: 'batchId is required' });
        }

        const allStudents = await getEnrolledStudentsForBatch(parseInt(batchId, 10));
        const whereClause = { batchId };
        if (subjectId) whereClause.subjectId = subjectId;

        const [records, legacyAttendances] = await Promise.all([
            AttendanceRecord.findAll({ where: whereClause }),
            Attendance.findAll({ where: whereClause }),
        ]);

        const countMap = {};
        if (records.length > 0) {
            records.forEach((r) => {
                if (['PRESENT', 'LATE'].includes(String(r.status).toUpperCase())) {
                    countMap[r.enquiryId] = (countMap[r.enquiryId] || 0) + 1;
                }
            });
        } else {
            legacyAttendances.forEach((a) => {
                countMap[a.enquiryId] = (countMap[a.enquiryId] || 0) + (a.attendanceCount || 0);
            });
        }

        const summary = allStudents.map((student) => ({
            enquiryId: student.enquiryId,
            name: student.name,
            email: student.email,
            phone: student.phone,
            attendanceCount: countMap[student.enquiryId] || 0,
        }));

        return res.status(200).json({ success: true, data: summary });
    } catch (error) {
        console.error('Error fetching attendance summary:', error);
        return res.status(500).json({ success: false, message: 'Failed to fetch attendance summary', error: error.message });
    }
};

// GET /api/attendance/student & GET /api/attendance/student/history
exports.getStudentAttendance = async (req, res) => {
    try {
        const enquiryId = req.enquiry?.enquiryId;
        if (!enquiryId) {
            return res.status(401).json({ success: false, message: 'Student authentication required' });
        }

        const { batchId, subjectId } = req.query;
        const student = await Enquiry.findByPk(enquiryId, {
            include: [
                {
                    model: Batch,
                    as: 'batch',
                    include: [
                        { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                        { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
                    ],
                },
                {
                    model: Batch,
                    as: 'enrolledBatches',
                    include: [
                        { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                        { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
                    ],
                    through: { attributes: [] },
                },
                {
                    model: Package,
                    as: 'package',
                    attributes: ['id', 'name', 'image'],
                    include: [{ model: Subject, as: 'subjects', attributes: ['id', 'name', 'code'], through: { attributes: [] } }],
                },
            ],
        });

        const whereClause = { enquiryId };
        if (batchId) whereClause.batchId = parseInt(batchId, 10);
        if (subjectId) whereClause.subjectId = parseInt(subjectId, 10);

        const [records, legacyAttendances] = await Promise.all([
            AttendanceRecord.findAll({
                where: whereClause,
                include: [
                    { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                    { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status'] },
                    {
                        model: AttendanceSession,
                        as: 'session',
                        attributes: ['id', 'qrToken', 'sessionCode', 'topic', 'status', 'sessionDate', 'startedAt', 'expiresAt'],
                        include: [{ model: User, as: 'instructor', attributes: ['id', 'name'] }],
                    },
                ],
                order: [['sessionDate', 'DESC'], ['markedAt', 'DESC'], ['id', 'DESC']],
            }),
            Attendance.findAll({
                where: whereClause,
                include: [
                    { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                    { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status'] },
                ],
            }),
        ]);

        const enrolledBatchMap = new Map();
        if (student?.batch) enrolledBatchMap.set(student.batch.id, student.batch);
        if (Array.isArray(student?.enrolledBatches)) {
            student.enrolledBatches.forEach((b) => enrolledBatchMap.set(b.id, b));
        }
        const enrolledBatches = Array.from(enrolledBatchMap.values());
        const enrolledBatchIds = enrolledBatches.map((b) => b.id);

        const allSessions = enrolledBatchIds.length > 0
            ? await AttendanceSession.findAll({
                  where: { batchId: { [Op.in]: enrolledBatchIds } },
                  include: [
                      { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                      { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'status'] },
                  ],
                  order: [['createdAt', 'DESC']],
              })
            : [];

        const formattedHistory = records.map((r) => ({
            id: r.id,
            sessionId: r.sessionId,
            batchId: r.batchId,
            batchName: r.batch?.name || `Batch #${r.batchId}`,
            batchCode: r.batch?.code || '',
            subjectId: r.subjectId,
            subjectName: r.subject?.name || r.subjectName || r.session?.topic || 'Class Session',
            subjectCode: r.subject?.code || '',
            topic: r.session?.topic || r.subject?.name || '',
            instructorName: r.session?.instructor?.name || '',
            status: String(r.status || 'PRESENT').toUpperCase(),
            markedBy: r.markedBy || 'qr_scan',
            sessionDate: r.sessionDate,
            markedAt: r.markedAt,
            correctedAt: r.correctedAt || null,
            notes: r.notes || '',
            latitude: r.latitude ?? null,
            longitude: r.longitude ?? null,
            locationAccuracy: r.locationAccuracy ?? null,
            locationAddress: r.locationAddress || null,
            studentIdentifierInput: r.studentIdentifierInput || null,
        }));

        const presentCount = formattedHistory.filter((r) => r.status === 'PRESENT').length;
        const lateCount = formattedHistory.filter((r) => r.status === 'LATE').length;
        const excusedCount = formattedHistory.filter((r) => r.status === 'EXCUSED').length;
        const absentCount = formattedHistory.filter((r) => r.status === 'ABSENT').length;
        const attended = presentCount + lateCount;
        const totalSessions = Math.max(allSessions.length, formattedHistory.length);
        const percentage = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;

        // Build package/subject breakdown compatible with NAcademyPortal UI
        const pkgName = student?.package?.name || (enrolledBatches[0]?.name ? `${enrolledBatches[0].name} Program` : 'Enrolled Courses');
        const pkgId = student?.package?.id ? `pkg:${student.package.id}` : 'pkg:default';
        const subjectMap = new Map();

        const addSubjectBucket = (b, sId, sName, sCode) => {
            const key = `${b?.id || 'nb'}:${sId || sName}`;
            if (!subjectMap.has(key)) {
                subjectMap.set(key, {
                    key,
                    batchId: b?.id || null,
                    batchName: b?.name || '',
                    batchCode: b?.code || '',
                    subjectId: sId || null,
                    subjectName: sName || b?.name || 'General Subject',
                    subjectCode: sCode || '',
                    instructorName: b?.instructor?.name || '',
                    attended: 0,
                    total: 0,
                    percentage: 0,
                    hasActiveQr: false,
                    recentRecords: [],
                });
            }
            return subjectMap.get(key);
        };

        for (const b of enrolledBatches) {
            addSubjectBucket(b, b.subject?.id || b.subjectId, b.subject?.name || b.name, b.subject?.code || '');
        }
        if (Array.isArray(student?.package?.subjects)) {
            for (const sub of student.package.subjects) {
                const already = Array.from(subjectMap.values()).some((x) => String(x.subjectId) === String(sub.id));
                if (!already) addSubjectBucket(null, sub.id, sub.name, sub.code);
            }
        }

        const now = new Date();
        for (const sess of allSessions) {
            const bucket = Array.from(subjectMap.values()).find(
                (x) =>
                    (x.batchId && String(x.batchId) === String(sess.batchId) && (!x.subjectId || !sess.subjectId || String(x.subjectId) === String(sess.subjectId))) ||
                    (sess.subjectId && String(x.subjectId) === String(sess.subjectId))
            ) || addSubjectBucket(sess.batch, sess.subjectId, sess.subject?.name || sess.topic, sess.subject?.code || '');
            bucket.total += 1;
            if (sess.status === 'ACTIVE' && new Date(sess.expiresAt) > now) {
                bucket.hasActiveQr = true;
            }
        }

        for (const rec of formattedHistory) {
            const bucket = Array.from(subjectMap.values()).find(
                (x) =>
                    (x.batchId && String(x.batchId) === String(rec.batchId) && (!x.subjectId || !rec.subjectId || String(x.subjectId) === String(rec.subjectId))) ||
                    (rec.subjectId && String(x.subjectId) === String(rec.subjectId))
            ) || addSubjectBucket({ id: rec.batchId, name: rec.batchName, code: rec.batchCode }, rec.subjectId, rec.subjectName, rec.subjectCode);

            if (['PRESENT', 'LATE'].includes(rec.status)) {
                bucket.attended += 1;
            }
            bucket.recentRecords.push({
                id: rec.id,
                status: rec.status.toLowerCase(),
                date: rec.sessionDate || rec.markedAt,
                markedBy: rec.markedBy,
            });
        }

        const subjectsList = Array.from(subjectMap.values()).map((s) => {
            const tot = Math.max(s.total, s.recentRecords.length);
            return {
                ...s,
                total: tot,
                percentage: tot > 0 ? Math.round((s.attended / tot) * 100) : 0,
                recentRecords: s.recentRecords.slice(0, 12),
            };
        });

        const hasActiveBatch = enrolledBatches.some((b) => {
            const st = String(b.status || '').toLowerCase();
            return st !== 'completed' && st !== 'closed';
        });

        return res.status(200).json({
            success: true,
            data: legacyAttendances,
            history: formattedHistory,
            records: formattedHistory,
            overall: {
                attended,
                total: totalSessions,
                present: presentCount,
                late: lateCount,
                absent: absentCount,
                excused: excusedCount,
                percentage,
            },
            packages: [
                {
                    id: pkgId,
                    name: pkgName,
                    code: student?.package?.code || '',
                    section: hasActiveBatch || enrolledBatches.length === 0 ? 'present' : 'previous',
                    attended,
                    total: totalSessions,
                    percentage,
                    subjects: subjectsList,
                },
            ],
        });
    } catch (error) {
        console.error('Error fetching student attendance:', error);
        return res.status(500).json({ success: false, message: 'Failed to fetch student attendance', error: error.message });
    }
};

// ============================================================================
// ADMIN: CLASS-WISE, STUDENT-WISE, MANUAL CORRECTION + AUDIT LOGS, EXCEL EXPORT
// ============================================================================

function buildAdminRecordFilters(query = {}) {
    const { batchId, subjectId, enquiryId, sessionId, status, dateFrom, dateTo } = query;
    const where = {};
    if (batchId) where.batchId = parseInt(batchId, 10);
    if (subjectId) where.subjectId = parseInt(subjectId, 10);
    if (enquiryId) where.enquiryId = parseInt(enquiryId, 10);
    if (sessionId) where.sessionId = parseInt(sessionId, 10);
    if (status) where.status = String(status).toUpperCase();
    if (dateFrom || dateTo) {
        where.sessionDate = {};
        if (dateFrom) where.sessionDate[Op.gte] = dateFrom;
        if (dateTo) where.sessionDate[Op.lte] = dateTo;
    }
    return where;
}

async function computeAdminAttendanceDatasets(query = {}) {
    const { batchId, subjectId, enquiryId, dateFrom, dateTo, search } = query;
    const recWhere = buildAdminRecordFilters(query);

    const batchWhere = {};
    if (batchId) batchWhere.id = parseInt(batchId, 10);
    if (subjectId) batchWhere.subjectId = parseInt(subjectId, 10);

    const sessWhere = {};
    if (batchId) sessWhere.batchId = parseInt(batchId, 10);
    if (subjectId) sessWhere.subjectId = parseInt(subjectId, 10);
    if (dateFrom || dateTo) {
        sessWhere.sessionDate = {};
        if (dateFrom) sessWhere.sessionDate[Op.gte] = dateFrom;
        if (dateTo) sessWhere.sessionDate[Op.lte] = dateTo;
    }

    const [batches, sessions, records, subjects] = await Promise.all([
        Batch.findAll({
            where: batchWhere,
            include: [
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name', 'email'] },
            ],
            order: [['id', 'DESC']],
        }),
        AttendanceSession.findAll({
            where: sessWhere,
            include: [
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: User, as: 'instructor', attributes: ['id', 'name'] },
            ],
            order: [['sessionDate', 'DESC'], ['id', 'DESC']],
        }),
        AttendanceRecord.findAll({
            where: recWhere,
            include: [
                { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'phone', 'isUnpaidIntern'] },
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: AttendanceSession, as: 'session', attributes: ['id', 'qrToken', 'sessionCode', 'topic', 'sessionDate', 'status'] },
            ],
            order: [['sessionDate', 'DESC'], ['markedAt', 'DESC'], ['id', 'DESC']],
        }),
        Subject.findAll({ attributes: ['id', 'name', 'code'], order: [['name', 'ASC']] }),
    ]);

    const classWise = await Promise.all(
        batches.map(async (b) => {
            const enrolled = await getEnrolledStudentsForBatch(b.id);
            const bSessions = sessions.filter((s) => Number(s.batchId) === Number(b.id));
            const bRecords = records.filter((r) => Number(r.batchId) === Number(b.id));
            const presentCount = bRecords.filter((r) => String(r.status).toUpperCase() === 'PRESENT').length;
            const lateCount = bRecords.filter((r) => String(r.status).toUpperCase() === 'LATE').length;
            const absentCount = bRecords.filter((r) => String(r.status).toUpperCase() === 'ABSENT').length;
            const excusedCount = bRecords.filter((r) => String(r.status).toUpperCase() === 'EXCUSED').length;
            const attendedCount = presentCount + lateCount;
            const denominator = Math.max(bRecords.length, bSessions.length * Math.max(enrolled.length, 1));
            const pct = denominator > 0 ? Math.min(100, Math.round((attendedCount / denominator) * 100)) : 0;

            return {
                batchId: b.id,
                batchName: b.name,
                batchCode: b.code,
                status: b.status,
                subjectId: b.subjectId,
                subjectName: b.subject?.name || 'General',
                instructorName: b.instructor?.name || 'Unassigned',
                enrolledCount: enrolled.length,
                sessionsCount: bSessions.length,
                recordsCount: bRecords.length,
                presentCount,
                lateCount,
                absentCount,
                excusedCount,
                attendancePercentage: pct,
                lastSessionDate: bSessions[0]?.sessionDate || null,
            };
        })
    );

    // Student-wise aggregation across filtered batches/records
    const studentMap = new Map();
    for (const b of batches) {
        const enrolled = await getEnrolledStudentsForBatch(b.id);
        const bSessionsCount = sessions.filter((s) => Number(s.batchId) === Number(b.id)).length;
        for (const stu of enrolled) {
            if (enquiryId && Number(stu.enquiryId) !== Number(enquiryId)) continue;
            const existing = studentMap.get(stu.enquiryId) || {
                enquiryId: stu.enquiryId,
                name: stu.name,
                email: stu.email || '',
                phone: stu.phone || '',
                learnerType: stu.learnerType,
                batches: [],
                totalSessions: 0,
                presentCount: 0,
                lateCount: 0,
                absentCount: 0,
                excusedCount: 0,
                lastMarkedAt: null,
            };
            if (!existing.batches.some((x) => Number(x.batchId) === Number(b.id))) {
                existing.batches.push({ batchId: b.id, batchName: b.name, batchCode: b.code });
                existing.totalSessions += bSessionsCount;
            }
            studentMap.set(stu.enquiryId, existing);
        }
    }

    for (const rec of records) {
        const stu = studentMap.get(rec.enquiryId) || {
            enquiryId: rec.enquiryId,
            name: rec.enquiry?.name || rec.studentName || `Student #${rec.enquiryId}`,
            email: rec.enquiry?.email || rec.studentEmail || '',
            phone: rec.enquiry?.phone || '',
            learnerType: rec.enquiry?.isUnpaidIntern ? 'unpaid-intern' : 'student',
            batches: rec.batch ? [{ batchId: rec.batch.id, batchName: rec.batch.name, batchCode: rec.batch.code }] : [],
            totalSessions: 0,
            presentCount: 0,
            lateCount: 0,
            absentCount: 0,
            excusedCount: 0,
            lastMarkedAt: null,
        };
        const st = String(rec.status || 'PRESENT').toUpperCase();
        if (st === 'PRESENT') stu.presentCount += 1;
        else if (st === 'LATE') stu.lateCount += 1;
        else if (st === 'ABSENT') stu.absentCount += 1;
        else if (st === 'EXCUSED') stu.excusedCount += 1;

        if (!stu.lastMarkedAt || (rec.markedAt && new Date(rec.markedAt) > new Date(stu.lastMarkedAt))) {
            stu.lastMarkedAt = rec.markedAt;
        }
        studentMap.set(rec.enquiryId, stu);
    }

    const searchLower = String(search || '').trim().toLowerCase();
    const studentWise = Array.from(studentMap.values())
        .filter((s) => {
            if (!searchLower) return true;
            return (
                String(s.name || '').toLowerCase().includes(searchLower) ||
                String(s.email || '').toLowerCase().includes(searchLower) ||
                String(s.phone || '').toLowerCase().includes(searchLower) ||
                String(s.enquiryId).includes(searchLower)
            );
        })
        .map((s) => {
            const attended = s.presentCount + s.lateCount;
            const recordedTotal = s.presentCount + s.lateCount + s.absentCount + s.excusedCount;
            const denom = Math.max(s.totalSessions, recordedTotal);
            return {
                ...s,
                batchNames: s.batches.map((b) => b.batchName || b.batchCode).join(', '),
                attendedCount: attended,
                totalSessions: denom,
                attendancePercentage: denom > 0 ? Math.min(100, Math.round((attended / denom) * 100)) : 0,
            };
        });

    const formattedRecords = records.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        sessionCode: r.session?.sessionCode || '',
        topic: r.session?.topic || r.subjectName || '',
        batchId: r.batchId,
        batchName: r.batch?.name || `Batch #${r.batchId}`,
        batchCode: r.batch?.code || '',
        subjectId: r.subjectId,
        subjectName: r.subject?.name || r.subjectName || '',
        enquiryId: r.enquiryId,
        studentName: r.enquiry?.name || r.studentName || `Student #${r.enquiryId}`,
        studentEmail: r.enquiry?.email || r.studentEmail || '',
        studentPhone: r.enquiry?.phone || '',
        status: String(r.status || 'PRESENT').toUpperCase(),
        markedBy: r.markedBy || 'qr_scan',
        sessionDate: r.sessionDate,
        markedAt: r.markedAt,
        correctedBy: r.correctedBy || null,
        correctedAt: r.correctedAt || null,
        notes: r.notes || '',
        latitude: r.latitude ?? null,
        longitude: r.longitude ?? null,
        locationAccuracy: r.locationAccuracy ?? null,
        locationAddress: r.locationAddress || null,
        studentIdentifierInput: r.studentIdentifierInput || null,
    }));

    return {
        batches,
        subjects,
        sessions: sessions.map((s) => ({
            id: s.id,
            batchId: s.batchId,
            batchName: s.batch?.name || '',
            batchCode: s.batch?.code || '',
            subjectId: s.subjectId,
            subjectName: s.subject?.name || s.topic || '',
            instructorName: s.instructor?.name || '',
            sessionCode: s.sessionCode,
            qrToken: s.qrToken,
            topic: s.topic,
            status: s.status,
            sessionDate: s.sessionDate,
            startedAt: s.startedAt,
            expiresAt: s.expiresAt,
        })),
        classWise,
        studentWise,
        records: formattedRecords,
    };
}

// GET /api/attendance/admin/class-wise
exports.getAdminClassWiseAttendance = async (req, res) => {
    try {
        const data = await computeAdminAttendanceDatasets(req.query);
        return res.status(200).json({
            success: true,
            data: data.classWise,
            sessions: data.sessions,
            subjects: data.subjects,
        });
    } catch (error) {
        console.error('Error fetching admin class-wise attendance:', error);
        return res.status(500).json({ success: false, message: 'Failed to load class-wise attendance', error: error.message });
    }
};

// GET /api/attendance/admin/student-wise
exports.getAdminStudentWiseAttendance = async (req, res) => {
    try {
        const data = await computeAdminAttendanceDatasets(req.query);
        return res.status(200).json({
            success: true,
            data: data.studentWise,
            batches: data.batches.map((b) => ({ id: b.id, name: b.name, code: b.code })),
            subjects: data.subjects,
        });
    } catch (error) {
        console.error('Error fetching admin student-wise attendance:', error);
        return res.status(500).json({ success: false, message: 'Failed to load student-wise attendance', error: error.message });
    }
};

// GET /api/attendance/admin/records
exports.getAdminAttendanceRecords = async (req, res) => {
    try {
        const data = await computeAdminAttendanceDatasets(req.query);
        return res.status(200).json({
            success: true,
            data: data.records,
            sessions: data.sessions,
            students: data.studentWise.map((s) => ({
                enquiryId: s.enquiryId,
                name: s.name,
                email: s.email,
                batches: s.batches,
            })),
        });
    } catch (error) {
        console.error('Error fetching admin attendance records:', error);
        return res.status(500).json({ success: false, message: 'Failed to load attendance records', error: error.message });
    }
};

// POST /api/attendance/admin/correct  &  PATCH /api/attendance/admin/records/:recordId
exports.adminCorrectAttendance = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const paramRecordId = req.params?.recordId ? parseInt(req.params.recordId, 10) : null;
        const {
            recordId,
            sessionId,
            enquiryId,
            batchId,
            subjectId,
            status,
            newStatus,
            reason,
            notes,
        } = req.body || {};

        const targetStatus = String(newStatus || status || '').toUpperCase().trim();
        if (!['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].includes(targetStatus)) {
            await t.rollback();
            return res.status(400).json({ success: false, message: 'Status must be PRESENT, ABSENT, LATE, or EXCUSED' });
        }

        const cleanReason = String(reason || notes || '').trim();
        if (!cleanReason) {
            await t.rollback();
            return res.status(400).json({ success: false, message: 'A reason is required for manual attendance correction (audit log).' });
        }

        const adminId = req.user?.userId || null;
        const adminName = req.user?.name || 'Admin';
        const adminRole = req.user?.role || 'ADMIN';

        const effectiveRecordId = paramRecordId || (recordId ? parseInt(recordId, 10) : null);
        let record = effectiveRecordId
            ? await AttendanceRecord.findByPk(effectiveRecordId, { transaction: t })
            : null;

        if (!record && sessionId && enquiryId) {
            record = await AttendanceRecord.findOne({
                where: { sessionId: parseInt(sessionId, 10), enquiryId: parseInt(enquiryId, 10) },
                transaction: t,
            });
        }

        let previousStatus = 'NONE';
        let resolvedBatchId = record?.batchId || (batchId ? parseInt(batchId, 10) : null);
        let resolvedSubjectId = record?.subjectId || (subjectId ? parseInt(subjectId, 10) : null);
        let resolvedEnquiryId = record?.enquiryId || (enquiryId ? parseInt(enquiryId, 10) : null);
        let resolvedSessionId = record?.sessionId || (sessionId ? parseInt(sessionId, 10) : null);

        if (record) {
            previousStatus = String(record.status || 'NONE').toUpperCase();
            record.status = targetStatus;
            record.markedBy = 'admin_correction';
            record.correctedBy = adminId;
            record.correctedAt = new Date();
            record.notes = cleanReason;
            await record.save({ transaction: t });
        } else {
            if (!resolvedSessionId && !resolvedBatchId) {
                await t.rollback();
                return res.status(400).json({ success: false, message: 'recordId or (sessionId + enquiryId) is required' });
            }
            if (!resolvedEnquiryId) {
                await t.rollback();
                return res.status(400).json({ success: false, message: 'enquiryId (student ID) is required' });
            }

            let session = resolvedSessionId
                ? await AttendanceSession.findByPk(resolvedSessionId, { transaction: t })
                : null;

            if (!session && resolvedBatchId) {
                // Create an admin manual session for this date so the record belongs to a valid session
                session = await AttendanceSession.create(
                    {
                        batchId: resolvedBatchId,
                        subjectId: resolvedSubjectId || null,
                        instructorId: adminId,
                        qrToken: crypto.randomUUID(),
                        sessionCode: makeAttendanceSessionCode(resolvedBatchId),
                        topic: 'Admin Manual Session',
                        status: 'CLOSED',
                        isActive: false,
                        sessionDate: new Date().toISOString().slice(0, 10),
                        startedAt: new Date(),
                        expiresAt: new Date(),
                        closedAt: new Date(),
                        closedBy: adminId,
                    },
                    { transaction: t }
                );
                resolvedSessionId = session.id;
            }

            if (!session) {
                await t.rollback();
                return res.status(404).json({ success: false, message: 'Attendance session not found' });
            }

            resolvedBatchId = session.batchId;
            resolvedSubjectId = resolvedSubjectId || session.subjectId || null;

            const student = await Enquiry.findByPk(resolvedEnquiryId, {
                attributes: ['id', 'name', 'email'],
                transaction: t,
            });
            if (!student) {
                await t.rollback();
                return res.status(404).json({ success: false, message: 'Student not found' });
            }

            record = await AttendanceRecord.create(
                {
                    sessionId: resolvedSessionId,
                    batchId: resolvedBatchId,
                    subjectId: resolvedSubjectId,
                    enquiryId: resolvedEnquiryId,
                    studentName: student.name,
                    studentEmail: student.email || null,
                    subjectName: session.topic || null,
                    status: targetStatus,
                    markedBy: 'admin_correction',
                    sessionDate: session.sessionDate || new Date().toISOString().slice(0, 10),
                    markedAt: new Date(),
                    correctedBy: adminId,
                    correctedAt: new Date(),
                    notes: cleanReason,
                },
                { transaction: t }
            );
        }

        const auditLog = await AttendanceAuditLog.create(
            {
                recordId: record.id,
                sessionId: resolvedSessionId,
                batchId: resolvedBatchId,
                subjectId: resolvedSubjectId,
                enquiryId: resolvedEnquiryId,
                previousStatus,
                newStatus: targetStatus,
                reason: cleanReason,
                changedById: adminId,
                changedByName: adminName,
                changedByRole: adminRole,
                metadata: {
                    ip: req.ip || null,
                    userAgent: req.headers['user-agent'] || null,
                },
            },
            { transaction: t }
        );

        await t.commit();

        const wasPresent = ['PRESENT', 'LATE'].includes(previousStatus);
        const isNowPresent = ['PRESENT', 'LATE'].includes(targetStatus);
        if (!wasPresent && isNowPresent) {
            await syncLegacyAttendanceDelta(resolvedEnquiryId, resolvedBatchId, resolvedSubjectId, adminId, 1);
        } else if (wasPresent && !isNowPresent) {
            await syncLegacyAttendanceDelta(resolvedEnquiryId, resolvedBatchId, resolvedSubjectId, adminId, -1);
        }

        return res.status(200).json({
            success: true,
            message: `Attendance updated from ${previousStatus} to ${targetStatus} and logged.`,
            data: { record, auditLog },
        });
    } catch (error) {
        await t.rollback().catch(() => {});
        console.error('Error correcting attendance:', error);
        return res.status(500).json({ success: false, message: 'Failed to correct attendance', error: error.message });
    }
};

// GET /api/attendance/admin/audit-logs
exports.getAdminAuditLogs = async (req, res) => {
    try {
        const { batchId, enquiryId, sessionId, limit = 100 } = req.query;
        const where = {};
        if (batchId) where.batchId = parseInt(batchId, 10);
        if (enquiryId) where.enquiryId = parseInt(enquiryId, 10);
        if (sessionId) where.sessionId = parseInt(sessionId, 10);

        const logs = await AttendanceAuditLog.findAll({
            where,
            include: [
                { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email'] },
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
                { model: AttendanceSession, as: 'session', attributes: ['id', 'sessionCode', 'sessionDate', 'topic'] },
            ],
            order: [['createdAt', 'DESC'], ['id', 'DESC']],
            limit: Math.min(500, Math.max(1, parseInt(limit, 10) || 100)),
        });

        const formatted = logs.map((l) => ({
            id: l.id,
            recordId: l.recordId,
            sessionId: l.sessionId,
            sessionCode: l.session?.sessionCode || '',
            sessionDate: l.session?.sessionDate || null,
            batchId: l.batchId,
            batchName: l.batch?.name || `Batch #${l.batchId}`,
            batchCode: l.batch?.code || '',
            subjectId: l.subjectId,
            subjectName: l.subject?.name || l.session?.topic || '',
            enquiryId: l.enquiryId,
            studentName: l.enquiry?.name || `Student #${l.enquiryId}`,
            studentEmail: l.enquiry?.email || '',
            previousStatus: l.previousStatus,
            newStatus: l.newStatus,
            reason: l.reason,
            changedById: l.changedById,
            changedByName: l.changedByName || 'Admin',
            changedByRole: l.changedByRole || 'ADMIN',
            createdAt: l.createdAt,
        }));

        return res.status(200).json({ success: true, data: formatted });
    } catch (error) {
        console.error('Error fetching attendance audit logs:', error);
        return res.status(500).json({ success: false, message: 'Failed to load audit logs', error: error.message });
    }
};

// GET /api/attendance/admin/export
exports.exportAdminAttendanceExcel = async (req, res) => {
    try {
        const data = await computeAdminAttendanceDatasets(req.query);
        const auditLogs = await AttendanceAuditLog.findAll({
            include: [
                { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email'] },
                { model: Batch, as: 'batch', attributes: ['id', 'name', 'code'] },
                { model: Subject, as: 'subject', attributes: ['id', 'name'] },
            ],
            order: [['createdAt', 'DESC']],
            limit: 500,
        });

        const classSheetRows = [
            ['Batch ID', 'Class / Batch', 'Code', 'Subject', 'Instructor', 'Enrolled', 'Sessions', 'Present', 'Late', 'Absent', 'Excused', 'Attendance %', 'Last Session Date'],
            ...data.classWise.map((c) => [
                c.batchId,
                c.batchName,
                c.batchCode || '',
                c.subjectName,
                c.instructorName,
                c.enrolledCount,
                c.sessionsCount,
                c.presentCount,
                c.lateCount,
                c.absentCount,
                c.excusedCount,
                `${c.attendancePercentage}%`,
                c.lastSessionDate || '',
            ]),
        ];

        const studentSheetRows = [
            ['Student ID', 'Name', 'Email', 'Phone', 'Type', 'Classes / Batches', 'Sessions', 'Present', 'Late', 'Absent', 'Excused', 'Attendance %', 'Last Marked At'],
            ...data.studentWise.map((s) => [
                s.enquiryId,
                s.name,
                s.email,
                s.phone,
                s.learnerType,
                s.batchNames,
                s.totalSessions,
                s.presentCount,
                s.lateCount,
                s.absentCount,
                s.excusedCount,
                `${s.attendancePercentage}%`,
                s.lastMarkedAt ? new Date(s.lastMarkedAt).toISOString() : '',
            ]),
        ];

        const detailSheetRows = [
            ['Record ID', 'Session Date', 'Session Code', 'Class / Batch', 'Subject', 'Student ID', 'Student Name', 'Email', 'Status', 'Marked By', 'Marked At', 'Location', 'Latitude', 'Longitude', 'Notes'],
            ...data.records.map((r) => [
                r.id,
                r.sessionDate || '',
                r.sessionCode || '',
                r.batchName,
                r.subjectName,
                r.enquiryId,
                r.studentName,
                r.studentEmail,
                r.status,
                r.markedBy,
                r.markedAt ? new Date(r.markedAt).toISOString() : '',
                r.locationAddress || '',
                r.latitude ?? '',
                r.longitude ?? '',
                r.notes || '',
            ]),
        ];

        const auditSheetRows = [
            ['Audit ID', 'Timestamp', 'Class / Batch', 'Subject', 'Student Name', 'Previous Status', 'New Status', 'Reason', 'Changed By', 'Role'],
            ...auditLogs.map((l) => [
                l.id,
                l.createdAt ? new Date(l.createdAt).toISOString() : '',
                l.batch?.name || `Batch #${l.batchId}`,
                l.subject?.name || '',
                l.enquiry?.name || `Student #${l.enquiryId}`,
                l.previousStatus || '',
                l.newStatus,
                l.reason,
                l.changedByName || 'Admin',
                l.changedByRole || 'ADMIN',
            ]),
        ];

        const xlsxBuf = buildXlsxBuffer([
            { name: 'Class-Wise Summary', rows: classSheetRows },
            { name: 'Student-Wise Summary', rows: studentSheetRows },
            { name: 'Detailed Records', rows: detailSheetRows },
            { name: 'Audit Logs', rows: auditSheetRows },
        ]);

        const stamp = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="nammaqa-attendance-${stamp}.xlsx"`);
        return res.status(200).send(xlsxBuf);
    } catch (error) {
        console.error('Error exporting attendance Excel:', error);
        return res.status(500).json({ success: false, message: 'Failed to export Excel report', error: error.message });
    }
};

// ============================================================================
// PRESENTATION ATTENDANCE WORKFLOW
// ============================================================================

function formatSecondsToHMS(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function parseRecordedSeconds({ recordedSeconds, recordedTime, duration, durationMinutes }) {
    if (recordedSeconds !== undefined && recordedSeconds !== null && recordedSeconds !== '') {
        const parsed = Number(recordedSeconds);
        if (Number.isFinite(parsed) && parsed >= 0) return Math.floor(parsed);
    }
    const hmsSource = recordedTime || (typeof duration === 'string' && duration.includes(':') ? duration : '');
    if (hmsSource) {
        const parts = String(hmsSource).trim().split(':').map((p) => Number(p));
        if (parts.every((n) => Number.isFinite(n) && n >= 0)) {
            if (parts.length === 3) return Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2]);
            if (parts.length === 2) return Math.floor(parts[0] * 60 + parts[1]);
        }
    }
    const mins = Number(durationMinutes || (typeof duration === 'number' ? duration : 0));
    if (Number.isFinite(mins) && mins > 0) {
        return Math.round(mins * 60);
    }
    return 0;
}

function normalizeGroupMembers(input, fallbackName = '') {
    let rawList = [];
    if (Array.isArray(input)) {
        rawList = input;
    } else if (typeof input === 'string') {
        rawList = input.split(',');
    }
    const seen = new Set();
    const result = [];
    for (const item of rawList) {
        const clean = String(item || '').trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(clean);
    }
    if (result.length === 0 && fallbackName) {
        result.push(String(fallbackName).trim());
    }
    return result;
}

function formatPresentationRecord(instance) {
    const r = instance.toJSON ? instance.toJSON() : { ...instance };
    const recordedSeconds = Number(r.recordedSeconds || 0);
    const recordedTime = r.recordedTime || formatSecondsToHMS(recordedSeconds);
    const groupMembers = normalizeGroupMembers(r.groupMembers);
    const studentName = r.enquiry?.name || r.studentName || 'Student';
    const batchName = r.batch?.name || r.batchName || 'Active Batch';
    const batchCode = r.batch?.code || r.batchCode || null;

    return {
        id: r.id,
        code: r.code || `PA-${String(r.id).padStart(3, '0')}`,
        enquiryId: r.enquiryId || null,
        studentId: r.enquiryId || r.studentCode || null,
        studentCode: r.studentCode || (r.enquiryId ? String(r.enquiryId) : null),
        studentName,
        learnerType: r.learnerType || (r.enquiry?.isUnpaidIntern ? 'unpaid-intern' : 'student'),
        batchId: r.batchId || null,
        batchCode,
        batchName,
        session: r.session || 'Mini-project demo 1',
        topic: r.topic,
        sessionDate: r.sessionDate,
        startTime: r.startTime || '',
        recordedSeconds,
        recordedTime,
        duration: recordedTime,
        durationMinutes: Number(r.durationMinutes || Math.floor(recordedSeconds / 60)),
        groupMembers,
        evidencePhoto: r.evidencePhoto,
        notes: r.notes || '',
        status: String(r.status || 'PENDING').toUpperCase(),
        reviewedBy: r.reviewedByName || r.reviewer?.name || (r.reviewedBy ? String(r.reviewedBy) : null),
        reviewedById: r.reviewedBy || null,
        reviewedAt: r.reviewedAt || null,
        comments: r.comments || '',
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
    };
}

const presentationIncludes = [
    { model: Enquiry, as: 'enquiry', attributes: ['id', 'name', 'email', 'isUnpaidIntern'], required: false },
    { model: Batch, as: 'batch', attributes: ['id', 'name', 'code', 'instructorId'], required: false },
    { model: User, as: 'reviewer', attributes: ['id', 'name', 'email'], required: false },
];

exports.submitPresentationAttendance = async (req, res) => {
    try {
        const body = req.body || {};
        const {
            batchId,
            batchCode,
            batchName,
            session,
            subject,
            topic,
            sessionDate,
            date,
            startTime,
            time,
            recordedSeconds,
            recordedTime,
            duration,
            durationMinutes,
            groupMembers,
            members,
            evidencePhoto,
            photo,
            notes,
            studentName,
            studentId,
            learnerType,
        } = body;

        const seconds = parseRecordedSeconds({ recordedSeconds, recordedTime, duration, durationMinutes });
        if (seconds <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Please record the presentation session timer before submitting for approval.',
            });
        }

        let finalPhoto = evidencePhoto || photo || '';
        if (!finalPhoto) {
            return res.status(400).json({
                success: false,
                message: 'Photo evidence (selfie / group photo) is required for presentation attendance submission.',
            });
        }

        const base64Match = typeof finalPhoto === 'string' && finalPhoto.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
        if (base64Match && process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
            try {
                const buffer = Buffer.from(base64Match[2], 'base64');
                const uploaded = await uploadImage(buffer, `presentation_${Date.now()}`);
                if (uploaded?.secure_url) {
                    finalPhoto = uploaded.secure_url;
                }
            } catch (uploadErr) {
                console.warn('Cloudinary presentation photo upload skipped:', uploadErr.message);
            }
        }

        let resolvedEnquiryId = null;
        let resolvedStudentCode = studentId ? String(studentId) : null;
        let resolvedStudentName = String(studentName || req.enquiry?.name || req.user?.name || 'Student').trim();
        let resolvedLearnerType = learnerType || 'student';

        const candidateEnquiryId = req.enquiry?.enquiryId || (Number.isInteger(Number(studentId)) && Number(studentId) > 0 ? Number(studentId) : null);
        if (candidateEnquiryId) {
            const enq = await Enquiry.findByPk(candidateEnquiryId, { attributes: ['id', 'name', 'isUnpaidIntern'] });
            if (enq) {
                resolvedEnquiryId = enq.id;
                resolvedStudentName = studentName || enq.name || resolvedStudentName;
                resolvedLearnerType = enq.isUnpaidIntern ? 'unpaid-intern' : resolvedLearnerType;
                if (!resolvedStudentCode) resolvedStudentCode = String(enq.id);
            }
        }

        let resolvedBatch = null;
        if (batchId && Number.isInteger(Number(batchId)) && Number(batchId) > 0) {
            resolvedBatch = await Batch.findByPk(Number(batchId), { attributes: ['id', 'name', 'code', 'instructorId'] });
        } else if (batchCode || (batchId && typeof batchId === 'string')) {
            resolvedBatch = await Batch.findOne({
                where: { code: String(batchCode || batchId) },
                attributes: ['id', 'name', 'code', 'instructorId'],
            });
        }

        const formattedTime = formatSecondsToHMS(seconds);
        const mins = Math.floor(seconds / 60);
        const memberNames = normalizeGroupMembers(groupMembers ?? members, resolvedStudentName);
        const cleanSession = String(session || subject || 'Mini-project demo 1').trim();
        const cleanTopic = String(topic || cleanSession).trim();
        const cleanDate = String(sessionDate || date || new Date().toISOString().split('T')[0]).trim();
        const cleanStartTime = startTime || time ? String(startTime || time).trim() : '';

        const created = await PresentationAttendance.create({
            enquiryId: resolvedEnquiryId,
            studentCode: resolvedStudentCode,
            studentName: resolvedStudentName,
            learnerType: resolvedLearnerType,
            batchId: resolvedBatch ? resolvedBatch.id : null,
            batchCode: resolvedBatch?.code || (batchCode ? String(batchCode) : (batchId && !Number.isInteger(Number(batchId)) ? String(batchId) : null)),
            batchName: resolvedBatch?.name || batchName || 'Active Batch',
            session: cleanSession,
            topic: cleanTopic,
            sessionDate: cleanDate,
            startTime: cleanStartTime,
            recordedSeconds: seconds,
            recordedTime: formattedTime,
            durationMinutes: mins,
            groupMembers: memberNames,
            evidencePhoto: finalPhoto,
            notes: notes ? String(notes).trim() : '',
            status: 'PENDING',
        });

        created.code = `PA-${String(created.id).padStart(3, '0')}`;
        await created.save();

        const fullRecord = await PresentationAttendance.findByPk(created.id, { include: presentationIncludes });

        if (resolvedBatch?.instructorId) {
            await createNotification({
                recipientType: 'user',
                recipientId: resolvedBatch.instructorId,
                actorType: 'enquiry',
                actorId: resolvedEnquiryId,
                actorName: resolvedStudentName,
                batchId: resolvedBatch.id,
                type: 'presentation_submitted',
                title: `New Presentation Attendance: ${resolvedStudentName}`,
                message: `${resolvedStudentName} submitted "${cleanTopic}" (${formattedTime}) for approval.`,
                metadata: { presentationId: created.id, code: created.code, recordedTime: formattedTime },
            });
        }

        return res.status(201).json({
            success: true,
            message: 'Presentation attendance submitted successfully. Awaiting trainer approval.',
            data: formatPresentationRecord(fullRecord || created),
        });
    } catch (error) {
        console.error('Error submitting presentation attendance:', error);
        return res.status(500).json({ success: false, message: 'Failed to submit presentation attendance', error: error.message });
    }
};

exports.getPresentationAttendances = async (req, res) => {
    try {
        const { batchId, studentId, enquiryId, status, mine, all } = req.query;
        const andConditions = [];

        if (batchId) {
            if (Number.isInteger(Number(batchId)) && Number(batchId) > 0) {
                andConditions.push({ batchId: Number(batchId) });
            } else {
                andConditions.push({ batchCode: String(batchId) });
            }
        }

        if (status) {
            andConditions.push({ status: String(status).toUpperCase() });
        }

        if (req.isEnquiryStudent && req.enquiry?.enquiryId && all !== 'true') {
            andConditions.push({ enquiryId: req.enquiry.enquiryId });
        } else if (enquiryId && Number.isInteger(Number(enquiryId))) {
            andConditions.push({ enquiryId: Number(enquiryId) });
        } else if (studentId) {
            if (Number.isInteger(Number(studentId)) && Number(studentId) > 0) {
                andConditions.push({
                    [Op.or]: [
                        { enquiryId: Number(studentId) },
                        { studentCode: String(studentId) },
                    ],
                });
            } else {
                andConditions.push({ studentCode: String(studentId) });
            }
        } else if (mine === 'true' && req.enquiry?.enquiryId) {
            andConditions.push({ enquiryId: req.enquiry.enquiryId });
        }

        if (!req.isEnquiryStudent && req.user?.role === 'INSTRUCTOR' && !batchId && all !== 'true') {
            const trainerBatches = await Batch.findAll({
                where: {
                    [Op.or]: [
                        { instructorId: req.user.userId },
                        { createdBy: req.user.userId },
                    ],
                },
                attributes: ['id'],
                raw: true,
            });
            const batchIds = trainerBatches.map((b) => b.id);
            if (batchIds.length > 0) {
                andConditions.push({
                    [Op.or]: [
                        { batchId: { [Op.in]: batchIds } },
                        { batchId: null },
                    ],
                });
            }
        }

        const where = andConditions.length > 0 ? { [Op.and]: andConditions } : {};

        const rows = await PresentationAttendance.findAll({
            where,
            include: presentationIncludes,
            order: [['createdAt', 'DESC'], ['id', 'DESC']],
        });

        const formatted = rows.map(formatPresentationRecord);
        return res.status(200).json({
            success: true,
            count: formatted.length,
            data: formatted,
        });
    } catch (error) {
        console.error('Error fetching presentation attendances:', error);
        return res.status(500).json({ success: false, message: 'Failed to fetch presentation attendances', error: error.message });
    }
};

exports.reviewPresentationAttendance = async (req, res) => {
    try {
        const { id } = req.params;
        const { status, comments, reviewerName } = req.body || {};

        const normalizedStatus = String(status || '').toUpperCase();
        if (!['APPROVED', 'REJECTED'].includes(normalizedStatus)) {
            return res.status(400).json({ success: false, message: 'Status must be APPROVED or REJECTED' });
        }

        let item = null;
        if (Number.isInteger(Number(id)) && Number(id) > 0) {
            item = await PresentationAttendance.findByPk(Number(id), { include: presentationIncludes });
        }
        if (!item) {
            item = await PresentationAttendance.findOne({
                where: { code: String(id) },
                include: presentationIncludes,
            });
        }
        if (!item) {
            return res.status(404).json({ success: false, message: 'Presentation attendance record not found' });
        }

        const reviewerId = req.user?.userId || req.user?.id || null;
        const finalReviewerName = reviewerName || req.user?.name || 'Trainer';

        item.status = normalizedStatus;
        item.comments = comments || (normalizedStatus === 'APPROVED' ? 'Presentation verified and approved.' : 'Presentation criteria not met.');
        item.reviewedBy = reviewerId;
        item.reviewedByName = finalReviewerName;
        item.reviewedAt = new Date();
        await item.save();

        if (normalizedStatus === 'APPROVED' && item.enquiryId && item.batchId) {
            try {
                const [attRec] = await Attendance.findOrCreate({
                    where: {
                        enquiryId: item.enquiryId,
                        batchId: item.batchId,
                    },
                    defaults: {
                        attendanceCount: 0,
                        instructorId: reviewerId || item.batch?.instructorId || null,
                    }
                });
                await attRec.increment('attendanceCount');
            } catch (dbErr) {
                console.warn('Could not sync presentation to Attendance table:', dbErr.message);
            }
        }

        if (item.enquiryId) {
            await createNotification({
                recipientType: 'enquiry',
                recipientId: item.enquiryId,
                actorType: 'user',
                actorId: reviewerId,
                actorName: finalReviewerName,
                batchId: item.batchId || null,
                type: 'presentation_reviewed',
                title: `Presentation Attendance ${normalizedStatus === 'APPROVED' ? 'Approved' : 'Rejected'}`,
                message: `Your presentation "${item.topic}" (${item.recordedTime}) was ${normalizedStatus.toLowerCase()} by ${finalReviewerName}.`,
                metadata: { presentationId: item.id, code: item.code, status: normalizedStatus },
            });
        }

        const refreshed = await PresentationAttendance.findByPk(item.id, { include: presentationIncludes });
        return res.status(200).json({
            success: true,
            message: `Presentation attendance ${normalizedStatus.toLowerCase()} successfully`,
            data: formatPresentationRecord(refreshed || item),
        });
    } catch (error) {
        console.error('Error reviewing presentation attendance:', error);
        return res.status(500).json({ success: false, message: 'Failed to review presentation attendance', error: error.message });
    }
};
