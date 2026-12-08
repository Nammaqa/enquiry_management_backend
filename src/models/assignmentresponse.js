module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'AssignmentResponse',
    {
      assignmentId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'assignments', key: 'id' },
      },
      batchId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'batches', key: 'id' },
      },
      enquiryId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'enquiries', key: 'id' },
      },
      submittedOn: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      submissionNotes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      // submissionFiles: Stores multiple Cloudinary URLs as a JSON array
      submissionFiles: {
        type: DataTypes.JSON,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM('assigned', 'submitted', 'reviewed'),
        defaultValue: 'assigned',
      },
      reviewedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
      },
      reviewedOn: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      instructorComments: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      score: {
        type: DataTypes.FLOAT,
        allowNull: true,
      },
      rubricScores: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
    },
    {
      tableName: 'assignmentresponses',
      freezeTableName: true,
    }
  );
};
