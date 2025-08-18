import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const MenuUsage = sequelize.define(
  "menu_usage",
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
    menu: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    submenu: {
      type: DataTypes.STRING(150),
      allowNull: true,
    },
    path: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    ip_address: {
      type: DataTypes.STRING(45),
      allowNull: true,
    },
  },
  {
    tableName: "menu_usage",
    timestamps: true,
    underscored: true,
    indexes: [
      { fields: ["menu"] },
      { fields: ["submenu"] },
      { fields: ["created_at"] },
      { fields: ["user_id", "created_at"] },
    ],
  }
);

export default MenuUsage;

