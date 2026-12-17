module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'AttendanceSession',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      batchId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'batches', key: 'id' },
        onDelete: 'CASCADE',
      },
      subjectId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'subjects', key: 'id' },
        onDelete: 'SET NULL',
      },
      packageId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      instructorId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
      },
      qrToken: {
        type: DataTypes.STRING(128),
        allowNull: true,
        unique: true,
      },
      sessionCode: {
        type: DataTypes.STRING(80),
        allowNull: false,
      },
      previousCodes: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      topic: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      status: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'ACTIVE',
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      sessionDate: {
        type: DataTypes.DATEONLY,
        allowNull: true,
        defaultValue: DataTypes.NOW,
      },
      startedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      closedAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      closedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
    },
    {
      tableName: 'attendance_sessions',
      freezeTableName: true,
      timestamps: true,
    }
  );
};
