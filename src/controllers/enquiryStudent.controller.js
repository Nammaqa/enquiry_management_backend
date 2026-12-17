const db = require('../models');
const { signToken } = require('../config/jwt');
const { setAuthCookie } = require('../utils/authCookie');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');

const Enquiry = db.Enquiry;
const Batch = db.Batch;
const Package = db.Package;
const Subject = db.Subject;
const User = db.User;
const Assignment = db.Assignment;
const Material = db.Material;
const MockInterview = db.MockInterview;
const BatchStudent = db.BatchStudent;
const sequelize = db.sequelize;

const STUDENT_INTEREST_OPTIONS = {
  learningFields: [
    'Testing',
    'Development',
    'DevOps',
    'AI/ML',
    'Cybersecurity',
    'UI/UX Design',
    'Data Analytics',
    'Other',
  ],
  occupations: [
    'QA Analyst',
    'Software Tester',
    'Manual Tester',
    'Web Developer',
    'Software Engineer',
    'UX Designer',
    'Python Developer',
    'Other',
  ],
  skills: [
    'Selenium',
    'Kubernetes',
    'React',
    'Angular',
    'Figma',
    'Python',
    'Java',
    'Other',
  ],
};

const validateAlphabetsOnly = (value, fieldName) => {
  if (!value) return null;
  // Allow letters, numbers, spaces and common punctuation; reject control chars
  const regex = /^[^\x00-\x1F]+$/;
  if (!regex.test(value.trim())) {
    return `${fieldName} contains invalid characters`;
  }
  return null;
};

exports.getStudentInterests = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;
    if (!enquiryId) {
      return res.status(401).json({ message: 'Enquiry ID not found in token' });
    }

    const student = await Enquiry.findByPk(enquiryId, {
      attributes: [
        'learningFields',
        'occupations',
        'skills',
        'interestsCompletedAt',
      ],
    });

    if (!student) {
      return res.status(404).json({ message: 'Student record not found' });
    }

    const data = {
      learningFields: student.learningFields || [],
      occupations: student.occupations || [],
      skills: student.skills || [],
      completedAt: student.interestsCompletedAt,
    };
    data.completed = Boolean(
      data.completedAt &&
      data.learningFields.length &&
      data.occupations.length &&
      data.skills.length
    );

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Error in getStudentInterests:', error);
    return res.status(500).json({ message: 'Unable to load student interests' });
  }
};

exports.saveStudentInterests = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;
    if (!enquiryId) {
      return res.status(401).json({ message: 'Enquiry ID not found in token' });
    }

    const student = await Enquiry.findByPk(enquiryId);
    if (!student) {
      return res.status(404).json({ message: 'Student record not found' });
    }

    const selections = {};
    for (const field of Object.keys(STUDENT_INTEREST_OPTIONS)) {
      const values = req.body?.[field];
      if (
        !Array.isArray(values) ||
        values.length === 0 ||
        values.some(
          (value) =>
            typeof value !== 'string' ||
            !STUDENT_INTEREST_OPTIONS[field].includes(value.trim())
        )
      ) {
        return res.status(400).json({
          message: `Select at least one valid ${field} interest`,
        });
      }
      selections[field] = [...new Set(values.map((value) => value.trim()))];
    }

    const completedAt = new Date();
    await student.update({
      ...selections,
      interestsCompletedAt: completedAt,
    });

    return res.status(200).json({
      success: true,
      message: 'Student interests saved successfully',
      data: {
        ...selections,
        completed: true,
        completedAt,
      },
    });
  } catch (error) {
    console.error('Error in saveStudentInterests:', error);
    return res.status(500).json({ message: 'Unable to save student interests' });
  }
};

/**
 * ENQUIRY STUDENT SIGNUP
 * Public route — any student can self-register
 * Required: name, email, phone, password
 * Optional: current_location, profession, qualification, experience,
 *           trainingMode, trainingTime, startTime, referral, consent
 */
