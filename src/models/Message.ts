import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional, Op } from "sequelize";
import sequelize from '../config/sequelize.js';

// Define types for JSON fields
interface ReadStatus {
  [userId: string]: string; // timestamp as ISO string
}

interface DeliveredStatus {
  [userId: string]: string; // timestamp as ISO string
}

// Define the Message model interface
interface MessageModel extends Model<InferAttributes<MessageModel>, InferCreationAttributes<MessageModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  conversation_id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  timestamp: Date;
  sequence: number;
  
  // Optional fields with defaults
  sender_type: CreationOptional<"user" | "admin">;
  read_status: CreationOptional<ReadStatus>;
  delivered_status: CreationOptional<DeliveredStatus>;
  
  // Optional fields
  message_hash?: string | null;
  client_timestamp?: Date | null;
}

const Message = sequelize.define<MessageModel>(
  "messages",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    conversation_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "conversations",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    sender_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    recipient_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    sender_type: {
      type: DataTypes.ENUM("user", "admin"),
      defaultValue: "user",
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    timestamp: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    sequence: {
      type: DataTypes.BIGINT,
      allowNull: false,
      defaultValue: 0,
      comment: 'Sequential number for message ordering within conversation'
    },
    message_hash: {
      type: DataTypes.STRING(64),
      allowNull: true,
      comment: 'Hash for deduplication'
    },
    client_timestamp: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: 'Timestamp from client for ordering reference'
    },
    // JSON columns (post-migration). Sequelize will read/write native JSON.
    read_status: {
      type: DataTypes.JSON,
      allowNull: true,
      comment: "Stores read status per participant as JSON object: {userId: timestamp}",
      defaultValue: {},
    },
    delivered_status: {
      type: DataTypes.JSON,
      allowNull: true,
      comment: "Stores delivered status per participant as JSON object: {userId: timestamp}",
      defaultValue: {},
    },
  },
  {
    timestamps: true, // Using standard created_at/updated_at
    underscored: true,
    indexes: [
      {
        fields: ["conversation_id"],
        name: "idx_messages_conversation_id",
      },
      {
        fields: ["sender_id"],
        name: "idx_messages_sender_id",
      },
      {
        fields: ["created_at"],
        name: "idx_messages_created_at",
      },
      {
        // Optimized chronological retrieval within a conversation
        fields: ["conversation_id", "created_at"],
        name: "idx_messages_conv_created",
      },
      {
        // Sequence-based ordering within conversation
        fields: ["conversation_id", "sequence"],
        name: "idx_messages_conv_sequence",
      },
      {
        // Message hash for deduplication
        fields: ["message_hash"],
        name: "idx_messages_hash",
        unique: true,
        where: {
          message_hash: {
            [Op.ne]: null
          }
        }
      },
    ],
  },
);

export default Message;
export type { MessageModel, ReadStatus, DeliveredStatus };