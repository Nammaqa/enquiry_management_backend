let schemaEnsured = false;
let schemaPromise = null;

async function ensureBatchPortalSchema(sequelize) {
  if (schemaEnsured) return;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    try {
      await sequelize.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_notifications_recipientType') THEN
            CREATE TYPE "enum_notifications_recipientType" AS ENUM ('user', 'enquiry');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_notifications_actorType') THEN
            CREATE TYPE "enum_notifications_actorType" AS ENUM ('user', 'enquiry', 'system');
          END IF;
        END $$;
      `);

      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS notifications (
          id SERIAL PRIMARY KEY,
          "recipientType" "enum_notifications_recipientType" NOT NULL,
          "recipientId" INTEGER NOT NULL,
          "actorType" "enum_notifications_actorType" NOT NULL DEFAULT 'system',
          "actorId" INTEGER NULL,
          "actorName" VARCHAR(120) NULL,
          "batchId" INTEGER NULL REFERENCES batches(id) ON DELETE SET NULL,
          type VARCHAR(64) NOT NULL,
          title VARCHAR(255) NOT NULL,
          message TEXT NOT NULL,
          metadata JSONB NULL,
          "isRead" BOOLEAN NOT NULL DEFAULT false,
          "readAt" TIMESTAMPTZ NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await sequelize.query(`
        CREATE INDEX IF NOT EXISTS idx_notifications_recipient
          ON notifications ("recipientType", "recipientId", "isRead", "createdAt" DESC);
      `);

      // Assignments extra fields
      await sequelize.query(`
        ALTER TABLE assignments
          ADD COLUMN IF NOT EXISTS deliverable VARCHAR(255) NULL,
          ADD COLUMN IF NOT EXISTS instructions TEXT NULL,
          ADD COLUMN IF NOT EXISTS "referenceFileName" VARCHAR(255) NULL,
          ADD COLUMN IF NOT EXISTS "taskType" VARCHAR(32) NULL DEFAULT 'assignment';
      `);

      // Assignment responses score + rubric
      await sequelize.query(`
        ALTER TABLE assignmentresponses
          ADD COLUMN IF NOT EXISTS score DOUBLE PRECISION NULL,
          ADD COLUMN IF NOT EXISTS "rubricScores" JSONB NULL;
      `);

      // Materials category + nullable documentUrl
      await sequelize.query(`
        ALTER TABLE materials
          ADD COLUMN IF NOT EXISTS category VARCHAR(32) NULL DEFAULT 'slides';
      `);
      await sequelize.query(`
        ALTER TABLE materials
          ALTER COLUMN "documentUrl" DROP NOT NULL;
      `).catch(() => {});

      // Mock interviews extra fields & 'requested' status
      await sequelize.query(`
        ALTER TABLE "mockInterviews"
          ADD COLUMN IF NOT EXISTS topic VARCHAR(255) NULL,
          ADD COLUMN IF NOT EXISTS description TEXT NULL,
          ADD COLUMN IF NOT EXISTS "techScore" DOUBLE PRECISION NULL,
          ADD COLUMN IF NOT EXISTS "commScore" DOUBLE PRECISION NULL,
          ADD COLUMN IF NOT EXISTS "probScore" DOUBLE PRECISION NULL;
      `);

      await sequelize.query(`
        ALTER TABLE "mockInterviews"
          ALTER COLUMN "interviewDate" DROP NOT NULL,
          ALTER COLUMN "interviewTime" DROP NOT NULL;
      `).catch(() => {});

      await sequelize.query(`
        ALTER TABLE "mockInterviews"
          ALTER COLUMN score TYPE DOUBLE PRECISION USING score::double precision;
      `).catch(() => {});

      await sequelize.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_mockInterviews_status') THEN
            ALTER TYPE "enum_mockInterviews_status" ADD VALUE IF NOT EXISTS 'requested';
          END IF;
        END $$;
      `);

      // Feedback direction
      await sequelize.query(`
        ALTER TABLE feedbacks
          ADD COLUMN IF NOT EXISTS direction VARCHAR(32) NULL DEFAULT 'student_to_trainer';
      `);

      // Presentation Attendance table
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS presentation_attendances (
          id SERIAL PRIMARY KEY,
          code VARCHAR(40) NULL,
          "enquiryId" INTEGER NULL REFERENCES enquiries(id) ON DELETE SET NULL,
          "studentCode" VARCHAR(80) NULL,
          "studentName" VARCHAR(150) NOT NULL,
          "learnerType" VARCHAR(32) NOT NULL DEFAULT 'student',
          "batchId" INTEGER NULL REFERENCES batches(id) ON DELETE SET NULL,
          "batchCode" VARCHAR(80) NULL,
          "batchName" VARCHAR(255) NULL,
          session VARCHAR(150) NOT NULL DEFAULT 'Mini-project demo 1',
          topic VARCHAR(255) NOT NULL,
          "sessionDate" VARCHAR(32) NOT NULL,
          "startTime" VARCHAR(32) NULL,
          "recordedSeconds" INTEGER NOT NULL DEFAULT 0,
          "recordedTime" VARCHAR(32) NOT NULL DEFAULT '00:00:00',
          "durationMinutes" INTEGER NOT NULL DEFAULT 0,
          "groupMembers" JSONB NOT NULL DEFAULT '[]'::jsonb,
          "evidencePhoto" TEXT NOT NULL,
          notes TEXT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
          "reviewedBy" INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          "reviewedByName" VARCHAR(150) NULL,
          "reviewedAt" TIMESTAMPTZ NULL,
          comments TEXT NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await sequelize.query(`
        CREATE INDEX IF NOT EXISTS idx_presentation_attendances_student_batch
          ON presentation_attendances ("enquiryId", "batchId", status, "createdAt" DESC);
      `);

      // QR Attendance Sessions, Records & Audit Logs
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS attendance_sessions (
          id SERIAL PRIMARY KEY,
          "batchId" INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
          "subjectId" INTEGER NULL REFERENCES subjects(id) ON DELETE SET NULL,
          "packageId" INTEGER NULL,
          "instructorId" INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          "qrToken" VARCHAR(128) NULL,
          "sessionCode" VARCHAR(80) NOT NULL DEFAULT '',
          "previousCodes" JSONB NOT NULL DEFAULT '[]'::jsonb,
          topic TEXT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
          "isActive" BOOLEAN NOT NULL DEFAULT true,
          "sessionDate" DATE DEFAULT CURRENT_DATE,
          "startedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "expiresAt" TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '5 minutes'),
          "closedAt" TIMESTAMPTZ NULL,
          "closedBy" INTEGER NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await sequelize.query(`
        ALTER TABLE attendance_sessions
          ADD COLUMN IF NOT EXISTS "qrToken" VARCHAR(128) NULL,
          ADD COLUMN IF NOT EXISTS "sessionCode" VARCHAR(80) NOT NULL DEFAULT '',
          ADD COLUMN IF NOT EXISTS "previousCodes" JSONB NOT NULL DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
          ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true,
          ADD COLUMN IF NOT EXISTS "sessionDate" DATE DEFAULT CURRENT_DATE,
          ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMPTZ NULL,
          ADD COLUMN IF NOT EXISTS "closedBy" INTEGER NULL;
      `).catch(() => {});

      await sequelize.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_sessions_qr_token
          ON attendance_sessions ("qrToken")
          WHERE "qrToken" IS NOT NULL;
      `).catch(() => {});

      await sequelize.query(`
        CREATE INDEX IF NOT EXISTS idx_attendance_sessions_batch_status
          ON attendance_sessions ("batchId", status, "createdAt" DESC);
      `).catch(() => {});

      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS attendance_records (
          id SERIAL PRIMARY KEY,
          "sessionId" INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
          "batchId" INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
          "subjectId" INTEGER NULL REFERENCES subjects(id) ON DELETE SET NULL,
          "packageId" INTEGER NULL,
          "enquiryId" INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
          "studentName" VARCHAR(150) NULL,
          "studentEmail" VARCHAR(255) NULL,
          "subjectName" VARCHAR(150) NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'PRESENT',
          "markedBy" VARCHAR(48) NOT NULL DEFAULT 'qr_scan',
          "sessionDate" DATE DEFAULT CURRENT_DATE,
          "markedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "correctedBy" INTEGER NULL,
          "correctedAt" TIMESTAMPTZ NULL,
          notes TEXT NULL,
          latitude DOUBLE PRECISION NULL,
          longitude DOUBLE PRECISION NULL,
          "locationAccuracy" DOUBLE PRECISION NULL,
          "locationAddress" TEXT NULL,
          "studentIdentifierInput" VARCHAR(150) NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await sequelize.query(`
        ALTER TABLE attendance_records
          ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NULL,
          ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NULL,
          ADD COLUMN IF NOT EXISTS "locationAccuracy" DOUBLE PRECISION NULL,
          ADD COLUMN IF NOT EXISTS "locationAddress" TEXT NULL,
          ADD COLUMN IF NOT EXISTS "studentIdentifierInput" VARCHAR(150) NULL;
      `).catch(() => {});

      await sequelize.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_records_session_enquiry
          ON attendance_records ("sessionId", "enquiryId");
      `).catch(() => {});

      await sequelize.query(`
        CREATE INDEX IF NOT EXISTS idx_attendance_records_enquiry_batch
          ON attendance_records ("enquiryId", "batchId", "sessionDate" DESC);
      `).catch(() => {});

      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS attendance_audit_logs (
          id SERIAL PRIMARY KEY,
          "recordId" INTEGER NULL REFERENCES attendance_records(id) ON DELETE SET NULL,
          "sessionId" INTEGER NULL REFERENCES attendance_sessions(id) ON DELETE SET NULL,
          "batchId" INTEGER NOT NULL,
          "subjectId" INTEGER NULL,
          "enquiryId" INTEGER NOT NULL,
          "previousStatus" VARCHAR(32) NULL,
          "newStatus" VARCHAR(32) NOT NULL,
          reason TEXT NOT NULL,
          "changedById" INTEGER NULL,
          "changedByName" VARCHAR(150) NULL,
          "changedByRole" VARCHAR(50) NULL,
          metadata JSONB NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await sequelize.query(`
        CREATE INDEX IF NOT EXISTS idx_attendance_audit_logs_created
          ON attendance_audit_logs ("createdAt" DESC, "batchId", "enquiryId");
      `).catch(() => {});

      schemaEnsured = true;
    } catch (err) {
      console.error('ensureBatchPortalSchema warning:', err.message);
    } finally {
      schemaPromise = null;
    }
  })();

  return schemaPromise;
}

module.exports = { ensureBatchPortalSchema };
