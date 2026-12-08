'use strict';

/** @type {import('sequelize-cli').Seeder} */
const bcrypt = require('bcryptjs');

const SEED_MARKER = 'NQA-SEED';

const USERS_SEED = [
  {
    name: 'NQA Admin',
    email: 'admin@nqa.edu',
    phone_number: '9000000001',
    role: 'ADMIN',
  },
  {
    name: 'Meera Counsellor',
    email: 'counsellor@nqa.edu',
    phone_number: '9000000002',
    role: 'COUNSELLOR',
  },
  {
    name: 'Vikram Accounts',
    email: 'accounts@nqa.edu',
    phone_number: '9000000003',
    role: 'ACCOUNTS',
  },
  {
    name: 'Ananya HR',
    email: 'hr@nqa.edu',
    phone_number: '9000000004',
    role: 'HR',
  },
  {
    name: 'Arjun Fullstack Instructor',
    email: 'instructor.fullstack@nqa.edu',
    phone_number: '9000000005',
    role: 'INSTRUCTOR',
  },
  {
    name: 'Divya QA Instructor',
    email: 'instructor.qa@nqa.edu',
    phone_number: '9000000006',
    role: 'INSTRUCTOR',
  },
];

const SUBJECTS_SEED = [
  {
    name: 'React & TypeScript Frontend',
    code: 'SUB-REACT-01',
    description: 'Modern React 18, hooks, state management, and TypeScript fundamentals.',
    type: 'Subject',
    duration: 45,
    image: 'https://res.cloudinary.com/demo/image/upload/react-course.png',
    overview: JSON.stringify({ level: 'Intermediate', projects: 3, hours: 60 }),
    syllabus: JSON.stringify([
      { module: 'React Fundamentals', topics: ['JSX', 'Components', 'Hooks'] },
      { module: 'TypeScript & State', topics: ['Types', 'Context API', 'React Query'] },
    ]),
    prerequisites: JSON.stringify(['HTML5', 'CSS3', 'ES6 JavaScript']),
    domain: 'Development',
    mode: 'Hybrid',
  },
  {
    name: 'Node.js & Express Backend',
    code: 'SUB-NODE-01',
    description: 'REST APIs, JWT authentication, Express middleware, and Sequelize ORM.',
    type: 'Subject',
    duration: 45,
    image: 'https://res.cloudinary.com/demo/image/upload/node-course.png',
    overview: JSON.stringify({ level: 'Intermediate', projects: 2, hours: 60 }),
    syllabus: JSON.stringify([
      { module: 'Node & Express', topics: ['Routing', 'Middleware', 'Error Handling'] },
      { module: 'Auth & Security', topics: ['JWT', 'bcrypt', 'RBAC'] },
    ]),
    prerequisites: JSON.stringify(['JavaScript', 'HTTP Basics']),
    domain: 'Development',
    mode: 'Online',
  },
  {
    name: 'PostgreSQL & Database Design',
    code: 'SUB-SQL-01',
    description: 'Relational modeling, indexing, transactions, and query optimization.',
    type: 'Subject',
    duration: 30,
    image: 'https://res.cloudinary.com/demo/image/upload/sql-course.png',
    overview: JSON.stringify({ level: 'Beginner to Intermediate', projects: 2, hours: 40 }),
    syllabus: JSON.stringify([
      { module: 'SQL Core', topics: ['Joins', 'Aggregations', 'Subqueries'] },
      { module: 'Schema Design', topics: ['Normalization', 'Indexes', 'Migrations'] },
    ]),
    prerequisites: JSON.stringify(['Basic Programming']),
    domain: 'Data Analytics',
    mode: 'Online',
  },
  {
    name: 'Automation Testing with Playwright',
    code: 'SUB-QA-01',
    description: 'End-to-end browser automation, API testing, and CI integration.',
    type: 'Subject',
    duration: 40,
    image: 'https://res.cloudinary.com/demo/image/upload/qa-course.png',
    overview: JSON.stringify({ level: 'Intermediate', projects: 3, hours: 50 }),
    syllabus: JSON.stringify([
      { module: 'Playwright Core', topics: ['Locators', 'Assertions', 'Page Object Model'] },
      { module: 'API & CI', topics: ['REST Testing', 'GitHub Actions'] },
    ]),
    prerequisites: JSON.stringify(['JavaScript Basics', 'Manual Testing']),
    domain: 'Testing',
    mode: 'Offline',
  },
];

const PACKAGES_SEED = [
  {
    name: 'Full Stack Web Development',
    code: 'PKG-FSWD-01',
    description: 'Complete full-stack web engineering track covering React, Node.js, and PostgreSQL.',
    type: 'Package',
    duration: 120,
    image: 'https://res.cloudinary.com/demo/image/upload/fswd-package.png',
    overview: JSON.stringify({ level: 'Job-Ready', capstone: true, mockInterviews: 4 }),
    syllabus: JSON.stringify([
      { phase: 'Frontend', subjects: ['React & TypeScript Frontend'] },
      { phase: 'Backend & DB', subjects: ['Node.js & Express Backend', 'PostgreSQL & Database Design'] },
    ]),
    prerequisites: JSON.stringify(['Basic Programming Logic']),
    domain: 'Development',
    mode: 'Hybrid',
    packageType: 'standard',
  },
  {
    name: 'QA & Test Automation Engineer',
    code: 'PKG-SDET-01',
    description: 'Industry-focused SDET program covering Playwright automation and SQL validation.',
    type: 'Package',
    duration: 90,
    image: 'https://res.cloudinary.com/demo/image/upload/sdet-package.png',
    overview: JSON.stringify({ level: 'Job-Ready', capstone: true, mockInterviews: 3 }),
    syllabus: JSON.stringify([
      { phase: 'Automation', subjects: ['Automation Testing with Playwright'] },
      { phase: 'Database Verification', subjects: ['PostgreSQL & Database Design'] },
    ]),
    prerequisites: JSON.stringify(['Software Testing Basics']),
    domain: 'Testing',
    mode: 'Online',
    packageType: 'standard',
  },
];