exports.enquiryStudentSignup = async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      password,
      username,
    } = req.body;

    // Validate required fields
    if (!name || !email || !phone || !password) {
      return res.status(400).json({ message: 'Name, email, phone, and password are required' });
    }

    // Validate email format and domain
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ message: 'Invalid email format' });
    }

    const invalidDomains = ['test.com', 'example.com', 'dummy.com', 'fake.com', 'invalid.com', 'email.com'];
    const emailDomain = email.split('@')[1]?.toLowerCase();
    if (invalidDomains.includes(emailDomain)) {
      return res.status(400).json({ message: 'Please provide a genuine email address' });
    }

    // Validate phone (at least 10 digits)
    const rawPhoneDigits = phone.replace(/\D/g, '');
    if (rawPhoneDigits.length < 10) {
      return res.status(400).json({ message: 'Phone number must contain at least 10 digits' });
    }

    // Validate password length
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanUsername = username ? String(username).trim().toLowerCase().replace(/^@/, '') : null;
    const phoneDigits = rawPhoneDigits.length === 12 && rawPhoneDigits.startsWith('91') ? rawPhoneDigits.substring(2) : rawPhoneDigits;
    const phoneCandidates = [phoneDigits, rawPhoneDigits, '91' + phoneDigits, '+91' + phoneDigits];

    // Check for existing enquiry with same email, phone, or username
    const orConditions = [
      { email: { [Op.iLike]: cleanEmail } },
      { phone: { [Op.in]: phoneCandidates } }
    ];
    if (cleanUsername) {
      orConditions.push(
        { username: { [Op.iLike]: cleanUsername } },
        { email: { [Op.iLike]: cleanUsername } },
        { phone: cleanUsername }
      );
    }

    const existing = await Enquiry.findOne({
      where: { [Op.or]: orConditions }
    });

    if (existing) {
      if (existing.email && existing.email.toLowerCase() === cleanEmail) {
        return res.status(400).json({ message: 'An account with this email already exists' });
      }
      if (cleanUsername && existing.username && existing.username.toLowerCase() === cleanUsername) {
        return res.status(400).json({ message: 'An account with this username already exists' });
      }
      return res.status(400).json({ message: 'An account with this phone number already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create enquiry record
    const enquiry = await Enquiry.create({
      name: name.trim(),
      email: cleanEmail,
      phone: phoneDigits,
      username: cleanUsername || null,
      password: hashedPassword,
      candidateStatus: 'enquiry stage',
      global: true,
      passwordChanged: true,
    });

    // Generate JWT token (same as login)
    const token = await signToken({
      enquiryId: enquiry.id,
      name: enquiry.name,
      email: enquiry.email,
      role: 'student'
    });

    return res.status(201).json({
      success: true,
      message: 'Signup successful',
      token,
      name: enquiry.name,
      email: enquiry.email,
    });
  } catch (error) {
    console.error('Error in enquiryStudentSignup:', error);
    res.status(500).json({ message: error.message });
  }
};


/**
 * ENQUIRY STUDENT LOGIN
 * Students with candidateStatus 'class' or 'class qualified' can login with email
 */
exports.enquiryStudentLogin = async (req, res) => {
  try {
    const { email, password, phone, phone_number, username } = req.body;
    const rawIdentifier = (email || phone || phone_number || username || '').trim();

    if (!rawIdentifier || !password) {
      return res.status(400).json({ message: 'Email/Phone and password are required' });
    }

    const normalizedEmail = rawIdentifier.toLowerCase();
    const cleanPhone = String(rawIdentifier).replace(/\D/g, '');

    const enquiryOr = [
      { email: { [Op.iLike]: normalizedEmail } },
      { username: { [Op.iLike]: rawIdentifier } },
    ];
    if (cleanPhone && cleanPhone.length >= 7) {
      enquiryOr.push({ phone: cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone });
    }

    // Find enquiry by email, phone, or username
    const enquiry = await Enquiry.findOne({
      where: { [Op.or]: enquiryOr },
    });

    if (!enquiry) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (!enquiry.password) {
      return res.status(401).json({
        message: 'No password is set for this account. Please complete signup or contact admin.',
      });
    }

    // Validate password using the model's comparePassword method
    const isPasswordValid = await enquiry.comparePassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isUnpaidIntern = Boolean(enquiry.isUnpaidIntern);
    const learnerType = isUnpaidIntern ? 'unpaid-intern' : 'student';
    const portalRole = isUnpaidIntern ? 'intern' : 'student';

    // Generate JWT token for enquiry student / unpaid intern
    const token = await signToken({
      enquiryId: enquiry.id,
      name: enquiry.name,
      email: enquiry.email,
      role: portalRole,
      isUnpaidIntern,
      learnerType,
    });

    setAuthCookie(res, token);

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      name: enquiry.name,
      email: enquiry.email,
      enquiryId: enquiry.id,
      role: portalRole,
      isUnpaidIntern,
      learnerType,
      candidateStatus: enquiry.candidateStatus,
      batchId: enquiry.batchId,
      subjectIds: enquiry.subjectIds || [],
      classroomEligible: ['class', 'class qualified'].includes(enquiry.candidateStatus),
    });
  } catch (error) {
    console.error('Error in enquiryStudentLogin:', error);
    res.status(500).json({ message: error.message });
  }
};

