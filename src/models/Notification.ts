import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the Notification model interface
interface NotificationModel extends Model<InferAttributes<NotificationModel>, InferCreationAttributes<NotificationModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  title: string;
  message: string;
  sender_id: string;
  
  // Optional fields with defaults
  type: CreationOptional<"info" | "warning" | "success" | "error">;
  priority: CreationOptional<"low" | "medium" | "high">;
  
  // Optional fields
  recipients?: string | string[] | "all" | null;
  expires_at?: Date | null;
}

const Notification = sequelize.define<NotificationModel>(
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
          return JSON.parse(value as string);
        } catch {
          return [];
        }
      },
      set(value: string | string[] | "all") {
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
export type { NotificationModel };