import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the UserLoginHistory model interface
interface UserLoginHistoryModel extends Model<InferAttributes<UserLoginHistoryModel>, InferCreationAttributes<UserLoginHistoryModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  user_id: string;
  login_timestamp: CreationOptional<Date>;
  
  // Optional fields
  ip_address: CreationOptional<string | null>;
  user_agent: CreationOptional<string | null>;
  location: CreationOptional<string | null>;
  
  // Timestamps (handled by Sequelize)
  readonly created_at: CreationOptional<Date>;
  readonly updated_at: CreationOptional<Date>;
}

const UserLoginHistory = sequelize.define<UserLoginHistoryModel>(
  "user_login_history",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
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
    login_timestamp: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    ip_address: {
      type: DataTypes.STRING(45),
      allowNull: true,
    },
    user_agent: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    location: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Resolved geolocation string (e.g., City, Region, CC)",
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: "user_login_history",
    indexes: [
      {
        fields: ["user_id"],
      },
      {
        fields: ["login_timestamp"],
      },
    ],
  },
);

export default UserLoginHistory;
export type { UserLoginHistoryModel };