import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

/**
 * Carisatker Model - Handles job seeker data and career-related functionality
 * Represents organizational units and departments in the system
 */
interface CarisatkerModel extends Model<InferAttributes<CarisatkerModel>, InferCreationAttributes<CarisatkerModel>> {
  kdsatker: string; // Primary key - organizational unit code
  nmsatker: string; // Organizational unit name
  email?: CreationOptional<string>; // Satker email
  kddept?: CreationOptional<string>; // Department code
  nmdept?: CreationOptional<string>; // Department name
  kdunit?: CreationOptional<string>; // Unit code
  nmunit?: CreationOptional<string>; // Unit name
  kddekon?: CreationOptional<string>; // Kewenangan code (dekonsentrasi)
  nmdekon?: CreationOptional<string>; // Kewenangan name
  kdkanwil?: CreationOptional<string>; // Kanwil code
  nmkanwil?: CreationOptional<string>; // Kanwil name
  kdsubunit?: CreationOptional<string>; // Sub-unit code
  nmsubunit?: CreationOptional<string>; // Sub-unit name
  kdprogram?: CreationOptional<string>; // Program code
  nmprogram?: CreationOptional<string>; // Program name
  kdgiat?: CreationOptional<string>; // Activity code
  nmgiat?: CreationOptional<string>; // Activity name
  kdoutput?: CreationOptional<string>; // Output code
  nmoutput?: CreationOptional<string>; // Output name
  kdsoutput?: CreationOptional<string>; // Sub-output code
  nmsoutput?: CreationOptional<string>; // Sub-output name
  kdkmpnen?: CreationOptional<string>; // Component code
  nmkmpnen?: CreationOptional<string>; // Component name
  kdskmpnen?: CreationOptional<string>; // Sub-component code
  nmskmpnen?: CreationOptional<string>; // Sub-component name
  kdakun?: CreationOptional<string>; // Account code
  nmakun?: CreationOptional<string>; // Account name
  kdkelompok?: CreationOptional<string>; // Group code
  nmkelompok?: CreationOptional<string>; // Group name
  kdjnsbelanja?: CreationOptional<string>; // Expenditure type code
  nmjnsbelanja?: CreationOptional<string>; // Expenditure type name
  kdkppn?: CreationOptional<string>; // KPPN code
  nmkppn?: CreationOptional<string>; // KPPN name
  kdlokasi?: CreationOptional<string>; // Location code
  nmlokasi?: CreationOptional<string>; // Location name
  kdkabkota?: CreationOptional<string>; // City/Regency code
  nmkabkota?: CreationOptional<string>; // City/Regency name
  kdprop?: CreationOptional<string>; // Province code
  nmprop?: CreationOptional<string>; // Province name
  tglsahkppn?: CreationOptional<Date>; // KPPN validation date
  tglsahkanwil?: CreationOptional<Date>; // Regional validation date
  tglsahpusat?: CreationOptional<Date>; // Central validation date
  thang?: CreationOptional<string>; // Budget year
  kpa?: CreationOptional<string>; // Kuasa Pengguna Anggaran
  bendahara?: CreationOptional<string>; // Bendahara
  ppspm?: CreationOptional<string>; // PPSPM
  npwp?: CreationOptional<string>; // NPWP
  statusblu?: CreationOptional<string>; // Status BLU (0/1)
  kdjendok?: CreationOptional<string>; // Kode jenis dokumen
  kdib?: CreationOptional<string>; // IB code
  nmib?: CreationOptional<string>; // IB name
  kdro?: CreationOptional<string>; // RO code
  nmro?: CreationOptional<string>; // RO name
  kdkomponen?: CreationOptional<string>; // Component code (alternative)
  nmkomponen?: CreationOptional<string>; // Component name (alternative)
  kdsub?: CreationOptional<string>; // Sub code
  nmsub?: CreationOptional<string>; // Sub name
  kddetil?: CreationOptional<string>; // Detail code
  nmdetil?: CreationOptional<string>; // Detail name
  kdsdetil?: CreationOptional<string>; // Sub-detail code
  nmsdetil?: CreationOptional<string>; // Sub-detail name
}