const ENQUIRIES_SEED = [
  {
    name: 'Aarav Sharma',
    email: 'aarav.student@nqa.edu',
    phone: '9880000101',
    collegeName: 'RV College of Engineering',
    current_location: 'Bengaluru',
    learningFields: ['Development', 'Data Analytics'],
    occupations: ['Final Year Student'],
    skills: ['JavaScript', 'React', 'SQL'],
    trainingMode: 'Hybrid',
    trainingTime: 'Morning',
    startTime: 'Immediate',
    profession: 'Student',
    qualification: 'B.E. Computer Science',
    experience: 'Fresher',
    referral: 'Alumni',
    consent: true,
    candidateStatus: 'class',
    isSignupVerified: true,
    global: true,
    passwordChanged: false,
    isSentBack: false,
    isUnpaidIntern: false,
    batchCode: 'BATCH-FS-2026A',
    packageCode: 'PKG-FSWD-01',
    subjectCodes: ['SUB-REACT-01', 'SUB-NODE-01', 'SUB-SQL-01'],
  },
  {
    name: 'Priya Nair',
    email: 'priya.placement@nqa.edu',
    phone: '9880000102',
    collegeName: 'PES University',
    current_location: 'Bengaluru',
    learningFields: ['Development'],
    occupations: ['Job Seeker'],
    skills: ['TypeScript', 'Node.js', 'PostgreSQL'],
    trainingMode: 'Offline',
    trainingTime: 'Morning',
    startTime: 'Immediate',
    profession: 'Graduate',
    qualification: 'B.Tech Information Technology',
    experience: '1 Year',
    referral: 'LinkedIn',
    consent: true,
    candidateStatus: 'placement',
    isSignupVerified: true,
    global: true,
    passwordChanged: true,
    isSentBack: false,
    isUnpaidIntern: false,
    batchCode: 'BATCH-FS-2026A',
    packageCode: 'PKG-FSWD-01',
    subjectCodes: ['SUB-REACT-01', 'SUB-NODE-01', 'SUB-SQL-01'],
  },
  {
    name: 'Rohan Verma',
    email: 'rohan.demo@nqa.edu',
    phone: '9880000103',
    collegeName: 'BMS College of Engineering',
    current_location: 'Pune',
    learningFields: ['Testing'],
    occupations: ['Career Switcher'],
    skills: ['Manual Testing', 'JavaScript'],
    trainingMode: 'Online',
    trainingTime: 'Evening',
    startTime: 'Next Month',
    profession: 'Support Engineer',
    qualification: 'BCA',
    experience: '1.5 Years',
    referral: 'Google Search',
    consent: true,
    candidateStatus: 'demo',
    isSignupVerified: true,
    global: true,
    passwordChanged: false,
    isSentBack: false,
    isUnpaidIntern: false,
    batchCode: 'BATCH-QA-2026A',
    packageCode: 'PKG-SDET-01',
    subjectCodes: ['SUB-QA-01', 'SUB-SQL-01'],
  },
];

async function getTableNames(queryInterface) {
  const rawTables = await queryInterface.showAllTables();
  return new Set(
    rawTables.map((entry) => (typeof entry === 'string' ? entry : entry.tableName))
  );
}

async function getColumns(queryInterface, tableName, transaction) {
  const description = await queryInterface.describeTable(tableName, { transaction });
  return new Set(Object.keys(description));
}

function pickColumns(validColumns, row) {
  const filtered = {};
  for (const [key, value] of Object.entries(row)) {
    if (validColumns.has(key) && value !== undefined) {
      filtered[key] = value;
    }
  }
  return filtered;
}

