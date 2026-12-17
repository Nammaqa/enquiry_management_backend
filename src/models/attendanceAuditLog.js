module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'AttendanceAuditLog',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      recordId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'attendance_records', key: 'id' },
        onDelete: 'SET NULL',
      },
      sessionId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'attendance_sessions', key: 'id' },
        onDelete: 'SET NULL',
      },
      batchId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      subjectId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      enquiryId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      previousStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
      },
      newStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
      },
      reason: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      changedById: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      changedByName: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      changedByRole: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
    },
    {
      tableName: 'attendance_audit_logs',
      freezeTableName: true,
      timestamps: true,
      updatedAt: false,
    }
  );
};
