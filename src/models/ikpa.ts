import {
    DataTypes,
    Model,
    InferAttributes,
    InferCreationAttributes,
    CreationOptional,
} from "sequelize";
import sequelize from "../config/sequelizeMonev";

/**
 * Ikpa Model - maps to db_ikpa
 */
interface IkpaModel
    extends Model<InferAttributes<IkpaModel>, InferCreationAttributes<IkpaModel>> {
    id: CreationOptional<number>;
    kanwil?: string | null;
    nota_dinas?: string | null;
    kppn?: string | null;
    satker?: string | null;
    indikator?: string | null;
    dokumen?: string | null;
    status?: string | null;
    tanggal?: Date | null;
    keterangan?: string | null;
    created_at?: CreationOptional<Date | null>;
    updated_at?: CreationOptional<Date | null>;
}

const Ikpa = sequelize.define<IkpaModel>(
    "db_ikpa",
    {
        id: {
            type: DataTypes.INTEGER,
            allowNull: false,
            primaryKey: true,
            autoIncrement: true,
            comment: "Primary identifier",
        },
        kanwil: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Kode atau Nama Kanwil",
        },
        nota_dinas: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nomor Nota Dinas",
        },
        kppn: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Kode atau Nama KPPN",
        },
        satker: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Kode atau Nama Satker",
        },
        indikator: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Indikator IKPA",
        },
        dokumen: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nama file dokumen",
        },
        status: {
            type: DataTypes.STRING(50),
            allowNull: true,
            comment: "Status permohonan",
        },
        tanggal: {
            type: DataTypes.DATE,
            allowNull: true,
            comment: "Tanggal permohonan",
        },
        keterangan: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Keterangan tambahan",
        },
    },
    {
        tableName: "db_ikpa",
        schema: "ikpa",
        timestamps: true,
        underscored: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        freezeTableName: true,
        indexes: [
            {
                name: "idx_db_ikpa_id",
                fields: ["id"],
            },
            {
                name: "idx_db_ikpa_satker",
                fields: ["satker"],
            },
        ],
        comment: "Table for Monev Dispensasi IKPA records",
    },
);

export default Ikpa;
export type { IkpaModel };
