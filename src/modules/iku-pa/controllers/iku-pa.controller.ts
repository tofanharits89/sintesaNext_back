import { Request, Response } from "express";
import { Op } from "sequelize";
import IkuKontrak from "../../../models/Iku-kontrak.js";
import { IkuKontrakQuery, IkuKontrakResponse } from "../type/iku-pa.type.js";

export const getIkuKontrak = async (req: Request, res: Response) => {
  try {
    const {
      subdit,
      seksi,
      kddept,
      kdunit,
      kdsatker,
      jenbel,
      periode,
      search,
      page: pageStr,
      limit: limitStr,
    } = req.query as IkuKontrakQuery;

    const page = parseInt(pageStr ?? "0") || 0;
    const limit = parseInt(limitStr ?? "10") || 10;
    const offset = page * limit;

    const where: Record<string, unknown> = {};

    if (search) {
      where[Op.or as unknown as string] = [
        { nmsatker: { [Op.iLike]: `%${search}%` } },
        { nmdept: { [Op.iLike]: `%${search}%` } },
        { nmunit: { [Op.iLike]: `%${search}%` } },
      ];
    }

    if (subdit) where.subdit = subdit;
    if (seksi) where.seksi = seksi;
    if (kddept) where.kddept = kddept;
    if (kdunit) where.kdunit = kdunit;
    if (kdsatker) where.kdsatker = kdsatker;
    if (jenbel) where.jenbel = jenbel;
    if (periode) where.periode = periode;

    const { count, rows } = await IkuKontrak.findAndCountAll({
      where,
      limit,
      offset,
      order: [["id", "ASC"]],
    });

    const response: IkuKontrakResponse = {
      result: rows,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
      totalRows: count,
    };

    return res.json(response);
  } catch (error: unknown) {
    console.error("[IKU-PA] Error fetching iku_kontrak:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};
