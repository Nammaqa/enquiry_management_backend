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