async function findOneId(queryInterface, tableName, whereClause, replacements, transaction) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT id FROM "${tableName}" WHERE ${whereClause} LIMIT 1`,
    { replacements, transaction }
  );
  return rows.length > 0 ? rows[0].id : null;
}

async function ensureRow(queryInterface, tableName, validColumns, whereClause, replacements, row, transaction) {
  const existingId = await findOneId(queryInterface, tableName, whereClause, replacements, transaction);
  if (existingId) {
    return existingId;
  }

  const payload = pickColumns(validColumns, row);
  await queryInterface.bulkInsert(tableName, [payload], { transaction });
  return findOneId(queryInterface, tableName, whereClause, replacements, transaction);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const existingTables = await getTableNames(queryInterface);
    const now = new Date();
    const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const hashedStaffPassword = await bcrypt.hash('SeedUser@123', 10);
    const hashedStudentPassword = await bcrypt.hash('Student@123', 10);

    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Cache column sets for all existing tables
      const columnsByTable = {};
      for (const table of existingTables) {
        columnsByTable[table] = await getColumns(queryInterface, table, transaction);
      }

      const insertIfMissing = async (tableName, whereClause, replacements, row) => {
        if (!existingTables.has(tableName)) return null;
        return ensureRow(
          queryInterface,
          tableName,
          columnsByTable[tableName],
          whereClause,
          replacements,
          row,
          transaction
        );
      };

      // 1. USERS
      const userIdsByEmail = {};
      for (const user of USERS_SEED) {
        userIdsByEmail[user.email] = await insertIfMissing(
          'users',
          'email = :email',
          { email: user.email },
          {
            ...user,
            password: hashedStaffPassword,
            createdAt: now,
            updatedAt: now,
          }
        );
      }

      const adminId = userIdsByEmail['admin@nqa.edu'];
      const counsellorId = userIdsByEmail['counsellor@nqa.edu'];
      const fullstackInstructorId = userIdsByEmail['instructor.fullstack@nqa.edu'];
      const qaInstructorId = userIdsByEmail['instructor.qa@nqa.edu'];

      // 2. SUBJECTS
      const subjectIdsByCode = {};
      for (const subject of SUBJECTS_SEED) {
        subjectIdsByCode[subject.code] = await insertIfMissing(
          'subjects',
          'code = :code',
          { code: subject.code },
          {
            ...subject,
            startDate: nextWeek,
            createdAt: now,
            updatedAt: now,
          }
        );
      }

      // 3. PACKAGES
      const packageIdsByCode = {};
      for (const pkg of PACKAGES_SEED) {
        packageIdsByCode[pkg.code] = await insertIfMissing(
          'packages',
          'code = :code',
          { code: pkg.code },
          {
            ...pkg,
            startDate: nextWeek,
            createdAt: now,
            updatedAt: now,
          }
        );
      }

      // 4. PACKAGE SUBJECTS (M2M)
      const packageSubjectMappings = [
        { pkgCode: 'PKG-FSWD-01', subCode: 'SUB-REACT-01' },
        { pkgCode: 'PKG-FSWD-01', subCode: 'SUB-NODE-01' },
        { pkgCode: 'PKG-FSWD-01', subCode: 'SUB-SQL-01' },
        { pkgCode: 'PKG-SDET-01', subCode: 'SUB-QA-01' },
        { pkgCode: 'PKG-SDET-01', subCode: 'SUB-SQL-01' },
      ];
      for (const mapping of packageSubjectMappings) {
        const packageId = packageIdsByCode[mapping.pkgCode];
        const subjectId = subjectIdsByCode[mapping.subCode];
        await insertIfMissing(
          'PackageSubjects',
          '"packageId" = :packageId AND "subjectId" = :subjectId',
          { packageId, subjectId },
          { packageId, subjectId, createdAt: now, updatedAt: now }
        );
      }

      // 5. INSTRUCTORS PROFILE
      await insertIfMissing(
        'instructorsProfile',
        '"userId" = :userId',
        { userId: fullstackInstructorId },
        {
          userId: fullstackInstructorId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          name: 'Arjun Rao',
          image: 'https://res.cloudinary.com/demo/image/upload/instructor-arjun.png',
          description: 'Senior Full Stack Architect with 8+ years of experience in React, Node.js, and PostgreSQL.',
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'instructorsProfile',
        '"userId" = :userId',
        { userId: qaInstructorId },
        {
          userId: qaInstructorId,
          subjectId: subjectIdsByCode['SUB-QA-01'],
          name: 'Divya Menon',
          image: 'https://res.cloudinary.com/demo/image/upload/instructor-divya.png',
          description: 'Lead SDET specializing in Playwright, API test frameworks, and CI/CD pipelines.',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 6. INSTRUCTOR SUBJECTS (M2M)
      const instructorSubjectMappings = [
        { instructorId: fullstackInstructorId, subCode: 'SUB-REACT-01' },
        { instructorId: fullstackInstructorId, subCode: 'SUB-NODE-01' },
        { instructorId: fullstackInstructorId, subCode: 'SUB-SQL-01' },
        { instructorId: qaInstructorId, subCode: 'SUB-QA-01' },
      ];
      for (const mapping of instructorSubjectMappings) {
        const subjectId = subjectIdsByCode[mapping.subCode];
        await insertIfMissing(
          'InstructorSubjects',
          '"instructorId" = :instructorId AND "subjectId" = :subjectId',
          { instructorId: mapping.instructorId, subjectId },
          {
            instructorId: mapping.instructorId,
            subjectId,
            createdAt: now,
            updatedAt: now,
          }
        );
      }

      // 7. BATCHES
      const fsBatchId = await insertIfMissing(
        'batches',
        'code = :code',
        { code: 'BATCH-FS-2026A' },
        {
          name: 'Full Stack Morning Batch',
          code: 'BATCH-FS-2026A',
          status: 'In progress',
          sessionLink: 'https://meet.google.com/nqa-fs-2026a',
          sessionStartDate: yesterday,
          sessionEndDate: nextMonth,
          sessionTime: '09:30 AM - 11:30 AM',
          sessionQr: 'NQA-QR-BATCH-FS-2026A',
          latitude: 12.9716,
          longitude: 77.5946,
          offlineQr: 'NQA-OFFLINE-QR-BATCH-FS-2026A',
          numberOfStudents: 2,
          approvalStatus: 'approved',
          createdBy: adminId,
          instructorId: fullstackInstructorId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          createdAt: now,
          updatedAt: now,
        }
      );

      const qaBatchId = await insertIfMissing(
        'batches',
        'code = :code',
        { code: 'BATCH-QA-2026A' },
        {
          name: 'QA Automation Evening Batch',
          code: 'BATCH-QA-2026A',
          status: 'yet to start',
          sessionLink: 'https://meet.google.com/nqa-qa-2026a',
          sessionStartDate: nextWeek,
          sessionEndDate: nextMonth,
          sessionTime: '06:30 PM - 08:30 PM',
          sessionQr: 'NQA-QR-BATCH-QA-2026A',
          latitude: 12.9716,
          longitude: 77.5946,
          offlineQr: 'NQA-OFFLINE-QR-BATCH-QA-2026A',
          numberOfStudents: 1,
          approvalStatus: 'approved',
          createdBy: counsellorId,
          instructorId: qaInstructorId,
          subjectId: subjectIdsByCode['SUB-QA-01'],
          createdAt: now,
          updatedAt: now,
        }
      );

      const batchIdsByCode = {
        'BATCH-FS-2026A': fsBatchId,
        'BATCH-QA-2026A': qaBatchId,
      };

      // 8. ENQUIRIES
      const enquiryIdsByEmail = {};
      for (const item of ENQUIRIES_SEED) {
        const subjectIds = item.subjectCodes.map((c) => subjectIdsByCode[c]);
        const packageId = packageIdsByCode[item.packageCode];
        const batchId = batchIdsByCode[item.batchCode];

        enquiryIdsByEmail[item.email] = await insertIfMissing(
          'enquiries',
          'email = :email',
          { email: item.email },
          {
            name: item.name,
            email: item.email,
            password: hashedStudentPassword,
            passwordChanged: item.passwordChanged,
            global: item.global,
            isSignupVerified: item.isSignupVerified,
            phone: item.phone,
            collegeName: item.collegeName,
            current_location: item.current_location,
            packageId,
            batchId,
            subjectIds,
            learningFields: item.learningFields,
            occupations: item.occupations,
            skills: item.skills,
            interestsCompletedAt: now,
            trainingMode: item.trainingMode,
            trainingTime: item.trainingTime,
            startTime: item.startTime,
            profession: item.profession,
            qualification: item.qualification,
            experience: item.experience,
            referral: item.referral,
            consent: item.consent,
            candidateStatus: item.candidateStatus,
            isSentBack: item.isSentBack,
            isUnpaidIntern: item.isUnpaidIntern,
            targetedFees: JSON.stringify({ totalFee: 35000, currency: 'INR' }),
            createdAt: now,
            updatedAt: now,
          }
        );
      }

      const aaravId = enquiryIdsByEmail['aarav.student@nqa.edu'];
      const priyaId = enquiryIdsByEmail['priya.placement@nqa.edu'];
      const rohanId = enquiryIdsByEmail['rohan.demo@nqa.edu'];

      // 9. BATCH STUDENTS
      const batchEnrollments = [
        { batchId: fsBatchId, enquiryId: aaravId, mode: 'online' },
        { batchId: fsBatchId, enquiryId: priyaId, mode: 'offline' },
        { batchId: qaBatchId, enquiryId: rohanId, mode: 'online' },
      ];
      for (const enrollment of batchEnrollments) {
        await insertIfMissing(
          'batchstudents',
          '"batchId" = :batchId AND "enquiryId" = :enquiryId',
          { batchId: enrollment.batchId, enquiryId: enrollment.enquiryId },
          {
            ...enrollment,
            createdAt: now,
            updatedAt: now,
          }
        );
      }

      // 10. LOGS
      await insertIfMissing(
        'logs',
        '"enquiryId" = :enquiryId AND title = :title',
        { enquiryId: aaravId, title: `${SEED_MARKER}: Initial Counselling Call` },
        {
          title: `${SEED_MARKER}: Initial Counselling Call`,
          description: 'Discussed Full Stack syllabus, morning batch schedule, and installment plan.',
          enquiryId: aaravId,
          userId: counsellorId,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'logs',
        '"enquiryId" = :enquiryId AND title = :title',
        { enquiryId: priyaId, title: `${SEED_MARKER}: Moved to Placement Stage` },
        {
          title: `${SEED_MARKER}: Moved to Placement Stage`,
          description: 'Student completed capstone evaluation and mock interviews; ready for job drives.',
          enquiryId: priyaId,
          userId: adminId,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 11. BILLINGS
      const aaravBillingId = await insertIfMissing(
        'billings',
        '"invoiceNumber" = :invoiceNumber',
        { invoiceNumber: 'NQA-SEED-202601' },
        {
          enquiryId: aaravId,
          packageCost: 35000.0,
          amountPaid: 20000.0,
          discount: 2000.0,
          gst: 18.0,
          gstAmount: 5940.0,
          balance: 18940.0,
          invoiceNumber: 'NQA-SEED-202601',
          transaction_id: 'TXN-SEED-1001',
          packageType: 'package',
          subjectIds: JSON.stringify([
            subjectIdsByCode['SUB-REACT-01'],
            subjectIdsByCode['SUB-NODE-01'],
            subjectIdsByCode['SUB-SQL-01'],
          ]),
          subjectWiseBreakdown: JSON.stringify([
            {
              subjectId: subjectIdsByCode['SUB-REACT-01'],
              subjectName: 'React & TypeScript Frontend',
              fee: 15000,
              paid: 10000,
              balance: 5000,
            },
            {
              subjectId: subjectIdsByCode['SUB-NODE-01'],
              subjectName: 'Node.js & Express Backend',
              fee: 12000,
              paid: 6000,
              balance: 6000,
            },
            {
              subjectId: subjectIdsByCode['SUB-SQL-01'],
              subjectName: 'PostgreSQL & Database Design',
              fee: 8000,
              paid: 4000,
              balance: 4000,
            },
          ]),
          createdAt: now,
          updatedAt: now,
        }
      );

      const priyaBillingId = await insertIfMissing(
        'billings',
        '"invoiceNumber" = :invoiceNumber',
        { invoiceNumber: 'NQA-SEED-202602' },
        {
          enquiryId: priyaId,
          packageCost: 35000.0,
          amountPaid: 35000.0,
          discount: 0.0,
          gst: 18.0,
          gstAmount: 6300.0,
          balance: 0.0,
          invoiceNumber: 'NQA-SEED-202602',
          transaction_id: 'TXN-SEED-1002',
          packageType: 'package',
          subjectIds: JSON.stringify([
            subjectIdsByCode['SUB-REACT-01'],
            subjectIdsByCode['SUB-NODE-01'],
            subjectIdsByCode['SUB-SQL-01'],
          ]),
          subjectWiseBreakdown: JSON.stringify([
            {
              subjectId: subjectIdsByCode['SUB-REACT-01'],
              subjectName: 'React & TypeScript Frontend',
              fee: 15000,
              paid: 15000,
              balance: 0,
            },
            {
              subjectId: subjectIdsByCode['SUB-NODE-01'],
              subjectName: 'Node.js & Express Backend',
              fee: 12000,
              paid: 12000,
              balance: 0,
            },
            {
              subjectId: subjectIdsByCode['SUB-SQL-01'],
              subjectName: 'PostgreSQL & Database Design',
              fee: 8000,
              paid: 8000,
              balance: 0,
            },
          ]),
          createdAt: now,
          updatedAt: now,
        }
      );

      // 12. BILLING PAYMENT HISTORY
      await insertIfMissing(
        'billing_payment_history',
        '"invoiceNumber" = :invoiceNumber',
        { invoiceNumber: 'NQA-SEED-PAY-202601' },
        {
          billingId: aaravBillingId,
          amountPaid: 20000.0,
          invoiceNumber: 'NQA-SEED-PAY-202601',
          paymentMode: 'UPI',
          transaction_id: 'UPI-SEED-90001',
          denomination: null,
          posReceiptUrl: null,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'billing_payment_history',
        '"invoiceNumber" = :invoiceNumber',
        { invoiceNumber: 'NQA-SEED-PAY-202602' },
        {
          billingId: priyaBillingId,
          amountPaid: 35000.0,
          invoiceNumber: 'NQA-SEED-PAY-202602',
          paymentMode: 'CARD',
          transaction_id: 'CARD-SEED-90002',
          denomination: null,
          posReceiptUrl: 'https://res.cloudinary.com/demo/image/upload/pos-receipt.png',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 13. REVIEWS
      await insertIfMissing(
        'reviews',
        'username = :username AND "packageId" = :packageId',
        { username: `${SEED_MARKER}: Priya Nair`, packageId: packageIdsByCode['PKG-FSWD-01'] },
        {
          username: `${SEED_MARKER}: Priya Nair`,
          image: 'https://res.cloudinary.com/demo/image/upload/avatar-priya.png',
          comment: 'Hands-on projects and mock interviews helped me crack my first developer role.',
          rating: 4.8,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          packageId: packageIdsByCode['PKG-FSWD-01'],
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'reviews',
        'username = :username AND "packageId" = :packageId',
        { username: `${SEED_MARKER}: Rohan Verma`, packageId: packageIdsByCode['PKG-SDET-01'] },
        {
          username: `${SEED_MARKER}: Rohan Verma`,
          image: 'https://res.cloudinary.com/demo/image/upload/avatar-rohan.png',
          comment: 'Clear explanation of Playwright locators and real-world test suites.',
          rating: 4.6,
          subjectId: subjectIdsByCode['SUB-QA-01'],
          packageId: packageIdsByCode['PKG-SDET-01'],
          createdAt: now,
          updatedAt: now,
        }
      );

      // 14. ASSIGNMENTS
      const reactAssignmentId = await insertIfMissing(
        'assignments',
        '"batchId" = :batchId AND title = :title',
        { batchId: fsBatchId, title: `${SEED_MARKER}: Build Task Tracker with React Hooks` },
        {
          title: `${SEED_MARKER}: Build Task Tracker with React Hooks`,
          description: 'Create a responsive task management app with filtering and local storage persistence.',
          deliverable: 'GitHub repository URL and deployed preview link',
          instructions: 'Use functional components, custom hooks, and clean TypeScript interfaces.',
          referenceFileName: 'react-task-tracker-spec.pdf',
          taskType: 'assignment',
          assignmentFile: 'https://res.cloudinary.com/demo/raw/upload/react-task-tracker-spec.pdf',
          createdDate: now,
          dueDate: nextWeek,
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          createdBy: fullstackInstructorId,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'assignments',
        '"batchId" = :batchId AND title = :title',
        { batchId: qaBatchId, title: `${SEED_MARKER}: Playwright E2E Login Flow Suite` },
        {
          title: `${SEED_MARKER}: Playwright E2E Login Flow Suite`,
          description: 'Automate positive and negative login scenarios using Page Object Model.',
          deliverable: 'Playwright test repo with HTML report screenshot',
          instructions: 'Avoid hard-coded waits and use role-based locators.',
          referenceFileName: 'playwright-pom-guide.pdf',
          taskType: 'assignment',
          assignmentFile: 'https://res.cloudinary.com/demo/raw/upload/playwright-pom-guide.pdf',
          createdDate: now,
          dueDate: nextWeek,
          batchId: qaBatchId,
          subjectId: subjectIdsByCode['SUB-QA-01'],
          createdBy: qaInstructorId,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 15. ASSIGNMENT RESPONSES
      await insertIfMissing(
        'assignmentresponses',
        '"assignmentId" = :assignmentId AND "enquiryId" = :enquiryId',
        { assignmentId: reactAssignmentId, enquiryId: aaravId },
        {
          assignmentId: reactAssignmentId,
          batchId: fsBatchId,
          enquiryId: aaravId,
          submittedOn: now,
          submissionNotes: 'Implemented custom useLocalStorage hook and filter tabs.',
          submissionFiles: JSON.stringify([
            'https://res.cloudinary.com/demo/raw/upload/aarav-task-tracker.zip',
          ]),
          status: 'reviewed',
          reviewedBy: fullstackInstructorId,
          reviewedOn: now,
          instructorComments: 'Clean state architecture and good TypeScript types.',
          score: 9.0,
          rubricScores: JSON.stringify({ codeQuality: 9, uiUx: 9, functionality: 9 }),
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'assignmentresponses',
        '"assignmentId" = :assignmentId AND "enquiryId" = :enquiryId',
        { assignmentId: reactAssignmentId, enquiryId: priyaId },
        {
          assignmentId: reactAssignmentId,
          batchId: fsBatchId,
          enquiryId: priyaId,
          submittedOn: now,
          submissionNotes: 'Submitted with unit tests for task reducer.',
          submissionFiles: JSON.stringify([
            'https://res.cloudinary.com/demo/raw/upload/priya-task-tracker.zip',
          ]),
          status: 'submitted',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 16. MOCK INTERVIEWS
      await insertIfMissing(
        'mockInterviews',
        '"batchId" = :batchId AND "enquiryId" = :enquiryId AND topic = :topic',
        {
          batchId: fsBatchId,
          enquiryId: aaravId,
          topic: `${SEED_MARKER}: React State & REST API Design`,
        },
        {
          batchId: fsBatchId,
          enquiryId: aaravId,
          instructorId: fullstackInstructorId,
          studentName: 'Aarav Sharma',
          studentEmail: 'aarav.student@nqa.edu',
          topic: `${SEED_MARKER}: React State & REST API Design`,
          description: 'Technical mock interview covering React rendering lifecycle and REST status codes.',
          interviewDate: yesterday,
          interviewTime: '11:30:00',
          mode: 'online',
          interviewLink: 'https://meet.google.com/nqa-mock-aarav',
          documentUpload: null,
          status: 'attended',
          feedback: 'Strong grasp of hooks; practice SQL indexing edge cases.',
          score: 8.5,
          techScore: 8.5,
          commScore: 8.0,
          probScore: 9.0,
          outOf: 10,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'mockInterviews',
        '"batchId" = :batchId AND "enquiryId" = :enquiryId AND topic = :topic',
        {
          batchId: fsBatchId,
          enquiryId: priyaId,
          topic: `${SEED_MARKER}: Full Stack System Design Round`,
        },
        {
          batchId: fsBatchId,
          enquiryId: priyaId,
          instructorId: fullstackInstructorId,
          studentName: 'Priya Nair',
          studentEmail: 'priya.placement@nqa.edu',
          topic: `${SEED_MARKER}: Full Stack System Design Round`,
          description: 'Final placement readiness mock interview.',
          interviewDate: nextWeek,
          interviewTime: '15:00:00',
          mode: 'offline',
          interviewLink: null,
          documentUpload: null,
          status: 'scheduled',
          outOf: 10,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 17. MATERIALS
      await insertIfMissing(
        'materials',
        '"batchId" = :batchId AND title = :title',
        { batchId: fsBatchId, title: `${SEED_MARKER}: React Hooks Cheatsheet` },
        {
          title: `${SEED_MARKER}: React Hooks Cheatsheet`,
          description: 'Reference deck covering useEffect, useMemo, useCallback, and custom hooks.',
          category: 'slides',
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          batchId: fsBatchId,
          instructorId: fullstackInstructorId,
          documentUrl: 'https://res.cloudinary.com/demo/raw/upload/react-hooks-slides.pdf',
          documentName: 'react-hooks-slides.pdf',
          uploadedOn: now,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'materials',
        '"batchId" = :batchId AND title = :title',
        { batchId: qaBatchId, title: `${SEED_MARKER}: Playwright Selector Best Practices` },
        {
          title: `${SEED_MARKER}: Playwright Selector Best Practices`,
          description: 'Guide for writing resilient tests with getByRole and getByTestId.',
          category: 'notes',
          subjectId: subjectIdsByCode['SUB-QA-01'],
          batchId: qaBatchId,
          instructorId: qaInstructorId,
          documentUrl: 'https://res.cloudinary.com/demo/raw/upload/playwright-notes.pdf',
          documentName: 'playwright-notes.pdf',
          uploadedOn: now,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 18. FEEDBACKS
      await insertIfMissing(
        'feedbacks',
        '"enquiryId" = :enquiryId AND "batchId" = :batchId AND direction = :direction',
        { enquiryId: aaravId, batchId: fsBatchId, direction: 'student_to_trainer' },
        {
          enquiryId: aaravId,
          instructorId: fullstackInstructorId,
          batchId: fsBatchId,
          feedbackText: [
            `${SEED_MARKER}: Live coding walkthroughs made React hooks crystal clear.`,
          ],
          rating: 5,
          direction: 'student_to_trainer',
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'feedbacks',
        '"enquiryId" = :enquiryId AND "batchId" = :batchId AND direction = :direction',
        { enquiryId: priyaId, batchId: fsBatchId, direction: 'trainer_to_student' },
        {
          enquiryId: priyaId,
          instructorId: fullstackInstructorId,
          batchId: fsBatchId,
          feedbackText: [
            `${SEED_MARKER}: Consistent assignment submissions and strong debugging skills.`,
          ],
          rating: 5,
          direction: 'trainer_to_student',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 19. ATTENDANCES
      await insertIfMissing(
        'attendances',
        '"enquiryId" = :enquiryId AND "batchId" = :batchId AND "subjectId" = :subjectId',
        {
          enquiryId: aaravId,
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
        },
        {
          enquiryId: aaravId,
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          instructorId: fullstackInstructorId,
          attendanceCount: 14,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'attendances',
        '"enquiryId" = :enquiryId AND "batchId" = :batchId AND "subjectId" = :subjectId',
        {
          enquiryId: priyaId,
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
        },
        {
          enquiryId: priyaId,
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          instructorId: fullstackInstructorId,
          attendanceCount: 18,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 20. USER PLACEMENT DETAILS
      const priyaPlacementId = await insertIfMissing(
        'userplacementdetails',
        '"enquiryId" = :enquiryId',
        { enquiryId: priyaId },
        {
          enquiryId: priyaId,
          bowizzyLink: 'https://bowizzy.example.com/priya-nair',
          firstName: 'Priya',
          middleName: '',
          lastName: 'Nair',
          email: 'priya.placement@nqa.edu',
          mobileNumber: '9880000102',
          languagesKnown: ['English', 'Hindi', 'Malayalam'],
          address: 'Indiranagar 2nd Stage',
          country: 'India',
          state: 'Karnataka',
          city: 'Bengaluru',
          sslcInstitutionName: 'National Public School',
          sslcBoardType: 'cbsc board',
          sslcYearOfPassing: 2018,
          sslcResultFormat: 'percentage',
          sslcResult: '91.4',
          pucInstitutionName: 'Deeksha PU College',
          pucBoardType: 'state board',
          pucSubjectStream: 'PCMC',
          pucYearOfPassing: 2020,
          pucResultFormat: 'percentage',
          pucResult: '89.6',
          technicalSkills: ['React', 'TypeScript', 'Node.js', 'Express', 'PostgreSQL'],
          softSkills: ['Communication', 'Team Collaboration', 'Problem Solving'],
          linkedinProfile: 'https://linkedin.com/in/priya-nair-seed',
          githubProfile: 'https://github.com/priya-nair-seed',
          portfolioUrl: 'https://priyanair.dev',
          portfolioDescription: 'Full Stack Developer specializing in React & Node.js applications.',
          publicationUrl: null,
          technicalSummary: 'Full Stack Engineer with hands-on experience building REST APIs and SPAs.',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 21. WORK EXPERIENCES
      await insertIfMissing(
        'workexperiences',
        '"userPlacementDetailId" = :placementId AND "companyName" = :companyName',
        { placementId: priyaPlacementId, companyName: 'CloudBridge Systems' },
        {
          userPlacementDetailId: priyaPlacementId,
          companyName: 'CloudBridge Systems',
          jobTitle: 'Junior Software Developer Intern',
          employmentType: 'Internship',
          location: 'Bengaluru',
          workMode: 'Hybrid',
          startDate: new Date('2025-01-10'),
          endDate: new Date('2025-06-30'),
          currentlyWorkingHere: false,
          description: 'Built internal React dashboards and integrated Express REST endpoints.',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 22. HIGHER EDUCATIONS
      await insertIfMissing(
        'highereducations',
        '"userPlacementDetailId" = :placementId AND degree = :degree',
        { placementId: priyaPlacementId, degree: 'B.Tech' },
        {
          userPlacementDetailId: priyaPlacementId,
          degree: 'B.Tech',
          fieldOfStudy: 'Information Technology',
          institutionName: 'PES University',
          university: 'PES University',
          startYear: 2020,
          endYear: 2024,
          currentlyPursuing: false,
          resultFormat: 'cgpa',
          result: '8.7',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 23. CERTIFICATIONS
      await insertIfMissing(
        'certifications',
        '"userPlacementDetailId" = :placementId AND "certificateTitle" = :title',
        { placementId: priyaPlacementId, title: `${SEED_MARKER}: Full Stack Web Development` },
        {
          userPlacementDetailId: priyaPlacementId,
          certificateTitle: `${SEED_MARKER}: Full Stack Web Development`,
          startDate: new Date('2025-08-01'),
          endDate: new Date('2025-12-01'),
          domain: 'Development',
          certificateProvidedBy: 'NQA Academy',
          description: 'Completed 120-hour full-stack engineering certification with capstone project.',
          certificateImage: 'https://res.cloudinary.com/demo/image/upload/cert-priya.png',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 24. PROJECTS
      await insertIfMissing(
        'projects',
        '"userPlacementDetailId" = :placementId AND "projectTitle" = :title',
        { placementId: priyaPlacementId, title: `${SEED_MARKER}: Enquiry & Batch Management Portal` },
        {
          userPlacementDetailId: priyaPlacementId,
          projectTitle: `${SEED_MARKER}: Enquiry & Batch Management Portal`,
          projectType: 'Full Stack Web App',
          startDate: new Date('2025-10-01'),
          endDate: new Date('2025-11-25'),
          currentlyWorking: false,
          description: 'Role-based portal for admissions, batch attendance, and placement tracking.',
          rolesAndResponsibilities: 'Designed PostgreSQL schema, built Express APIs, and implemented React UI.',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 25. JOB POSTS
      const fullstackJobId = await insertIfMissing(
        'job_posts',
        '"companyName" = :companyName AND "jobTitle" = :jobTitle',
        { companyName: 'FinStack Technologies', jobTitle: `${SEED_MARKER}: Associate Full Stack Engineer` },
        {
          companyName: 'FinStack Technologies',
          companyLogo: null,
          jobTitle: `${SEED_MARKER}: Associate Full Stack Engineer`,
          location: 'Bengaluru',
          workMode: 'Hybrid',
          jobType: 'Full-time',
          about: 'FinStack builds modern payment and treasury tools for SMEs.',
          jobDescription: 'Build scalable React interfaces and Node.js microservices backed by PostgreSQL.',
          preferredExperience: '0-2 years',
          technicalSkills: JSON.stringify(['React', 'Node.js', 'PostgreSQL', 'TypeScript']),
          postedAt: now,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'job_posts',
        '"companyName" = :companyName AND "jobTitle" = :jobTitle',
        { companyName: 'VerifyLabs', jobTitle: `${SEED_MARKER}: QA Automation Engineer` },
        {
          companyName: 'VerifyLabs',
          companyLogo: null,
          jobTitle: `${SEED_MARKER}: QA Automation Engineer`,
          location: 'Pune',
          workMode: 'Remote',
          jobType: 'Full-time',
          about: 'Quality engineering partner for enterprise SaaS teams.',
          jobDescription: 'Design and maintain Playwright E2E suites and API regression tests.',
          preferredExperience: '0-2 years',
          technicalSkills: JSON.stringify(['Playwright', 'JavaScript', 'SQL', 'REST APIs']),
          postedAt: now,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 26. STUDENT PLACEMENT APPLIED
      await insertIfMissing(
        'student_placement_applied',
        '"jobPostId" = :jobPostId AND "enquiryId" = :enquiryId',
        { jobPostId: fullstackJobId, enquiryId: priyaId },
        {
          jobPostId: fullstackJobId,
          enquiryId: priyaId,
          userPlacementDetailId: priyaPlacementId,
          appliedStatus: true,
          job_status: 'in-progress',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 27. OTPS
      await insertIfMissing(
        'otps',
        'email = :email AND otp_code = :otpCode',
        { email: 'aarav.student@nqa.edu', otpCode: '482910' },
        {
          userId: aaravId,
          email: 'aarav.student@nqa.edu',
          phone_number: '9880000101',
          fullName: 'Aarav Sharma',
          password: hashedStudentPassword,
          otp_code: '482910',
          is_verified: true,
          expires_at: nextWeek,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 28. DOUBTS
      await insertIfMissing(
        'doubts',
        '"ticketCode" = :ticketCode',
        { ticketCode: 'DBT-SEED-001' },
        {
          ticketCode: 'DBT-SEED-001',
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          enquiryId: aaravId,
          instructorId: fullstackInstructorId,
          title: 'When to use useCallback vs useMemo?',
          topic: 'React Performance Hooks',
          description: 'Confused about when memoizing callbacks actually improves render performance.',
          status: 'answered',
          answer: 'Use useCallback to stabilize function references passed to memoized child components or effect dependencies.',
          answeredBy: fullstackInstructorId,
          answeredAt: now,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'doubts',
        '"ticketCode" = :ticketCode',
        { ticketCode: 'DBT-SEED-002' },
        {
          ticketCode: 'DBT-SEED-002',
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-NODE-01'],
          enquiryId: priyaId,
          instructorId: fullstackInstructorId,
          title: 'Sequelize transaction rollback best practices',
          topic: 'Sequelize ORM',
          description: 'How to share a single transaction across multiple service helpers?',
          status: 'open',
          createdAt: now,
          updatedAt: now,
        }
      );

      // 29. NOTIFICATIONS
      await insertIfMissing(
        'notifications',
        '"recipientType" = :recipientType AND "recipientId" = :recipientId AND title = :title',
        {
          recipientType: 'enquiry',
          recipientId: aaravId,
          title: `${SEED_MARKER}: Assignment Reviewed`,
        },
        {
          recipientType: 'enquiry',
          recipientId: aaravId,
          actorType: 'user',
          actorId: fullstackInstructorId,
          actorName: 'Arjun Fullstack Instructor',
          batchId: fsBatchId,
          type: 'assignment_reviewed',
          title: `${SEED_MARKER}: Assignment Reviewed`,
          message: 'Your submission for Build Task Tracker with React Hooks scored 9/10.',
          metadata: JSON.stringify({ assignmentId: reactAssignmentId, score: 9 }),
          isRead: false,
          readAt: null,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'notifications',
        '"recipientType" = :recipientType AND "recipientId" = :recipientId AND title = :title',
        {
          recipientType: 'user',
          recipientId: fullstackInstructorId,
          title: `${SEED_MARKER}: New Student Doubt Raised`,
        },
        {
          recipientType: 'user',
          recipientId: fullstackInstructorId,
          actorType: 'enquiry',
          actorId: priyaId,
          actorName: 'Priya Nair',
          batchId: fsBatchId,
          type: 'doubt_created',
          title: `${SEED_MARKER}: New Student Doubt Raised`,
          message: 'Priya Nair asked a question on Sequelize transaction rollback best practices.',
          metadata: JSON.stringify({ ticketCode: 'DBT-SEED-002' }),
          isRead: false,
          readAt: null,
          createdAt: now,
          updatedAt: now,
        }
      );

      // 30. OPTIONAL LEGACY TABLES (announcements, classfeeds) IF PRESENT IN DB
      await insertIfMissing(
        'announcements',
        '"batchId" = :batchId AND title = :title',
        { batchId: fsBatchId, title: `${SEED_MARKER}: Capstone Project Kickoff` },
        {
          title: `${SEED_MARKER}: Capstone Project Kickoff`,
          description: 'Kickoff session for final full-stack capstone projects.',
          content: 'Please form teams of 2 and submit your problem statements by Friday.',
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          instructorId: fullstackInstructorId,
          createdAt: now,
          updatedAt: now,
        }
      );

      await insertIfMissing(
        'classfeeds',
        '"batchId" = :batchId AND "subjectId" = :subjectId AND type = :type',
        {
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          type: 'assignment',
        },
        {
          type: 'assignment',
          batchId: fsBatchId,
          subjectId: subjectIdsByCode['SUB-REACT-01'],
          createdAt: now,
          updatedAt: now,
        }
      );

      await transaction.commit();
      console.log('Successfully seeded all tables.');
    } catch (error) {
      await transaction.rollback();
      console.error('Error seeding all tables:', error);
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const existingTables = await getTableNames(queryInterface);
    const { Op } = Sequelize;
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const safeDelete = async (tableName, where) => {
        if (!existingTables.has(tableName)) return;
        await queryInterface.bulkDelete(tableName, where, { transaction });
      };

      const seededEmails = ENQUIRIES_SEED.map((e) => e.email);
      const seededUserEmails = USERS_SEED.map((u) => u.email);
      const seededSubjectCodes = SUBJECTS_SEED.map((s) => s.code);
      const seededPackageCodes = PACKAGES_SEED.map((p) => p.code);
      const seededBatchCodes = ['BATCH-FS-2026A', 'BATCH-QA-2026A'];

      // Lookup IDs for precise cleanup
      const [enquiryRows] = existingTables.has('enquiries')
        ? await queryInterface.sequelize.query(
            'SELECT id FROM "enquiries" WHERE email IN (:emails)',
            { replacements: { emails: seededEmails }, transaction }
          )
        : [[]];
      const enquiryIds = enquiryRows.map((r) => r.id);

      const [userRows] = existingTables.has('users')
        ? await queryInterface.sequelize.query(
            'SELECT id FROM "users" WHERE email IN (:emails)',
            { replacements: { emails: seededUserEmails }, transaction }
          )
        : [[]];
      const userIds = userRows.map((r) => r.id);

      const [subjectRows] = existingTables.has('subjects')
        ? await queryInterface.sequelize.query(
            'SELECT id FROM "subjects" WHERE code IN (:codes)',
            { replacements: { codes: seededSubjectCodes }, transaction }
          )
        : [[]];
      const subjectIds = subjectRows.map((r) => r.id);

      const [packageRows] = existingTables.has('packages')
        ? await queryInterface.sequelize.query(
            'SELECT id FROM "packages" WHERE code IN (:codes)',
            { replacements: { codes: seededPackageCodes }, transaction }
          )
        : [[]];
      const packageIds = packageRows.map((r) => r.id);

      const [batchRows] = existingTables.has('batches')
        ? await queryInterface.sequelize.query(
            'SELECT id FROM "batches" WHERE code IN (:codes)',
            { replacements: { codes: seededBatchCodes }, transaction }
          )
        : [[]];
      const batchIds = batchRows.map((r) => r.id);

      // Delete in reverse dependency order
      if (batchIds.length > 0 && subjectIds.length > 0) {
        await safeDelete('classfeeds', {
          batchId: { [Op.in]: batchIds },
          subjectId: { [Op.in]: subjectIds },
        });
      }
      await safeDelete('announcements', { title: { [Op.like]: `${SEED_MARKER}:%` } });
      await safeDelete('notifications', { title: { [Op.like]: `${SEED_MARKER}:%` } });
      await safeDelete('doubts', { ticketCode: { [Op.in]: ['DBT-SEED-001', 'DBT-SEED-002'] } });
      await safeDelete('otps', { email: { [Op.in]: seededEmails }, otp_code: '482910' });

      if (enquiryIds.length > 0) {
        await safeDelete('student_placement_applied', { enquiryId: { [Op.in]: enquiryIds } });
      }
      await safeDelete('job_posts', { jobTitle: { [Op.like]: `${SEED_MARKER}:%` } });

      if (enquiryIds.length > 0 && existingTables.has('userplacementdetails')) {
        const [placementRows] = await queryInterface.sequelize.query(
          'SELECT id FROM "userplacementdetails" WHERE "enquiryId" IN (:enquiryIds)',
          { replacements: { enquiryIds }, transaction }
        );
        const placementIds = placementRows.map((r) => r.id);
        if (placementIds.length > 0) {
          await safeDelete('projects', { userPlacementDetailId: { [Op.in]: placementIds } });
          await safeDelete('certifications', { userPlacementDetailId: { [Op.in]: placementIds } });
          await safeDelete('highereducations', { userPlacementDetailId: { [Op.in]: placementIds } });
          await safeDelete('workexperiences', { userPlacementDetailId: { [Op.in]: placementIds } });
        }
        await safeDelete('userplacementdetails', { enquiryId: { [Op.in]: enquiryIds } });
      }

      if (enquiryIds.length > 0) {
        await safeDelete('attendances', { enquiryId: { [Op.in]: enquiryIds } });
        await safeDelete('feedbacks', { enquiryId: { [Op.in]: enquiryIds } });
      }
      await safeDelete('materials', { title: { [Op.like]: `${SEED_MARKER}:%` } });
      await safeDelete('mockInterviews', { topic: { [Op.like]: `${SEED_MARKER}:%` } });

      if (enquiryIds.length > 0) {
        await safeDelete('assignmentresponses', { enquiryId: { [Op.in]: enquiryIds } });
      }
      await safeDelete('assignments', { title: { [Op.like]: `${SEED_MARKER}:%` } });
      await safeDelete('reviews', { username: { [Op.like]: `${SEED_MARKER}:%` } });

      await safeDelete('billing_payment_history', {
        invoiceNumber: { [Op.in]: ['NQA-SEED-PAY-202601', 'NQA-SEED-PAY-202602'] },
      });
      await safeDelete('billings', {
        invoiceNumber: { [Op.in]: ['NQA-SEED-202601', 'NQA-SEED-202602'] },
      });
      await safeDelete('logs', { title: { [Op.like]: `${SEED_MARKER}:%` } });

      if (enquiryIds.length > 0) {
        await safeDelete('batchstudents', { enquiryId: { [Op.in]: enquiryIds } });
        await safeDelete('enquiries', { id: { [Op.in]: enquiryIds } });
      }

      if (batchIds.length > 0) {
        await safeDelete('batches', { id: { [Op.in]: batchIds } });
      }

      if (userIds.length > 0) {
        await safeDelete('InstructorSubjects', { instructorId: { [Op.in]: userIds } });
        await safeDelete('instructorsProfile', { userId: { [Op.in]: userIds } });
      }

      if (packageIds.length > 0) {
        await safeDelete('PackageSubjects', { packageId: { [Op.in]: packageIds } });
        await safeDelete('packages', { id: { [Op.in]: packageIds } });
      }

      if (subjectIds.length > 0) {
        await safeDelete('subjects', { id: { [Op.in]: subjectIds } });
      }

      if (userIds.length > 0) {
        await safeDelete('users', { id: { [Op.in]: userIds } });
      }

      await transaction.commit();
      console.log('Successfully rolled back all seeded data.');
    } catch (error) {
      await transaction.rollback();
      console.error('Error rolling back seed data:', error);
      throw error;
    }
  },
};
