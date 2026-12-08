'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tableDesc = await queryInterface.describeTable('enquiries');
    if (!tableDesc.isUnpaidIntern) {
      await queryInterface.addColumn('enquiries', 'isUnpaidIntern', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
    }
  },

  async down(queryInterface) {
    const tableDesc = await queryInterface.describeTable('enquiries');
    if (tableDesc.isUnpaidIntern) {
      await queryInterface.removeColumn('enquiries', 'isUnpaidIntern');
    }
  },
};