/**
 * VALIDATE ENQUIRY STUDENT TOKEN
 * Returns basic student info if token is valid
 */
exports.validateToken = async (req, res) => {
  try {
    const enquiry = req.enquiry;

    if (!enquiry) {
      return res.status(401).json({ message: 'Invalid token' });
    }

    const student = await Enquiry.findByPk(enquiry.enquiryId, {
      attributes: ['id', 'name', 'email', 'candidateStatus', 'batchId', 'subjectIds', 'isUnpaidIntern'],
    });

    if (!student) {
      return res.status(401).json({ message: 'Student account not found' });
    }

    const isUnpaidIntern = Boolean(student.isUnpaidIntern);
    return res.status(200).json({
      success: true,
      message: 'Token is valid',
      enquiry: {
        enquiryId: student.id,
        name: student.name,
        email: student.email,
        role: isUnpaidIntern ? 'intern' : 'student',
        isUnpaidIntern,
        learnerType: isUnpaidIntern ? 'unpaid-intern' : 'student',
        candidateStatus: student.candidateStatus,
        batchId: student.batchId,
        subjectIds: student.subjectIds || [],
        classroomEligible: ['class', 'class qualified'].includes(student.candidateStatus),
      }
    });
  } catch (error) {
    console.error('Error in validateToken:', error);
    return res.status(401).json({ message: 'Invalid token' });
  }
};

/**
 * GET STUDENT CLASSROOM DASHBOARD
 * Shows batch details, enrolled package/subjects, classmates, and all batch content
 * (announcements, assignments, materials, mock interviews)
 */