const Carisatker = sequelize.define<CarisatkerModel>(
  "carisatker",
  {
    kdsatker: {
      type: DataTypes.STRING(50),
      primaryKey: true,
      allowNull: false,
      comment: "Organizational unit code - Primary identifier",
    },
    nmsatker: {
      type: DataTypes.STRING(255),
      allowNull: false,
      comment: "Organizational unit name",
    },
    email: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Satker email",
    },
    kddept: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Department code",
    },
    nmdept: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Department name",
    },
    kdunit: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Unit code",
    },
    nmunit: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Unit name",
    },
    kddekon: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Kewenangan code (dekonsentrasi)",
    },
    nmdekon: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Kewenangan name",
    },
    kdkanwil: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Kanwil code",
    },
    nmkanwil: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Kanwil name",
    },
    kdsubunit: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Sub-unit code",
    },
    nmsubunit: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Sub-unit name",
    },
    kdprogram: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Program code",
    },
    nmprogram: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Program name",
    },
    kdgiat: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Activity code",
    },
    nmgiat: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Activity name",
    },
    kdoutput: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Output code",
    },
    nmoutput: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Output name",
    },
    kdsoutput: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Sub-output code",
    },
    nmsoutput: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Sub-output name",
    },
    kdkmpnen: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Component code",
    },
    nmkmpnen: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Component name",
    },
    kdskmpnen: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Sub-component code",
    },
    nmskmpnen: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Sub-component name",
    },
    kdakun: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Account code",
    },
    nmakun: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Account name",
    },
    kdkelompok: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Group code",
    },
    nmkelompok: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Group name",
    },
    kdjnsbelanja: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Expenditure type code",
    },
    nmjnsbelanja: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Expenditure type name",
    },
    kdkppn: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "KPPN code",
    },
    nmkppn: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "KPPN name",
    },
    kdlokasi: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Location code",
    },
    nmlokasi: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Location name",
    },
    kdkabkota: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "City/Regency code",
    },
    nmkabkota: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "City/Regency name",
    },
    kdprop: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Province code",
    },
    nmprop: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Province name",
    },
    tglsahkppn: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "KPPN validation date",
    },
    tglsahkanwil: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Regional validation date",
    },
    tglsahpusat: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Central validation date",
    },
    thang: {
      type: DataTypes.STRING(4),
      allowNull: true,
      comment: "Budget year",
    },
    kpa: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Kuasa Pengguna Anggaran",
    },
    bendahara: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Bendahara",
    },
    ppspm: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "PPSPM",
    },
    npwp: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "NPWP",
    },
    statusblu: {
      type: DataTypes.STRING(5),
      allowNull: true,
      comment: "Status BLU (0/1)",
    },
    kdjendok: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Kode jenis dokumen",
    },
    kdib: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "IB code",
    },
    nmib: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "IB name",
    },
    kdro: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "RO code",
    },
    nmro: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "RO name",
    },
    kdkomponen: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Component code (alternative)",
    },
    nmkomponen: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Component name (alternative)",
    },
    kdsub: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Sub code",
    },
    nmsub: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Sub name",
    },
    kddetil: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Detail code",
    },
    nmdetil: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Detail name",
    },
    kdsdetil: {
      type: DataTypes.STRING(50),
      allowNull: true,
      comment: "Sub-detail code",
    },
    nmsdetil: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Sub-detail name",
    },
  },
  {
    tableName: "carisatker",
    timestamps: false, // No created_at/updated_at fields
    underscored: true, // Use snake_case for field names
    indexes: [
      {
        name: "idx_carisatker_kdsatker",
        fields: ["kdsatker"],
        unique: true,
      },
      {
        name: "idx_carisatker_nmsatker",
        fields: ["nmsatker"],
      },
      {
        name: "idx_carisatker_kddept",
        fields: ["kddept"],
      },
      {
        name: "idx_carisatker_kdunit",
        fields: ["kdunit"],
      },
      {
        name: "idx_carisatker_thang",
        fields: ["thang"],
      },
    ],
    comment: "Organizational units and departments for job seeker data and career-related functionality",
  }
);

export default Carisatker;
export type { CarisatkerModel };