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
    kdkanwil?: string | null;
    nmkanwil?: string | null;
    no_nd?: string | null;
    tg_nd?: Date | null;
    kdkppn?: string | null;
    nmkppn?: string | null;
    kdsatker?: string | null;
    nmsatker?: string | null;
    nm_indikator?: string | null;
    no_doc?: string | null;
    approval?: string | null;
    id_approval?: string | null;
    keterangan?: string | null;
    alasan_penolakan?: string | null;
    kronologis?: string | null;
    perbaikan?: string | null;
    thang?: string | null;
    date_input?: Date | null;
    kd_indikator?: string | null;
    file?: string | null;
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
        kdkanwil: {
            type: DataTypes.STRING(3),
            allowNull: true,
            comment: "Kode Kanwil",
        },
        nmkanwil: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nama Kanwil",
        },
        no_nd: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nomor Nota Dinas",
        },
        tg_nd: {
            type: DataTypes.DATE,
            allowNull: true,
            comment: "Tanggal Nota Dinas",
        },
        kdkppn: {
            type: DataTypes.STRING(3),
            allowNull: true,
            comment: "Kode KPPN",
        },
        nmkppn: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nama KPPN",
        },
        kdsatker: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Kode Satker",
        },
        nmsatker: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nama Satker",
        },
        nm_indikator: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "Nama Indikator",
        },
        no_doc: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Nomor Dokumen",
        },
        approval: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Status Approval",
        },
        id_approval: {
            type: DataTypes.STRING(2),
            allowNull: true,
            comment: "ID Approval",
        },
        keterangan: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Keterangan",
        },
        alasan_penolakan: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Alasan Penolakan",
        },
        kronologis: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Kronologis",
        },
        perbaikan: {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: "Perbaikan",
        },
        thang: {
            type: DataTypes.STRING(4),
            allowNull: true,
            comment: "Tahun Anggaran",
        },
        date_input: {
            type: DataTypes.DATE,
            allowNull: true,
            comment: "Tanggal Input",
        },
        kd_indikator: {
            type: DataTypes.STRING(10),
            allowNull: true,
            comment: "Kode Indikator",
        },
        file: {
            type: DataTypes.STRING(255),
            allowNull: true,
            comment: "File Path/Name",
        },
    },
    {
        tableName: "db_ikpa",
        schema: "ikpa",
        timestamps: false,
        underscored: true,
        freezeTableName: true,
        indexes: [
            {
                name: "idx_db_ikpa_id",
                fields: ["id"],
            },
            {
                name: "idx_db_ikpa_kdsatker",
                fields: ["kdsatker"],
            },
        ],
        comment: "Table for Monev Dispensasi IKPA records",
    },
);

export default Ikpa;
export type { IkpaModel };
