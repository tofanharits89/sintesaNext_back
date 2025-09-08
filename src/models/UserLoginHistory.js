import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const UserLoginHistory = sequelize.define(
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
