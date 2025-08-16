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
    read_status: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment:
        "Stores read status per participant as JSON string: {userId: timestamp}",
      get() {
        const rawValue = this.getDataValue("read_status");
        try {
          return rawValue ? JSON.parse(rawValue) : {};
        } catch (e) {
          return {};
        }
      },
      set(value) {
        this.setDataValue("read_status", JSON.stringify(value || {}));
      },
    },
    opened_status: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment:
        "Stores opened status per participant as JSON string: {userId: timestamp}",
      get() {
        const rawValue = this.getDataValue("opened_status");
        try {
          return rawValue ? JSON.parse(rawValue) : {};
        } catch (e) {
          return {};
        }
      },
      set(value) {
        this.setDataValue("opened_status", JSON.stringify(value || {}));
      },
    },
    delivered_status: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment:
        "Stores delivered status per participant as JSON string: {userId: timestamp}",
      get() {
        const rawValue = this.getDataValue("delivered_status");
        try {
          return rawValue ? JSON.parse(rawValue) : {};
        } catch (e) {
          return {};
        }
      },
      set(value) {
        this.setDataValue("delivered_status", JSON.stringify(value || {}));
      },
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
        fields: ["timestamp"],
        name: "idx_messages_timestamp",
      },
      {
        fields: ["conversation_id", "timestamp"],
        name: "idx_messages_conversation_timestamp",
      },
      {
        fields: ["created_at"],
        name: "idx_messages_created_at",
      },
    ],
  }
);

export default Message;
