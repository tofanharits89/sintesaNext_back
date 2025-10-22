import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional, Op } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the SavedQuery model interface
interface SavedQueryModel extends Model<InferAttributes<SavedQueryModel>, InferCreationAttributes<SavedQueryModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  name: string;
  report_params: Record<string, any>;
  active_filters: any[];
  filter_values: Record<string, any>;
  user_id: string;
  
  // Optional fields with defaults
  scope: CreationOptional<string>;
  
  // Optional fields
  description?: string | null;
  
  // Timestamps
  created_at: CreationOptional<Date>;
  updated_at: CreationOptional<Date>;
}

const SavedQuery = sequelize.define<SavedQueryModel>(
  "saved_queries",
  {
    id: {
      type: DataTypes.UUID,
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
        isValidReportParams(value: any) {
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
        isValidArray(value: any) {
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
        isValidObject(value: any) {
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
      type: DataTypes.UUID,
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
      },
    ],
    validate: {
      // Custom validation to ensure unique query names per user and scope
      async uniqueNamePerUser(this: SavedQueryModel) {
        const where: any = {
          user_id: this.user_id,
          scope: this.scope || "general",
          name: this.name,
        };
        if (this.id) {
          where.id = { [Op.ne]: this.id };
        }
        const existingQuery = await SavedQuery.findOne({
          where,
        });

        if (existingQuery) {
          throw new Error("A query with this name already exists for this user in this scope");
        }
      },
    },
  },
);

// Instance methods
SavedQuery.prototype.toJSON = function () {
  const values = { ...this.get() };
  
  // Ensure active_filters is always an array (handle cases where it might be a string)
  let activeFilters = values.active_filters;
  if (typeof activeFilters === 'string') {
    try {
      activeFilters = JSON.parse(activeFilters);
    } catch (e) {
      activeFilters = [];
    }
  }
  if (!Array.isArray(activeFilters)) {
    activeFilters = [];
  }
  
  // Ensure report_params is properly handled as an object
  let reportParams = values.report_params;
  
  // Handle different possible formats of report_params
  if (reportParams === null || reportParams === undefined) {
    reportParams = {};
  } else if (typeof reportParams === 'string') {
    try {
      reportParams = JSON.parse(reportParams);
    } catch (e) {
      console.error('Failed to parse report_params JSON:', e);
      reportParams = {};
    }
  } else if (typeof reportParams !== 'object') {
    console.warn('report_params is not an object or string:', typeof reportParams, reportParams);
    reportParams = {};
  }
  
  // Ensure we have a valid object with the expected structure
  if (!reportParams || typeof reportParams !== 'object') {
    reportParams = {};
  }
  
  // Ensure filter_values is properly handled as an object
  let filterValues = values.filter_values;
  
  // Handle different possible formats of filter_values
  if (filterValues === null || filterValues === undefined) {
    filterValues = {};
  } else if (typeof filterValues === 'string') {
    try {
      filterValues = JSON.parse(filterValues);
    } catch (e) {
      console.error('Failed to parse filter_values JSON:', e);
      filterValues = {};
    }
  } else if (typeof filterValues !== 'object') {
    console.warn('filter_values is not an object or string:', typeof filterValues, filterValues);
    filterValues = {};
  }
  
  // Ensure we have a valid object with the expected structure
  if (!filterValues || typeof filterValues !== 'object') {
    filterValues = {};
  }
  
  return {
    id: values.id,
    name: values.name,
    description: values.description,
    reportParams: reportParams,
    activeFilters: activeFilters,
    filterValues: filterValues,
    userId: values.user_id,
    scope: values.scope || "general",
    createdAt: values.created_at,
    updatedAt: values.updated_at,
  };
};

export default SavedQuery;
export type { SavedQueryModel };