exports.getStudentClassroom = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;

    if (!enquiryId) {
      return res.status(401).json({ message: 'Enquiry ID not found in token' });
    }

    // Fetch enquiry with all relationships
    const enquiry = await Enquiry.findByPk(enquiryId, {
      include: [
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code', 'sessionStartDate', 'sessionTime', 'sessionLink', 'numberOfStudents'],
          include: [
            {
              model: Subject,
              as: 'subject',
              attributes: ['id', 'name', 'code', 'image']
            },
            {
              model: User,
              as: 'creator',
              attributes: ['id', 'name', 'email', 'role']
            }
          ]
        },
        {
          model: Package,
          as: 'package',
          attributes: ['id', 'name', 'image'],
          include: [
            {
              model: Subject,
              as: 'subjects',
              through: { attributes: [] },
              attributes: ['id', 'name', 'code']
            }
          ]
        }
      ]
    });

    if (!enquiry) {
      return res.status(404).json({ message: 'Student record not found' });
    }

    if (enquiry.candidateStatus !== 'class' && enquiry.candidateStatus !== 'class qualified') {
      return res.status(403).json({
        message: 'Access denied. Only students with "class" or "class qualified" status can access classroom.'
      });
    }

    // Fetch classmates in the same batch
    let classmates = [];
    if (enquiry.batchId) {
      classmates = await Enquiry.findAll({
        where: {
          batchId: enquiry.batchId,
          id: { [db.Sequelize.Op.ne]: enquiryId },
          candidateStatus: ['class', 'class qualified']
        },
        attributes: ['id', 'name', 'email', 'phone', 'candidateStatus'],
        order: [['name', 'ASC']]
      });
    }

    // Prepare enrollment info
    let enrollmentInfo = null;
    let packageInfo = null;
    let individualSubjects = [];

    // Check if student has package
    if (enquiry.packageId && enquiry.package) {
      // Student took whole package
      packageInfo = {
        packageId: enquiry.packageId,
        packageName: enquiry.package.name,
        packageImage: enquiry.package.image,
        packageSubjects: enquiry.package.subjects || [],
        totalPackageSubjects: enquiry.package.subjects?.length || 0
      };
    }

    // Check if student has individual subjects
    if (enquiry.subjectIds && enquiry.subjectIds.length > 0) {
      const subjects = await Subject.findAll({
        where: {
          id: enquiry.subjectIds
        },
        attributes: ['id', 'name', 'code', 'image', 'overview']
      });
      individualSubjects = subjects;
    }

    // Prepare enrollment info based on what student enrolled in
    if (packageInfo && individualSubjects.length > 0) {
      // Student took BOTH package and individual subjects
      enrollmentInfo = {
        type: 'package_and_subjects',
        package: packageInfo,
        individualSubjects: individualSubjects,
        totalIndividualSubjects: individualSubjects.length
      };
    } else if (packageInfo) {
      // Student took only PACKAGE
      enrollmentInfo = {
        type: 'package',
        package: packageInfo
      };
    } else if (individualSubjects.length > 0) {
      // Student took only INDIVIDUAL SUBJECTS
      enrollmentInfo = {
        type: 'subjects',
        subjects: individualSubjects,
        totalSubjects: individualSubjects.length
      };
    }

    const batchStudent = enquiry.batchId
      ? await BatchStudent.findOne({
          where: { batchId: enquiry.batchId, enquiryId },
          attributes: ['mode']
        })
      : null;

    // Prepare batch info with instructor and attendance configuration
    const batchInfo = enquiry.batch ? {
      id: enquiry.batch.id,
      name: enquiry.batch.name,
      code: enquiry.batch.code,
      startDate: enquiry.batch.sessionStartDate,
      timing: enquiry.batch.sessionTime,
      sessionLink: enquiry.batch.sessionLink,
      totalStudents: enquiry.batch.numberOfStudents,
      mode: batchStudent?.mode || 'online',
      latitude: enquiry.batch.latitude,
      longitude: enquiry.batch.longitude,
      radiusMeters: 15,
      subject: enquiry.batch.subject,
      instructor: enquiry.batch.creator
    } : null;

    // Fetch batch content for this student's batch
    let batchContent = {
      announcements: [],
      assignments: [],
      materials: [],
      mockInterviews: []
    };

    if (enquiry.batchId) {
      // Fetch assignments for this batch
      const assignments = await Assignment.findAll({
        where: { batchId: enquiry.batchId },
        attributes: ['id', 'title', 'description', 'assignmentFile', 'dueDate', 'createdDate'],
        include: [
          {
            model: User,
            as: 'instructor',
            attributes: ['id', 'name', 'email']
          },
          {
            model: Subject,
            as: 'subject',
            attributes: ['id', 'name', 'code']
          }
        ],
        order: [['createdDate', 'DESC']],
        limit: 10
      });

      // Fetch materials for this batch
      const materials = await Material.findAll({
        where: { batchId: enquiry.batchId },
        attributes: ['id', 'title', 'description', 'documentName', 'documentUrl', 'uploadedOn'],
        include: [
          {
            model: User,
            as: 'instructor',
            attributes: ['id', 'name', 'email']
          },
          {
            model: Subject,
            as: 'subject',
            attributes: ['id', 'name', 'code']
          }
        ],
        order: [['uploadedOn', 'DESC']],
        limit: 10
      });

      // Fetch mock interviews for this student in this batch
      const mockInterviews = await MockInterview.findAll({
        where: {
          batchId: enquiry.batchId,
          enquiryId: enquiryId
        },
        attributes: ['id', 'studentName', 'interviewDate', 'interviewTime', 'mode', 'interviewLink', 'feedback', 'status', 'createdAt'],
        include: [
          {
            model: User,
            as: 'instructor',
            attributes: ['id', 'name', 'email']
          }
        ],
        order: [['interviewDate', 'DESC']],
        limit: 10
      });

      batchContent = {
        assignments: {
          count: assignments.length,
          items: assignments
        },
        materials: {
          count: materials.length,
          items: materials
        },
        mockInterviews: {
          count: mockInterviews.length,
          items: mockInterviews
        }
      };
    }

    res.status(200).json({
      success: true,
      message: 'Student classroom dashboard with batch content',
      data: {
        student: {
          id: enquiry.id,
          name: enquiry.name,
          email: enquiry.email,
          phone: enquiry.phone,
          candidateStatus: enquiry.candidateStatus,
          profession: enquiry.profession,
          qualification: enquiry.qualification,
          experience: enquiry.experience,
          currentLocation: enquiry.current_location
        },
        enrollment: enrollmentInfo,
        batch: batchInfo,
        classmates: {
          total: classmates.length,
          students: classmates
        },
        batchContent: batchContent
      }
    });
  } catch (error) {
    console.error('Error in getStudentClassroom:', error);
    res.status(500).json({ message: error.message });
  }
};

