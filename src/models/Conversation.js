import { DataTypes } from 'sequelize';
import sequelize from '../config/sequelize.js';

const Conversation = sequelize.define('conversations', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  last_message_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  timestamps: true,
  underscored: true,
  indexes: [
    {
      fields: ['last_message_at'],
      name: 'idx_conversations_last_message_at',
    },
    {
      fields: ['created_at'],
      name: 'idx_conversations_created_at',
    },
  ],
});

export default Conversation;
