import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const NotificationRead = sequelize.define(
  "notification_reads",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    notification_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "notifications",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    read_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    indexes: [
      {
        fields: ["notification_id", "user_id"],
        unique: true,
      },
      // Removed redundant single-field indexes - unique constraint covers both fields
      // Foreign key constraints automatically create necessary indexes
    ],
  },
);

export default NotificationRead;
