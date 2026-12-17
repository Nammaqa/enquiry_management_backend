module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'AttendanceRecord',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      sessionId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'attendance_sessions', key: 'id' },
        onDelete: 'CASCADE',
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
      enquiryId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'enquiries', key: 'id' },
        onDelete: 'CASCADE',
      },
      studentName: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      studentEmail: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      subjectName: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      status: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'PRESENT',
      },
      markedBy: {
        type: DataTypes.STRING(48),
        allowNull: false,
        defaultValue: 'qr_scan',
      },
      sessionDate: {
        type: DataTypes.DATEONLY,
        allowNull: true,
        defaultValue: DataTypes.NOW,
      },
      markedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      correctedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      correctedAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      latitude: {
        type: DataTypes.DOUBLE,
        allowNull: true,
      },
      longitude: {
        type: DataTypes.DOUBLE,
        allowNull: true,
      },
      locationAccuracy: {
        type: DataTypes.DOUBLE,
        allowNull: true,
      },
      locationAddress: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      studentIdentifierInput: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
    },
    {
      tableName: 'attendance_records',
      freezeTableName: true,
      timestamps: true,
      indexes: [
        {
          unique: true,
          fields: ['sessionId', 'enquiryId'],
          name: 'uq_attendance_records_session_enquiry',
        },
      ],
    }
  );
};
