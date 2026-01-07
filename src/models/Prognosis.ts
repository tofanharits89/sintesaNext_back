import {
    DataTypes,
    Model,
    InferAttributes,
    InferCreationAttributes,
} from "sequelize";
import sequelize from "../config/sequelizeMonev.js";

/**
 * Prognosis Model - maps to prognosis.mapping_ba_long
 * This table stores historical and budget data for prognosis analysis.
 */
interface PrognosisModel
    extends Model<InferAttributes<PrognosisModel>, InferCreationAttributes<PrognosisModel>> {
    kddept: string | null;
    nmdept: string | null;
    tahun: string;
    jenbel: string | null;
    pagu: number | null;
    real1: number | null;
    real2: number | null;
    real3: number | null;
    real4: number | null;
    real5: number | null;
    real6: number | null;
    real7: number | null;
    real8: number | null;
    real9: number | null;
    real10: number | null;
    real11: number | null;
    real12: number | null;
}

const Prognosis = sequelize.define<PrognosisModel>(
    "mapping_ba_long",
    {
        kddept: {
            type: DataTypes.CHAR(3),
            allowNull: true,
            comment: "Kode Kementerian/Lembaga",
        },
        nmdept: {
            type: DataTypes.STRING(250),
            allowNull: true,
            comment: "Nama Kementerian/Lembaga",
        },
        tahun: {
            type: DataTypes.STRING(4),
            allowNull: false,
            comment: "Tahun Anggaran",
        },
        jenbel: {
            type: DataTypes.STRING(2),
            allowNull: true,
            comment: "Jenis Belanja",
        },
        pagu: {
            type: DataTypes.DECIMAL(20, 2),
            allowNull: true,
            comment: "Pagu Anggaran",
        },
        real1: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Januari" },
        real2: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Februari" },
        real3: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Maret" },
        real4: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi April" },
        real5: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Mei" },
        real6: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Juni" },
        real7: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Juli" },
        real8: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Agustus" },
        real9: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi September" },
        real10: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Oktober" },
        real11: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi November" },
        real12: { type: DataTypes.DECIMAL(20, 2), allowNull: true, comment: "Realisasi Desember" },
    },
    {
        schema: "prognosis",
        tableName: "mapping_ba_long",
        timestamps: false,
        freezeTableName: true,
        indexes: [
            {
                name: "idx_kddept",
                fields: ["kddept"],
            },
            {
                name: "idx_tahun",
                fields: ["tahun"],
            },
        ],
    },
);

// This table doesn't have a single primary key defined in the SQL
Prognosis.removeAttribute("id");

export default Prognosis;
export type { PrognosisModel };
