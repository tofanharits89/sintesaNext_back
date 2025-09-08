import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const Notification = sequelize.define(
  "notifications",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    title: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    message: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    type: {
      type: DataTypes.ENUM("info", "warning", "success", "error"),
      defaultValue: "info",
    },
    priority: {
      type: DataTypes.ENUM("low", "medium", "high"),
      defaultValue: "medium",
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
    recipients: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: 'JSON array of user IDs or "all" for broadcast',
      get() {
        const value = this.getDataValue("recipients");
        if (value === "all") return "all";
        try {
          return JSON.parse(value);
        } catch {
          return [];
        }
      },
      set(value) {
        if (value === "all") {
          this.setDataValue("recipients", "all");
        } else {
          this.setDataValue("recipients", JSON.stringify(value));
        }
      },
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    indexes: [
      {
        fields: ["sender_id", "created_at"], // Composite for sender's notifications by date
      },
      {
        fields: ["type", "priority"], // Composite for filtering notifications
      },
      {
        fields: ["expires_at"], // Keep for cleanup queries
      },
    ],
  },
);

export default Notification;
