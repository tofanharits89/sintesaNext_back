import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the MenuUsage model interface
interface MenuUsageModel extends Model<InferAttributes<MenuUsageModel>, InferCreationAttributes<MenuUsageModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  user_id: string;
  menu: string;
  
  // Optional fields
  submenu: CreationOptional<string | null>;
  path: CreationOptional<string | null>;
  ip_address: CreationOptional<string | null>;
  
  // Timestamps (handled by Sequelize automatically)
  created_at: CreationOptional<Date>;
  updated_at: CreationOptional<Date>;
}

const MenuUsage = sequelize.define<MenuUsageModel>(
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
    // Explicitly include timestamp columns so they are selected and serialized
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
    tableName: "menu_usage",
    timestamps: true,
    underscored: true,
    indexes: [
      { fields: ["menu"] },
      { fields: ["submenu"] },
      { fields: ["created_at"] },
      { fields: ["user_id", "created_at"] },
    ],
  },
);

export default MenuUsage;
export type { MenuUsageModel };