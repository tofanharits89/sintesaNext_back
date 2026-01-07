export interface HistoricalItem {
    kddept: string;
    nmdept: string;
    jenbel: string;
    tahun: number;
    pagu: number;
    JAN?: number;
    FEB?: number;
    MAR?: number;
    APR?: number;
    MEI?: number;
    JUN?: number;
    JUL?: number;
    AGS?: number;
    SEP?: number;
    OKT?: number;
    NOV?: number;
    DES?: number;
    total_realisasi?: number;
}

export interface PredictionRequest {
    method: string;
    data: HistoricalItem[];
    parameters: {
        targetPeriods: number;
        baseline_year: number;
        training_end_year: number;
        prediction_start_year: number;
        prediction_start_month: number;
        kddept: string;
        jenis_belanja: string;
    };
}

export interface PredictionResult {
    period: number;
    prediction: number;
    cumulative_percentage: number;
    nominal_prediction: number;
    confidence: number;
}

export interface AIAnalysis {
    analysis: string;
    risk_level: string;
    confidence: number;
    recommendations: string[];
}
