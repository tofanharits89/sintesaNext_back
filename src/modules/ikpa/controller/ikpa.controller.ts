import { Request, Response } from "express";
import { Op } from "sequelize";
import sequelize from "../../../config/sequelizeMonev";
import IkpaModel from "../../../models/ikpa";
import { IkpaCreatePayload, IkpaResponse } from "../types/ikpa.types";
import multer from "multer";
import path from "path";
import fs from "fs";

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = "./public/Setuju_ikpa";
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `ikpa-${Date.now()}${ext}`);
    },
});

export const uploadIkpaFile = multer({
    storage,
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext !== ".pdf") {
            return cb(new Error("Hanya file PDF yang diperbolehkan"));
        }
        cb(null, true);
    },
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

export const getAllIkpa = async (req: Request, res: Response) => {
    try {
        const page = parseInt(req.query.page as string) || 0;
        const limit = parseInt(req.query.limit as string) || 10;
        const search = (req.query.search as string) || "";
        const kdkppn = (req.query.kdkppn as string) || "";
        const kdsatker = (req.query.kdsatker as string) || "";
        const thang = (req.query.thang as string) || "";
        const offset = page * limit;

        const whereClause: any = {};

        if (search) {
            whereClause[Op.or] = [
                { no_nd: { [Op.iLike]: `%${search}%` } },
                { nmsatker: { [Op.iLike]: `%${search}%` } },
                { no_doc: { [Op.iLike]: `%${search}%` } }
            ];
        }

        if (kdkppn) whereClause.kdkppn = kdkppn;
        if (kdsatker) whereClause.kdsatker = kdsatker;
        if (thang) whereClause.thang = thang;

        const { count, rows } = await IkpaModel.findAndCountAll({
            where: whereClause,
            limit: limit,
            offset: offset,
            order: [['id', 'DESC']]
        });

        const response: IkpaResponse = {
            result: rows,
            page: page,
            limit: limit,
            totalPages: Math.ceil(count / limit),
            totalRows: count
        };

        return res.json(response);
    } catch (error: any) {
        console.error("[IKPA] Error fetching data:", error);
        return res.status(500).json({ error: "Internal Server Error" });
    }
};

export const createIkpa = async (req: Request, res: Response) => {
    try {
        const payload: IkpaCreatePayload = req.body;

        if (req.file) {
            payload.file = req.file.filename;
        }

        const newData = await IkpaModel.create(payload);
        return res.status(201).json(newData);
    } catch (error: any) {
        console.error("[IKPA] Error creating data:", error);
        return res.status(500).json({ error: "Failed to create data" });
    }
};

export const updateIkpa = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const payload: Partial<IkpaCreatePayload> = req.body;

        const record = await IkpaModel.findByPk(id);
        if (!record) {
            return res.status(404).json({ error: "Record not found" });
        }

        if (req.file) {
            // Delete old file if exists
            if (record.file) {
                const oldPath = path.join("./public/Setuju_ikpa", record.file);
                if (fs.existsSync(oldPath)) {
                    fs.unlinkSync(oldPath);
                }
            }
            payload.file = req.file.filename;
        }

        await record.update(payload);
        return res.json(record);
    } catch (error: any) {
        console.error("[IKPA] Error updating data:", error);
        return res.status(500).json({ error: "Failed to update data" });
    }
};

export const deleteIkpa = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const record = await IkpaModel.findByPk(id);

        if (!record) {
            return res.status(404).json({ error: "Record not found" });
        }

        await record.destroy();
        return res.json({ message: "Record deleted successfully" });
    } catch (error: any) {
        return res.status(500).json({ error: "Failed to delete data" });
    }
};

export const getIkpaStats = async (req: Request, res: Response) => {
    try {
        const kdkppn = (req.query.kdkppn as string) || "";
        const kdsatker = (req.query.kdsatker as string) || "";
        const thang = (req.query.thang as string) || "";

        const whereClause: any = {};
        if (kdkppn) whereClause.kdkppn = kdkppn;
        if (kdsatker) whereClause.kdsatker = kdsatker;
        if (thang) whereClause.thang = thang;

        // 1. General Totals with Filters
        const total = await IkpaModel.count({ where: whereClause });
        const approved = await IkpaModel.count({ where: { ...whereClause, approval: 'Disetujui' } });
        const rejected = await IkpaModel.count({ where: { ...whereClause, approval: 'Ditolak' } });
        const pending = await IkpaModel.count({ where: { ...whereClause, approval: { [Op.or]: ['Pending', null] } } });

        // 2. Share Per KPPN (Top 10)
        const sharePerKppn = await IkpaModel.findAll({
            where: whereClause,
            attributes: [
                'kdkppn',
                'nmkppn',
                [sequelize.fn('COUNT', sequelize.col('id')), 'count']
            ],
            group: ['kdkppn', 'nmkppn'],
            order: [[sequelize.literal('count'), 'DESC']],
            limit: 10
        });

        // 3. Share Per Indikator (Top 10)
        const sharePerIndikator = await IkpaModel.findAll({
            where: whereClause,
            attributes: [
                ['nm_indikator', 'indikator'],
                [sequelize.fn('COUNT', sequelize.col('id')), 'count']
            ],
            group: ['nm_indikator'],
            order: [[sequelize.literal('count'), 'DESC']],
            limit: 10
        });

        // 4. Monthly Trend (Line Chart)
        const monthlyTrend = await IkpaModel.findAll({
            where: whereClause,
            attributes: [
                [sequelize.fn('DATE_TRUNC', 'month', sequelize.col('tg_nd')), 'month'],
                [sequelize.fn('COUNT', sequelize.col('id')), 'count']
            ],
            group: [sequelize.fn('DATE_TRUNC', 'month', sequelize.col('tg_nd'))],
            order: [[sequelize.fn('DATE_TRUNC', 'month', sequelize.col('tg_nd')), 'ASC']]
        });

        return res.json({
            summary: { total, approved, rejected, pending },
            sharePerKppn,
            sharePerIndikator,
            monthlyTrend: monthlyTrend.map((item: any) => ({
                name: item.get('month') ? new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(new Date(item.get('month'))) : 'N/A',
                count: parseInt(item.get('count'))
            }))
        });
    } catch (error: any) {
        console.error("[IKPA] Error fetching stats:", error);
        return res.status(500).json({ error: "Internal Server Error" });
    }
};
