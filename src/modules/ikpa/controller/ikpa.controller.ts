import { Request, Response } from "express";
import { Op } from "sequelize";
import sequelize from "../../../config/sequelizeMonev";
import IkpaModel from "../../../models/ikpa";
import { IkpaCreatePayload, IkpaResponse } from "../types/ikpa.types";
import multer from "multer";
import path from "path";
import fs from "fs";
import { AuthUser } from "../../../utils/userContext.js";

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

function applyIkpaScope(whereClause: Record<string, unknown>, user?: AuthUser | null) {
    if (!user?.role) {
        return { allowed: false, status: 401, error: "Authentication required" };
    }

    if (user.role === "kanwil_djpb") {
        if (!user.kdkanwil) {
            return { allowed: false, status: 403, error: "Missing kdkanwil for kanwil user" };
        }
        whereClause.kdkanwil = user.kdkanwil;
        return { allowed: true };
    }

    if (user.role === "kppn") {
        if (!user.kdkppn) {
            return { allowed: false, status: 403, error: "Missing kdkppn for kppn user" };
        }
        whereClause.kdkppn = user.kdkppn;
        return { allowed: true };
    }

    return { allowed: true };
}

export const getAllIkpa = async (req: Request, res: Response) => {
    try {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private, max-age=0");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");

        const page = parseInt(req.query.page as string) || 0;
        const limit = parseInt(req.query.limit as string) || 10;
        const search = (req.query.search as string) || "";
        const kdkppn = (req.query.kdkppn as string) || "";
        const kdsatker = (req.query.kdsatker as string) || "";
        const thang = (req.query.thang as string) || "";
        const status = (req.query.status as string) || "";
        const offset = page * limit;

        const whereClause: any = {};

        const scopeResult = applyIkpaScope(whereClause, req.user);
        if (!scopeResult.allowed) {
            return res.status(scopeResult.status ?? 403).json({ error: scopeResult.error });
        }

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
        
        if (status && status !== 'all') {
            const s = status.toLowerCase();
            if (s === 'disetujui') {
                whereClause.approval = { [Op.iLike]: '%disetuju%' };
            } else if (s === 'ditolak') {
                whereClause.approval = { [Op.iLike]: '%ditolak%' };
            } else if (s === 'pending') {
                whereClause.approval = {
                    [Op.or]: [
                        { [Op.iLike]: '%pending%' },
                        { [Op.is]: null },
                        ''
                    ]
                };
            }
        }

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
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private, max-age=0");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");

        const kdkppn = (req.query.kdkppn as string) || "";
        const kdsatker = (req.query.kdsatker as string) || "";
        const thang = (req.query.thang as string) || "";

        const whereClause: any = {};
        const scopeResult = applyIkpaScope(whereClause, req.user);
        if (!scopeResult.allowed) {
            return res.status(scopeResult.status ?? 403).json({ error: scopeResult.error });
        }

        if (kdkppn) whereClause.kdkppn = kdkppn;
        if (kdsatker) whereClause.kdsatker = kdsatker;
        if (thang) whereClause.thang = thang;

        // 1. General Totals with Filters
        const total = await IkpaModel.count({ where: whereClause });
        const approved = await IkpaModel.count({
            where: {
                ...whereClause,
                approval: { [Op.iLike]: '%disetuju%' }
            }
        });
        const rejected = await IkpaModel.count({
            where: {
                ...whereClause,
                approval: { [Op.iLike]: '%ditolak%' }
            }
        });
        const pending = await IkpaModel.count({
            where: {
                ...whereClause,
                [Op.or]: [
                    { approval: { [Op.iLike]: '%pending%' } },
                    { approval: null },
                    { approval: '' }
                ]
            }
        });

        // Debug: Log unique approval values
        const uniqueApprovals = await IkpaModel.findAll({
            where: whereClause,
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('approval')), 'approval']],
            raw: true
        });

        // Debug: Get sample records to see actual approval values
        const sampleRecords = await IkpaModel.findAll({
            where: whereClause,
            attributes: ['id', 'approval'],
            limit: 5,
            raw: true
        });

        console.log('[IKPA Stats Debug] whereClause:', whereClause);
        console.log('[IKPA Stats Debug] Unique approval values:', uniqueApprovals);
        console.log('[IKPA Stats Debug] Sample records:', sampleRecords);
        console.log('[IKPA Stats Debug] Counts - total:', total, 'approved:', approved, 'rejected:', rejected, 'pending:', pending);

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

        // Create a map of existing data
        const dataMap = new Map<number, number>();
        monthlyTrend.forEach((item: any) => {
            const monthDate = item.get('month');
            if (monthDate) {
                const monthNum = new Date(monthDate).getMonth();
                dataMap.set(monthNum, parseInt(item.get('count')));
            }
        });

        // Generate all 12 months with counts (0 if no data)
        const allMonths = [];
        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        for (let i = 0; i < 12; i++) {
            allMonths.push({
                name: monthNames[i],
                count: dataMap.get(i) || 0
            });
        }

        // Debug: Log monthly trend processing
        console.log('[IKPA Monthly Debug] Raw monthlyTrend count:', monthlyTrend.length);
        console.log('[IKPA Monthly Debug] DataMap:', Object.fromEntries(dataMap));
        console.log('[IKPA Monthly Debug] allMonths:', allMonths);

        return res.json({
            summary: { total, approved, rejected, pending },
            sharePerKppn,
            sharePerIndikator,
            monthlyTrend: allMonths
        });
    } catch (error: any) {
        console.error("[IKPA] Error fetching stats:", error);
        return res.status(500).json({ error: "Internal Server Error" });
    }
};
