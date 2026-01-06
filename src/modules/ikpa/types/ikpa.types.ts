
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
    kdkanwil: string;
    nmkanwil: string;
    no_nd: string;
    tg_nd: Date;
    kdkppn: string;
    nmkppn: string;
    kdsatker: string;
    nmsatker: string;
    nm_indikator: string;
    no_doc: string;
    approval: string;
    id_approval: string;
    keterangan?: string;
    alasan_penolakan?: string;
    kronologis?: string;
    perbaikan?: string;
    thang: string;
    date_input: Date;
    kd_indikator?: string;
    file?: string;
};

export interface IkpaRequest extends Request {
    body: IkpaCreatePayload;
};
