
import { Request } from 'express';
import { IkpaModel } from '../../../models/ikpa';

export type IkpaResponse = {
    result: IkpaModel[];
    page: number;
    limit: number;
    totalPages: number;
    totalRows: number;
};

export type IkpaCreatePayload = {
    kanwil: string;
    nota_dinas: string;
    kppn: string;
    satker: string;
    indikator: string;
    dokumen: string;
    status: string;
    tanggal: Date;
    keterangan?: string;
};

export interface IkpaRequest extends Request {
    body: IkpaCreatePayload;
};