/**
 * GET STUDENT BATCH STUDENTS (Classmates List)
 */
exports.getClassmates = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;

    const enquiry = await Enquiry.findByPk(enquiryId, {
      attributes: ['batchId'],
      include: [
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code']
        }
      ]
    });

    if (!enquiry || !enquiry.batchId) {
      return res.status(404).json({ message: 'Batch information not found' });
    }

    // Fetch all students in the batch with active status
    const batchStudents = await Enquiry.findAll({
      where: {
        batchId: enquiry.batchId,
        candidateStatus: ['class', 'class qualified']
      },
      attributes: ['id', 'name', 'email', 'phone', 'profession', 'candidateStatus'],
      order: [['name', 'ASC']],
      include: [
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code']
        }
      ]
    });

    res.status(200).json({
      success: true,
      message: 'Classmates list',
      batch: enquiry.batch,
      total: batchStudents.length,
      data: batchStudents
    });
  } catch (error) {
    console.error('Error in getClassmates:', error);
    res.status(500).json({ message: error.message });
  }
};

/**
 * GET STUDENT ENROLLMENT DETAILS
 */
exports.getEnrollmentDetails = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;

    const enquiry = await Enquiry.findByPk(enquiryId, {
      attributes: ['id', 'name', 'email', 'packageId', 'subjectIds', 'batchId'],
      include: [
        {
          model: Package,
          as: 'package',
          attributes: ['id', 'name', 'image'],
          include: [
            {
              model: Subject,
              through: { attributes: [] },
              attributes: ['id', 'name', 'code', 'image', 'overview']
            }
          ]
        },
        {
          model: Batch,
          as: 'batch',
          attributes: ['id', 'name', 'code', 'sessionStartDate']
        }
      ]
    });

    if (!enquiry) {
      return res.status(404).json({ message: 'Student record not found' });
    }

    let enrollment = null;
    let packageEnrollment = null;
    let subjectEnrollment = null;

    // Check package enrollment
    if (enquiry.packageId && enquiry.package) {
      packageEnrollment = {
        packageId: enquiry.package.id,
        packageName: enquiry.package.name,
        packageImage: enquiry.package.image,
        packageSubjects: enquiry.package.Subjects,
        totalPackageSubjects: enquiry.package.Subjects?.length || 0
      };
    }

    // Check individual subjects enrollment
    if (enquiry.subjectIds && enquiry.subjectIds.length > 0) {
      const subjects = await Subject.findAll({
        where: {
          id: enquiry.subjectIds
        },
        attributes: ['id', 'name', 'code', 'image', 'overview', 'prerequisites', 'startDate']
      });

      subjectEnrollment = {
        subjects,
        totalSubjects: subjects.length
      };
    }

    // Prepare enrollment response based on what student has
    if (packageEnrollment && subjectEnrollment) {
      // Student has BOTH package and individual subjects
      enrollment = {
        type: 'PACKAGE_AND_SUBJECTS',
        package: packageEnrollment,
        individualSubjects: subjectEnrollment.subjects,
        totalIndividualSubjects: subjectEnrollment.totalSubjects,
        batch: enquiry.batch
      };
    } else if (packageEnrollment) {
      // Student has only PACKAGE
      enrollment = {
        type: 'PACKAGE',
        package: packageEnrollment,
        batch: enquiry.batch
      };
    } else if (subjectEnrollment) {
      // Student has only INDIVIDUAL SUBJECTS
      enrollment = {
        type: 'SUBJECTS',
        subjects: subjectEnrollment.subjects,
        totalSubjects: subjectEnrollment.totalSubjects,
        batch: enquiry.batch
      };
    } else {
      return res.status(404).json({ message: 'No enrollment found' });
    }

    res.status(200).json({
      success: true,
      message: 'Enrollment details',
      data: enrollment
    });
  } catch (error) {
    console.error('Error in getEnrollmentDetails:', error);
    res.status(500).json({ message: error.message });
  }
};

