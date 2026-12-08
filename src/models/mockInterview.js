module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'MockInterview',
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
      enquiryId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'enquiries', key: 'id' },
        onDelete: 'CASCADE',
      },
      instructorId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      studentName: {
        type: DataTypes.STRING(100),
        allowNull: false,
      },
      studentEmail: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      topic: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      interviewDate: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      interviewTime: {
        type: DataTypes.TIME,
        allowNull: true,
      },
      mode: {
        type: DataTypes.ENUM('online', 'offline'),
        allowNull: false,
        defaultValue: 'online',
      },
      interviewLink: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      documentUpload: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM('requested', 'scheduled', 'attended', 'not-attended', 'cancelled'),
        defaultValue: 'scheduled',
        allowNull: false,
      },
      feedback: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      score: {
        type: DataTypes.FLOAT,
        allowNull: true,
        validate: {
          min: 0,
          max: 10,
        },
      },
      techScore: {
        type: DataTypes.FLOAT,
        allowNull: true,
      },
      commScore: {
        type: DataTypes.FLOAT,
        allowNull: true,
      },
      probScore: {
        type: DataTypes.FLOAT,
        allowNull: true,
      },
      outOf: {
        type: DataTypes.INTEGER,
        defaultValue: 10,
      },
      createdAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
      updatedAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: 'mockInterviews',
      timestamps: true,
    }
  );
};
