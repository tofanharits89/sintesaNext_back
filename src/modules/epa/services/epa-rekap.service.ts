import { QueryTypes } from 'sequelize';
import sequelizeMonev2025 from '../../../config/sequelizeMonev2025.js';
import { RekapEpaRow, RekapEpaGrandTotal, RekapEpaFilterOptions } from '../types/epa-rekap.types.js';

export class EpaRekapService {
  async getRekapEpaData(
    filters: {
      tahun?: string | null;
      triwulan?: string | null;
      kddept?: string | null;
      kdgbkpk?: string | null;
    },
    page: number = 1,
    limit: number = 50
  ): Promise<{
    data: RekapEpaRow[];
    total: number;
    grandTotal: RekapEpaGrandTotal;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const offset = (page - 1) * limit;
    const replacements: Record<string, any> = {};
    let whereClause = '';

    // Build WHERE clause
    if (filters.tahun) {
      whereClause += 'AND thang = :tahun ';
      replacements.tahun = parseInt(filters.tahun);
    }
    if (filters.triwulan) {
      whereClause += 'AND triwulan = :triwulan ';
      replacements.triwulan = parseInt(filters.triwulan);
    }
    if (filters.kddept) {
      whereClause += 'AND kddept = :kddept ';
      replacements.kddept = filters.kddept;
    }
    if (filters.kdgbkpk) {
      whereClause += 'AND kdgbkpk = :kdgbkpk ';
      replacements.kdgbkpk = filters.kdgbkpk;
    }

    try {
      // Get total count
      const countQuery = `
        SELECT COUNT(*) as total 
        FROM epa25.rekap_epa 
        WHERE 1=1 ${whereClause}
      `;
      const countResult = await sequelizeMonev2025.query(countQuery, {
        type: QueryTypes.SELECT,
        replacements,
      });
      const total = (countResult as any)[0]?.total || 0;

      // Get paginated data with row number
      const dataQuery = `
        SELECT 
          ROW_NUMBER() OVER (ORDER BY thang, triwulan, kddept, kdgbkpk) as no,
          thang, triwulan, kddept, nmdept, kdgbkpk, nmgbkpk,
          pagu, realisasi, persen_realisasi, sisa_pagu, blokir,
          sisa_pagu_efektif, pagu_kontrak, realisasi_kontrak,
          outstanding_kontrak, sisa_kontrak_pagu_bersih, rencana_sisa_realisasi
        FROM epa25.rekap_epa
        WHERE 1=1 ${whereClause}
        ORDER BY thang DESC, triwulan DESC, kddept, kdgbkpk
        LIMIT :limit OFFSET :offset
      `;
      replacements.limit = limit;
      replacements.offset = offset;

      const dataResult = await sequelizeMonev2025.query(dataQuery, {
        type: QueryTypes.SELECT,
        replacements,
      });
      const data = dataResult as RekapEpaRow[];

      // Get Grand Total
      const totalQuery = `
        SELECT 
          SUM(pagu) as pagu,
          SUM(realisasi) as realisasi,
          SUM(sisa_pagu) as sisa_pagu,
          SUM(blokir) as blokir,
          SUM(sisa_pagu_efektif) as sisa_pagu_efektif,
          SUM(pagu_kontrak) as pagu_kontrak,
          SUM(realisasi_kontrak) as realisasi_kontrak,
          SUM(outstanding_kontrak) as outstanding_kontrak,
          SUM(sisa_kontrak_pagu_bersih) as sisa_kontrak_pagu_bersih,
          SUM(rencana_sisa_realisasi) as rencana_sisa_realisasi
        FROM epa25.rekap_epa
        WHERE 1=1 ${whereClause}
      `;

      const totalResultArray = await sequelizeMonev2025.query(totalQuery, {
        type: QueryTypes.SELECT,
        replacements: Object.fromEntries(
          Object.entries(replacements).filter(([key]) => !['limit', 'offset'].includes(key))
        ),
      });
      const grandTotal = (totalResultArray as any)[0] as RekapEpaGrandTotal;

      return {
        data,
        total,
        grandTotal,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    } catch (error) {
      console.error('[EpaRekapService] Error fetching rekap EPA data:', error);
      throw error;
    }
  }

  async getFilterOptions(): Promise<RekapEpaFilterOptions> {
    try {
      // Get distinct Tahun
      const tahunResult = await sequelizeMonev2025.query(
        'SELECT DISTINCT thang as tahun FROM epa25.rekap_epa ORDER BY thang DESC',
        { type: QueryTypes.SELECT }
      );
      const tahunList = (tahunResult as any[]).map(r => r.tahun);

      // Get distinct Triwulan
      const triwulanResult = await sequelizeMonev2025.query(
        'SELECT DISTINCT triwulan FROM epa25.rekap_epa ORDER BY triwulan',
        { type: QueryTypes.SELECT }
      );
      const triwulanList = (triwulanResult as any[]).map(r => r.triwulan);

      // Get distinct Kementerian
      const kementerianResult = await sequelizeMonev2025.query(
        'SELECT DISTINCT kddept, nmdept FROM epa25.rekap_epa ORDER BY nmdept',
        { type: QueryTypes.SELECT }
      );
      const kementerianList = kementerianResult as Array<{ kddept: string; nmdept: string }>;

      // Get distinct Jenis Belanja
      const jenisBelanjResult = await sequelizeMonev2025.query(
        'SELECT DISTINCT kdgbkpk, nmgbkpk FROM epa25.rekap_epa ORDER BY nmgbkpk',
        { type: QueryTypes.SELECT }
      );
      const jenisBelanjList = jenisBelanjResult as Array<{ kdgbkpk: string; nmgbkpk: string }>;

      return {
        tahunList,
        triwulanList,
        kementerianList,
        jenisBelanjList: jenisBelanjList,
      };
    } catch (error) {
      console.error('[EpaRekapService] Error fetching filter options:', error);
      throw error;
    }
  }

  async updateRekapEpaData(
    filters: {
      thang: number;
      triwulan: number;
      kddept: string;
      kdgbkpk: string;
    },
    rencanaSisaRealisasi: number
  ): Promise<{ affectedRows: number }> {
    const whereConditions: string[] = [];
    const replacements: Record<string, any> = {
      rencana_sisa_realisasi: rencanaSisaRealisasi,
    };

    // Build WHERE clause
    if (filters.thang) {
      whereConditions.push('thang = :thang');
      replacements.thang = filters.thang.toString();
    }
    if (filters.triwulan) {
      whereConditions.push('triwulan = :triwulan');
      replacements.triwulan = filters.triwulan.toString();
    }
    if (filters.kddept) {
      whereConditions.push('kddept = :kddept');
      replacements.kddept = filters.kddept;
    }
    if (filters.kdgbkpk) {
      whereConditions.push('kdgbkpk = :kdgbkpk');
      replacements.kdgbkpk = filters.kdgbkpk;
    }

    try {
      const updateQuery = `
        UPDATE epa25.rekap_epa
        SET rencana_sisa_realisasi = :rencana_sisa_realisasi
        ${whereConditions.length > 0 ? 'WHERE ' + whereConditions.join(' AND ') : ''}
      `;

      const result = await sequelizeMonev2025.query(updateQuery, {
        type: QueryTypes.UPDATE,
        replacements,
      });

      // Sequelize returns [affectedRows, affectedCount] for UPDATE
      const affectedRows = Array.isArray(result) ? (result[0] ?? 0) : 0;

      console.log('[EpaRekapService] Updated rekap EPA data:', {
        filters,
        rencanaSisaRealisasi,
        affectedRows,
      });

      return { affectedRows };
    } catch (error) {
      console.error('[EpaRekapService] Error updating rekap EPA data:', error);
      throw error;
    }
  }
}
