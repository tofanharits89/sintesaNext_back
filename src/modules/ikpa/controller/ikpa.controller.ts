import { Request, Response } from "express";
import { Op } from "sequelize";
import IkpaModel from "../../../models/ikpa";
import { IkpaCreatePayload, IkpaResponse } from "../types/ikpa.types";

export const getAllIkpa = async (req: Request, res: Response) => {
    try {
        const page = parseInt(req.query.page as string) || 0;
        const limit = parseInt(req.query.limit as string) || 10;
        const search = (req.query.search as string) || "";
        const offset = page * limit;

        const whereClause: any = {};
        if (search) {
            whereClause[Op.or] = [
                { kanwil: { [Op.iLike]: `%${search}%` } },
                { satker: { [Op.iLike]: `%${search}%` } },
                { nota_dinas: { [Op.iLike]: `%${search}%` } },
                { kppn: { [Op.iLike]: `%${search}%` } }
            ];
        }

        const { count, rows } = await IkpaModel.findAndCountAll({
            where: whereClause,
            limit: limit,
            offset: offset,
            order: [['created_at', 'DESC']]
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
