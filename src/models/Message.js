import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const Message = sequelize.define(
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
    // JSON columns (post-migration). Sequelize will read/write native JSON.
    read_status: {
      type: DataTypes.JSON,
      allowNull: true,
      comment:
        "Stores read status per participant as JSON object: {userId: timestamp}",
      defaultValue: {},
    },
    opened_status: {
      type: DataTypes.JSON,
      allowNull: true,
      comment:
        "Stores opened status per participant as JSON object: {userId: timestamp}",
      defaultValue: {},
    },
    delivered_status: {
      type: DataTypes.JSON,
      allowNull: true,
      comment:
        "Stores delivered status per participant as JSON object: {userId: timestamp}",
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
    ],
  }
);

export default Message;