/**
 * UPDATE STUDENT PROFILE
 * Allows students to update their own personal details
 */
exports.updateStudentProfile = async (req, res) => {
  try {
    const enquiryId = req.enquiry?.enquiryId;

    if (!enquiryId) {
      return res.status(401).json({ message: 'Enquiry ID not found in token' });
    }

    const enquiry = await Enquiry.findByPk(enquiryId);
    if (!enquiry) {
      return res.status(404).json({ message: 'Student record not found' });
    }

    const {
      name,
      current_location,
      profession,
      qualification,
      experience
    } = req.body;

    const locationError = validateAlphabetsOnly(current_location, 'Current location');
    if (locationError) {
      return res.status(400).json({ message: locationError });
    }

    const updateData = {};
    if (name !== undefined) updateData.name = name.trim();
    if (current_location !== undefined) updateData.current_location = current_location?.trim() || null;
    if (profession !== undefined) updateData.profession = profession?.trim() || null;
    if (qualification !== undefined) updateData.qualification = qualification?.trim() || null;
    if (experience !== undefined) updateData.experience = experience?.trim() || null;

    await enquiry.update(updateData);

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        id: enquiry.id,
        name: enquiry.name,
        email: enquiry.email,
        phone: enquiry.phone,
        current_location: enquiry.current_location,
        profession: enquiry.profession,
        qualification: enquiry.qualification,
        experience: enquiry.experience,
        updatedAt: enquiry.updatedAt
      }
    });
  } catch (error) {
    console.error('Error in updateStudentProfile:', error);
    res.status(500).json({ message: error.message });
  }
};
