module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Add CSRF token hash column
    await queryInterface.addColumn('sessions', 'csrf_token_hash', {
      type: Sequelize.STRING(64),
      allowNull: true,
      comment: 'CSRF token hash for DB fallback when Redis unavailable'
    });

    // Add index for faster lookups
    await queryInterface.addIndex('sessions', ['csrf_token_hash'], {
      name: 'idx_sessions_csrf_token_hash',
      unique: false
    });

    console.log('✅ Added csrf_token_hash column and index to sessions table');
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeIndex('sessions', 'idx_sessions_csrf_token_hash');
    await queryInterface.removeColumn('sessions', 'csrf_token_hash');
    console.log('✅ Removed csrf_token_hash column and index from sessions table');
  }
};