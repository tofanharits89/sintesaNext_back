import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const SavedQuery = sequelize.define(
  "saved_queries",
  {
    id: {
      type: DataTypes.CHAR(36),
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(255),
      allowNull: false,
      validate: {
        notEmpty: {
          msg: "Query name cannot be empty",
        },
        len: {
          args: [1, 255],
          msg: "Query name must be between 1 and 255 characters",
        },
      },
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
      validate: {
        len: {
          args: [0, 1000],
          msg: "Description must be less than 1000 characters",
        },
      },
    },
    report_params: {
      type: DataTypes.JSON,
      allowNull: false,
      validate: {
        notEmpty: {
          msg: "Report parameters cannot be empty",
        },
        isValidReportParams(value) {
          if (!value || typeof value !== "object") {
            throw new Error("Report parameters must be a valid object");
          }
          // Validate required fields
          const requiredFields = ["tahun", "tipeLaporan", "pembulatan"];
          for (const field of requiredFields) {
            if (!value[field]) {
              throw new Error(`Report parameters must include ${field}`);
            }
          }
        },
      },
    },
    active_filters: {
      type: DataTypes.JSON,
      allowNull: false,
      validate: {
        isArray(value) {
          if (!Array.isArray(value)) {
            throw new Error("Active filters must be an array");
          }
        },
      },
    },
    filter_values: {
      type: DataTypes.JSON,
      allowNull: false,
      validate: {
        isObject(value) {
          if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("Filter values must be a valid object");
          }
        },
      },
    },
    scope: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "general",
      validate: {
        notEmpty: { msg: "Scope is required" },
        len: { args: [1, 32], msg: "Scope must be 1-32 characters" },
        is: {
          args: [/^[a-z0-9_-]+$/i],
          msg: "Scope may only include letters, numbers, underscore, and hyphen",
        },
      },
    },
    user_id: {
      type: DataTypes.CHAR(36),
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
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
    indexes: [
      {
        fields: ["user_id"],
      },
      {
        fields: ["scope"],
      },
      {
        fields: ["created_at"],
      },
      {
        fields: ["name"],
      },
      {
        unique: true,
        fields: ["user_id", "scope", "name"],
        name: "unique_user_scope_query_name",
      },
    ],
    validate: {
      // Custom validation to ensure unique query names per user and scope
      async uniqueNamePerUser() {
        const existingQuery = await SavedQuery.findOne({
          where: {
            user_id: this.user_id,
            scope: this.scope || "general",
            name: this.name,
            id: { [sequelize.Sequelize.Op.ne]: this.id || null },
          },
        });

        if (existingQuery) {
          throw new Error(
            "A query with this name already exists for this user in this scope"
          );
        }
      },
    },
  }
);

// Instance methods
SavedQuery.prototype.toJSON = function () {
  const values = { ...this.get() };
  return {
    id: values.id,
    name: values.name,
    description: values.description,
    reportParams: values.report_params,
    activeFilters: values.active_filters,
    filterValues: values.filter_values,
    userId: values.user_id,
    scope: values.scope || "general",
    createdAt: values.created_at,
    updatedAt: values.updated_at,
  };
};

export default SavedQuery;
