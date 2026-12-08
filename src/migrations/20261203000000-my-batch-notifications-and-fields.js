'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(`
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

    await queryInterface.createTable('notifications', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      recipientType: { type: Sequelize.ENUM('user', 'enquiry'), allowNull: false },
      recipientId: { type: Sequelize.INTEGER, allowNull: false },
      actorType: { type: Sequelize.ENUM('user', 'enquiry', 'system'), allowNull: false, defaultValue: 'system' },
      actorId: { type: Sequelize.INTEGER, allowNull: true },
      actorName: { type: Sequelize.STRING(120), allowNull: true },
      batchId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'batches', key: 'id' },
        onDelete: 'SET NULL',
      },
      type: { type: Sequelize.STRING(64), allowNull: false },
      title: { type: Sequelize.STRING(255), allowNull: false },
      message: { type: Sequelize.TEXT, allowNull: false },
      metadata: { type: Sequelize.JSONB, allowNull: true },
      isRead: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      readAt: { type: Sequelize.DATE, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    }).catch(() => {});

    await queryInterface.sequelize.query(`
      ALTER TABLE assignments
        ADD COLUMN IF NOT EXISTS deliverable VARCHAR(255) NULL,
        ADD COLUMN IF NOT EXISTS instructions TEXT NULL,
        ADD COLUMN IF NOT EXISTS "referenceFileName" VARCHAR(255) NULL,
        ADD COLUMN IF NOT EXISTS "taskType" VARCHAR(32) NULL DEFAULT 'assignment';
      ALTER TABLE assignmentresponses
        ADD COLUMN IF NOT EXISTS score DOUBLE PRECISION NULL,
        ADD COLUMN IF NOT EXISTS "rubricScores" JSONB NULL;
      ALTER TABLE materials
        ADD COLUMN IF NOT EXISTS category VARCHAR(32) NULL DEFAULT 'slides';
      ALTER TABLE "mockInterviews"
        ADD COLUMN IF NOT EXISTS topic VARCHAR(255) NULL,
        ADD COLUMN IF NOT EXISTS description TEXT NULL,
        ADD COLUMN IF NOT EXISTS "techScore" DOUBLE PRECISION NULL,
        ADD COLUMN IF NOT EXISTS "commScore" DOUBLE PRECISION NULL,
        ADD COLUMN IF NOT EXISTS "probScore" DOUBLE PRECISION NULL;
      ALTER TABLE feedbacks
        ADD COLUMN IF NOT EXISTS direction VARCHAR(32) NULL DEFAULT 'student_to_trainer';
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('notifications').catch(() => {});
  },
};
