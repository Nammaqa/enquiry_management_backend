module.exports = (sequelize, DataTypes) => {
  return sequelize.define(
    'Notification',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      recipientType: {
        type: DataTypes.ENUM('user', 'enquiry'),
        allowNull: false,
      },
      recipientId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      actorType: {
        type: DataTypes.ENUM('user', 'enquiry', 'system'),
        allowNull: false,
        defaultValue: 'system',
      },
      actorId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      actorName: {
        type: DataTypes.STRING(120),
        allowNull: true,
      },
      batchId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'batches', key: 'id' },
        onDelete: 'SET NULL',
      },
      type: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      title: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      message: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      isRead: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      readAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      tableName: 'notifications',
      freezeTableName: true,
      timestamps: true,
    }
  );
};
