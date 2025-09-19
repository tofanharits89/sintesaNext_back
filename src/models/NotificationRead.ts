import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the NotificationRead model interface
interface NotificationReadModel extends Model<InferAttributes<NotificationReadModel>, InferCreationAttributes<NotificationReadModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required foreign keys
  notification_id: string;
  user_id: string;
  
  // Optional fields with defaults
  read_at: CreationOptional<Date>;
  
  // Timestamps (handled by Sequelize)
  readonly created_at: CreationOptional<Date>;
  readonly updated_at: CreationOptional<Date>;
}

const NotificationRead = sequelize.define<NotificationReadModel>(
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
    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
    updated_at: {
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
export type { NotificationReadModel };