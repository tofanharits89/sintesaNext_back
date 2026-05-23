import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelize from "../config/sequelize.js";
import { hashPassword } from "../utils/password.js";

// Define the User model interface
interface UserModel extends Model<InferAttributes<UserModel>, InferCreationAttributes<UserModel>> {
  // Primary key
  id: CreationOptional<string>;

  // Required fields
  name: string;
  username: string;
  email: string;
  password: string;
  role: "super_admin" | "co_admin" | "kantor_pusat" | "ditpa" | "kanwil_djpb" | "kppn" | "lainnya";

  // Optional fields with defaults
  status: CreationOptional<"active" | "disabled">;
  login_attempts: CreationOptional<number>;

  // Optional fields
  limit_kode_ba?: string | null;
  kdkanwil?: string | null;
  nmkanwil?: string | null;
  kdkppn?: string | null;
  nmkppn?: string | null;
  last_login?: Date | null;
  locked_until?: Date | null;
  allow_multi_session: CreationOptional<boolean>;
  avatar?: string | null;

  // Timestamps (added by Sequelize automatically)
  createdAt: CreationOptional<Date>;
  updatedAt: CreationOptional<Date>;
}

const User = sequelize.define<UserModel>(
  "users",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    username: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
    },
    email: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true,
      validate: {
        isEmail: true,
      },
    },
    password: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    role: {
      type: DataTypes.ENUM(
        "super_admin",
        "co_admin",
        "kantor_pusat",
        "ditpa",
        "kanwil_djpb",
        "kppn",
        "lainnya",
      ),
      allowNull: false,
      defaultValue: "lainnya",
    },
    limit_kode_ba: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    kdkanwil: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmkanwil: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    kdkppn: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmkppn: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM("active", "disabled"),
      defaultValue: "active",
    },
    last_login: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    login_attempts: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    locked_until: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    allow_multi_session: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    avatar: {
      type: DataTypes.STRING(255),
      allowNull: true,
      defaultValue: null,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    hooks: {
      beforeCreate: async (user: UserModel) => {
        // Only hash if password is not already hashed
        if (
          user.password &&
          !user.password.startsWith("$2a$") &&
          !user.password.startsWith("$2b$")
        ) {
          user.password = await hashPassword(user.password);
        }
      },
      beforeUpdate: async (user: UserModel) => {
        // Only hash if password has changed and is not already hashed
        if (
          user.changed("password") &&
          user.password &&
          !user.password.startsWith("$2a$") &&
          !user.password.startsWith("$2b$")
        ) {
          user.password = await hashPassword(user.password);
        }
      },
    },
    // Remove manual indexes - unique constraints on username/email automatically create indexes
    // Foreign key constraints also automatically create indexes
    // PostgreSQL handles many indexes efficiently, relying on automatic index creation
  },
);

// Instance methods
User.prototype.toJSON = function () {
  const values = { ...this.get() };
  delete values.password;
  return values;
};

export default User;
export type { UserModel };
