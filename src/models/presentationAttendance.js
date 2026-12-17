module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'PresentationAttendance',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      code: {
        type: DataTypes.STRING(40),
        allowNull: true,
      },
      enquiryId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'enquiries', key: 'id' },
        onDelete: 'SET NULL',
      },
      studentCode: {
        type: DataTypes.STRING(80),
        allowNull: true,
      },
      studentName: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      learnerType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'student',
      },
      batchId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'batches', key: 'id' },
        onDelete: 'SET NULL',
      },
      batchCode: {
        type: DataTypes.STRING(80),
        allowNull: true,
      },
      batchName: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      session: {
        type: DataTypes.STRING(150),
        allowNull: false,
        defaultValue: 'Mini-project demo 1',
      },
      topic: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      sessionDate: {
        type: DataTypes.STRING(32),
        allowNull: false,
      },
      startTime: {
        type: DataTypes.STRING(32),
        allowNull: true,
      },
      recordedSeconds: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      recordedTime: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: '00:00:00',
      },
      durationMinutes: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      groupMembers: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      evidencePhoto: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      status: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      reviewedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
      },
      reviewedByName: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      reviewedAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      comments: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      tableName: 'presentation_attendances',
      freezeTableName: true,
      timestamps: true,
    }
  );
};
