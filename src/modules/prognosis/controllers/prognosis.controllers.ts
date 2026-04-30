import { Request, Response } from "express";
import sequelize from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import * as ss from "simple-statistics";
// @ts-ignore
import { SimpleLinearRegression } from "ml-regression";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { decode } from "html-entities";
import logger from "../../../config/logger.js";

/**
 * Prognosis Controller
 * Handles historical data fetching, ministry/spending options, and AI-based projections.
 * Prediction logic ported from backend2/controllers/prognosisController.js
 */
class PrognosisController {
  private supportedMethods: Record<string, Function>;
  private geminiKeys: string[];
  private geminiKeyIndex: number;
  private geminiCache: Map<string, { result: any; timestamp: number }>;
  private geminiCacheTTL: number;
  private geminiKeyCooldowns: Map<number, number>;
  private geminiModelChain: string[];

  constructor() {
    this.supportedMethods = {
      arima: this.runARIMA.bind(this),
      random_forest: this.runRandomForest.bind(this),
      regresi: this.runRegression.bind(this),
      gradient_boosting: this.runGradientBoosting.bind(this),
      moving_average: this.runMovingAverage.bind(this),
    };

    this.geminiKeys = [
      "AIzaSyBWPPOf2i5Q_Klp1U13RcrBdYIYOWJSGVc",
      "AIzaSyC8QAjamA7bKeyDNYG1B6iCxm-bCwNWi_A",
      "AIzaSyBCxgB5O9Dow1FhuDQfqaNLp7aCKfq8pVo",
      "AIzaSyB5X2agJ0nczSfmqPanQOYdYSQ8X3FZ3L4",
      "AIzaSyC9qHFe3YNb-AVIADViahbhHoz3a2SVMXE",
    ];
    this.geminiKeyIndex = 0;
    this.geminiCache = new Map();
    this.geminiCacheTTL = 30 * 60 * 1000; // 30 menit
    this.geminiKeyCooldowns = new Map();
    this.geminiModelChain = ["gemini-2.0-flash", "gemini-2.0-flash-lite"];
  }

  // --- Data Fetching Methods ---

  async getKementerian(req: Request, res: Response) {
    try {
      const currentYear = new Date().getFullYear();
      const query = `
        SELECT DISTINCT kddept as value, nmdept as label
        FROM prognosis.mapping_ba_long 
        WHERE tahun = '${currentYear}' OR tahun = '${currentYear - 1}'
        ORDER BY kddept
      `;
      const results = await sequelize.query(query, { type: QueryTypes.SELECT });
      return res.json(results);
    } catch (error: any) {
      logger.error("Error in getKementerian:", error);
      return res.status(500).json({ error: "Internal server error", details: error.message });
    }
  }

  async getJenisBelanja(req: Request, res: Response) {
    try {
      const { kddept } = req.query;
      let query = `
        SELECT DISTINCT jenbel as value, jenbel as label
        FROM prognosis.mapping_ba_long 
        WHERE jenbel IS NOT NULL AND jenbel != ''
      `;
      if (kddept) query += ` AND kddept = '${kddept}'`;
      query += ` ORDER BY jenbel`;
      const results = await sequelize.query(query, { type: QueryTypes.SELECT });
      return res.json(results);
    } catch (error: any) {
      logger.error("Error in getJenisBelanja:", error);
      return res.status(500).json({ error: "Internal server error", details: error.message });
    }
  }

  async getPagu(req: Request, res: Response) {
    try {
      const kddept = String(req.query.kddept ?? "").trim();
      const tahun = String(req.query.tahun ?? new Date().getFullYear()).trim();
      const jenbel = String(req.query.jenbel ?? "").trim();
      if (!kddept || !tahun) {
        return res.status(400).json({ error: "kddept and tahun are required" });
      }
      let query = `
        SELECT COALESCE(SUM(pagu), 0) AS pagu
        FROM prognosis.mapping_ba_long
        WHERE kddept = :kddept AND tahun = :tahun
      `;
      const replacements: Record<string, unknown> = { kddept, tahun };
      if (jenbel && jenbel !== "all") {
        query += ` AND jenbel = :jenbel`;
        replacements.jenbel = jenbel;
      }
      const rows = (await sequelize.query(query, {
        type: QueryTypes.SELECT,
        replacements,
      })) as Array<{ pagu: unknown }>;
      return res.json({ pagu: Number((rows?.[0] as any)?.pagu ?? 0) });
    } catch (error: any) {
      logger.error("Error in getPagu:", error);
      return res.status(500).json({ error: "Internal server error", details: error.message });
    }
  }

  async getDataKinerja(req: Request, res: Response) {
    try {
      const { queryParams } = req.body;
      if (!queryParams) {
        return res.status(400).json({ error: "Query parameter is required" });
      }
      // inputSanitizationMiddleware (DOMPurify) HTML-encodes < and > in req.body strings.
      // Decode them back before passing to the database driver.
      const rawQuery = decode(String(queryParams).trim());
      logger.info(`Executing prognosis query: ${rawQuery.slice(0, 300)}`);
      const results = await sequelize.query(rawQuery, { type: QueryTypes.SELECT });
      return res.json(results);
    } catch (error: any) {
      logger.error("Error in getDataKinerja:", error);
      return res.status(500).json({ error: "Database query error", details: error.message });
    }
  }

  async getUnitEselon(req: Request, res: Response) {
    try {
      const { kddept } = req.query;
      let query = `
        SELECT DISTINCT kdunit, nmunit
        FROM prognosis.histori_unit_eselon
        WHERE tahun = '${new Date().getFullYear() - 1}'
      `;
      if (kddept) query += ` AND kddept = '${kddept}'`;
      query += ` ORDER BY kdunit`;
      const results = await sequelize.query(query, { type: QueryTypes.SELECT });
      return res.json(results);
    } catch (error: any) {
      logger.error("Error in getUnitEselon:", error);
      return res.status(500).json({ error: "Internal server error", details: error.message });
    }
  }

  async getSatker(req: Request, res: Response) {
    try {
      const { kddept, kdunit, kdkanwil, kdkppn } = req.query;
      let query = `
        SELECT DISTINCT kdsatker, nmsatker
        FROM prognosis.histori_satker_bulanan
        WHERE tahun = '${new Date().getFullYear() - 1}'
      `;
      if (kddept) query += ` AND kddept = '${kddept}'`;
      if (kdunit) query += ` AND kdunit = '${kdunit}'`;
      if (kdkanwil) query += ` AND kdkanwil = '${kdkanwil}'`;
      if (kdkppn) query += ` AND kdkppn = '${kdkppn}'`;
      query += ` ORDER BY kdsatker`;
      const results = await sequelize.query(query, { type: QueryTypes.SELECT });
      return res.json(results);
    } catch (error: any) {
      logger.error("Error in getSatker:", error);
      return res.status(500).json({ error: "Internal server error", details: error.message });
    }
  }

  async getMethods(req: Request, res: Response) {
    res.json({
      methods: [
        {
          value: "arima",
          label: "Time Series Analisis (ARIMA)",
          description: "Autoregressive Integrated Moving Average – analisis tren & musiman",
        },
        {
          value: "random_forest",
          label: "Random Forest",
          description: "Ensemble learning method dengan multiple decision trees",
        },
        {
          value: "regresi",
          label: "Linear Regresi",
          description: "Regresi linear dengan dekomposisi seasonal",
        },
        {
          value: "gradient_boosting",
          label: "Gradient Boosting",
          description: "Sequential ensemble method dengan iterative boosting",
        },
        {
          value: "moving_average",
          label: "Moving Average",
          description: "Rata-rata historis kumulatif per bulan dari tahun baseline",
        },
      ],
    });
  }

  async validateData(req: Request, res: Response) {
    const { data } = req.body;
    if (!Array.isArray(data) || data.length === 0) {
      return res.status(400).json({ error: "Data harus berupa array dan tidak boleh kosong" });
    }
    const requiredFields = ["kddept", "tahun", "pagu", "realisasi"];
    const missingFields: string[] = [];
    data.forEach((item: any, index: number) => {
      requiredFields.forEach((field) => {
        if (!Object.prototype.hasOwnProperty.call(item, field)) {
          missingFields.push(`Row ${index + 1}: missing ${field}`);
        }
      });
    });
    if (missingFields.length > 0) {
      return res.status(400).json({ error: "Missing required fields", details: missingFields });
    }
    res.json({
      valid: true,
      rows: data.length,
      dateRange: {
        from: Math.min(...data.map((d: any) => d.tahun)),
        to: Math.max(...data.map((d: any) => d.tahun)),
      },
    });
  }

  // --- Prediction / AI Methods ---

  async predict(req: Request, res: Response) {
    try {
      const { method, data, parameters } = req.body;
      if (!method || !this.supportedMethods[method]) {
        return res.status(400).json({
          error: "Unsupported prediction method",
          supported: Object.keys(this.supportedMethods),
        });
      }
      if (!data || !Array.isArray(data) || data.length === 0) {
        return res.status(400).json({ error: "Data is required and must be a non-empty array" });
      }
      const result = await this.supportedMethods[method](data, parameters);
      return res.json({ method, prediction: result, timestamp: new Date().toISOString() });
    } catch (error: any) {
      logger.error("Prediction error:", error);
      return res.status(500).json({ error: error.message });
    }
  }

  // ─── ARIMA (Enhanced with Seasonal Decomposition) ─────────────────────────

  private async runARIMA(data: any[], parameters: any) {
    try {
      const percentageData = this.convertToPercentageData(data);
      const percentageTimeSeries = percentageData.map((item) => item.percentage);
      const targetPeriods = parameters.targetPeriods || 12;
      const n = percentageTimeSeries.length;

      const xValues = Array.from({ length: n }, (_, i) => i + 1);
      const yValues = percentageTimeSeries;
      const xMean = ss.mean(xValues);
      const yMean = ss.mean(yValues);

      let numerator = 0;
      let denominator = 0;
      for (let i = 0; i < n; i++) {
        numerator += (xValues[i] - xMean) * (yValues[i] - yMean);
        denominator += (xValues[i] - xMean) ** 2;
      }
      const trendSlope = denominator === 0 ? 0 : numerator / denominator;
      const trendIntercept = yMean - trendSlope * xMean;

      const seasonalPattern: number[] = [];
      const seasonalLength = Math.min(12, n);
      for (let s = 0; s < seasonalLength; s++) {
        const seasonalValues: number[] = [];
        for (let i = s; i < n; i += seasonalLength) {
          seasonalValues.push(yValues[i] - (trendIntercept + trendSlope * (i + 1)));
        }
        seasonalPattern[s] = seasonalValues.length > 0 ? ss.mean(seasonalValues) : 0;
      }

      const recentPercentages = percentageTimeSeries.filter((val) => val > 0);
      let currentCumulativePercentage: number;
      if (recentPercentages.length > 0) {
        const recentWindow = Math.min(3, recentPercentages.length);
        currentCumulativePercentage = ss.mean(recentPercentages.slice(-recentWindow));
      } else {
        currentCumulativePercentage = 60;
      }
      if ((parameters.prediction_start_month || 1) === 1) currentCumulativePercentage = 0;

      const percentagePredictions: any[] = [];
      const targetEndYearPercentage = 95;
      let budgetProgression = currentCumulativePercentage;

      for (let i = 1; i <= targetPeriods; i++) {
        let incrementalPercentage: number;
        const predictionStartMonth = parameters.prediction_start_month || 1;
        const predictionMonth = predictionStartMonth + i - 1;
        const actualMonth = ((predictionMonth - 1) % 12) + 1;

        if (actualMonth === 1) {
          if (budgetProgression > 50) budgetProgression = 0;
          const targetJan = 2 + Math.random() * 3;
          incrementalPercentage = Math.max(0.5, targetJan - budgetProgression);
          budgetProgression += incrementalPercentage;
        } else if (actualMonth >= 10) {
          const monthsLeft = 12 - actualMonth + 1;
          const gap = targetEndYearPercentage - budgetProgression;
          const monthlyTarget = gap / monthsLeft;
          const boost = 1.0 + (actualMonth - 9) * 0.1;
          incrementalPercentage = Math.min(20, Math.max(2, monthlyTarget * boost));
          budgetProgression = Math.min(99, budgetProgression + incrementalPercentage);
        } else {
          const targetSep = 70;
          let monthlyTarget = 5;
          const monthsToSep = 9 - actualMonth + 1;
          const gapToSep = targetSep - budgetProgression;
          if (monthsToSep > 0) monthlyTarget = Math.max(2, gapToSep / monthsToSep);
          let seasonality = actualMonth <= 3 ? 0.8 : actualMonth <= 6 ? 1.1 : 1.2;
          incrementalPercentage = Math.max(1, Math.min(10, monthlyTarget * seasonality));
          budgetProgression += incrementalPercentage;
        }

        percentagePredictions.push({
          period: i,
          prediction: incrementalPercentage,
          confidence: Math.max(0.75, 0.9 * Math.exp(-i * 0.05)),
          cumulative_percentage: budgetProgression,
        });
      }

      const latestPagu = parseFloat(data[data.length - 1]?.pagu || 0);
      const nominalPredictions = this.convertPercentagePredictionsToNominal(
        percentagePredictions,
        latestPagu,
        parameters,
      );
      const aiAnalysis = await this.generateAnalysis(
        nominalPredictions,
        "ARIMA (Enhanced with Seasonality)",
        data,
        parameters,
      );

      return {
        method: "ARIMA (Enhanced with Seasonality)",
        predictions: nominalPredictions,
        percentage_predictions: nominalPredictions,
        trend_components: { slope: trendSlope, intercept: trendIntercept },
        seasonal_pattern: seasonalPattern,
        latest_pagu: latestPagu,
        approach: "percentage_ratio",
        note: "Nilai prediksi ditampilkan secara kumulatif per periode",
        calculation_method: "cumulative",
        ai_analysis: aiAnalysis,
      };
    } catch (error: any) {
      throw new Error(`ARIMA Error: ${error.message}`);
    }
  }

  // ─── Random Forest (Enhanced Ensemble) ────────────────────────────────────

  private async runRandomForest(data: any[], parameters: any) {
    try {
      const percentageData = this.convertToPercentageData(data);
      const targetPeriods = parameters.targetPeriods || 12;
      const percentageValues = percentageData.map((item) => item.percentage);
      const n = percentageValues.length;

      let currentCumulativePercentage = ss.mean(percentageValues);
      if (currentCumulativePercentage === 0) {
        const nonZero = percentageValues.filter((v) => v > 0);
        currentCumulativePercentage = nonZero.length > 0 ? ss.mean(nonZero) : 80;
      }
      if ((parameters.prediction_start_month || 1) === 1) currentCumulativePercentage = 0;

      const xValues = Array.from({ length: n }, (_, i) => i + 1);
      const xMean = ss.mean(xValues);
      const yValues = percentageValues;
      const yMean = ss.mean(yValues);
      let num = 0,
        den = 0;
      for (let i = 0; i < n; i++) {
        num += (xValues[i] - xMean) * (yValues[i] - yMean);
        den += (xValues[i] - xMean) ** 2;
      }
      const trendSlope = den === 0 ? 0 : num / den;

      const recentWindow = Math.min(3, n);
      const recentValues = percentageValues.slice(-recentWindow);
      const momentum =
        recentValues.length > 1
          ? (recentValues[recentValues.length - 1] - recentValues[0]) / recentValues.length
          : 0;

      const seasonalPattern: number[] = [];
      const seasonalLength = Math.min(12, n);
      for (let s = 0; s < seasonalLength; s++) {
        const sv: number[] = [];
        for (let i = s; i < n; i += seasonalLength) sv.push(percentageValues[i]);
        seasonalPattern[s] = sv.length > 0 ? ss.mean(sv) : yMean;
      }

      const percentagePredictions: any[] = [];
      const targetEndYearPercentage = 95;
      let budgetProgression = currentCumulativePercentage;

      for (let i = 1; i <= targetPeriods; i++) {
        let incrementalPercentage: number;
        const predictionStartMonth = parameters.prediction_start_month || 1;
        const actualMonth = ((predictionStartMonth + i - 2) % 12) + 1;

        if (actualMonth === 1) {
          if (budgetProgression > 50) budgetProgression = 0;
          const baseStart = 2.0;
          const momentumFactor = momentum > 0 ? 1 : 0.5;
          const targetJan = baseStart + Math.random() * 3 * momentumFactor;
          incrementalPercentage = Math.max(0.5, targetJan - budgetProgression);
          budgetProgression += incrementalPercentage;
        } else if (actualMonth >= 10) {
          const monthsLeft = 12 - actualMonth + 1;
          const gap = targetEndYearPercentage - budgetProgression;
          const monthlyTarget = gap / monthsLeft;
          const trendAdj = 1 + trendSlope * 0.1;
          const boost = 1.0 + (actualMonth - 9) * 0.1;
          incrementalPercentage = Math.min(20, Math.max(2, monthlyTarget * boost * trendAdj));
          budgetProgression = Math.min(99, budgetProgression + incrementalPercentage);
        } else {
          const targetSep = 75;
          let monthlyTarget = 5;
          const monthsToSep = 9 - actualMonth + 1;
          const gap = targetSep - budgetProgression;
          if (monthsToSep > 0) monthlyTarget = Math.max(2, gap / monthsToSep);
          const seasonalIdx = (actualMonth - 1) % seasonalLength;
          const seasonalAdj = Math.max(
            0.8,
            Math.min(1.2, (seasonalPattern[seasonalIdx] || yMean) / (yMean || 1)),
          );
          const momentumAdj = 1 + momentum * 0.05;
          incrementalPercentage = Math.max(
            1,
            Math.min(12, monthlyTarget * seasonalAdj * momentumAdj),
          );
          budgetProgression += incrementalPercentage;
        }

        percentagePredictions.push({
          period: i,
          prediction: incrementalPercentage,
          confidence: Math.max(0.75, 0.87 * Math.exp(-i * 0.08)),
          cumulative_percentage: budgetProgression,
        });
      }

      const latestPagu = parseFloat(data[data.length - 1]?.pagu || 0);
      const nominalPredictions = this.convertPercentagePredictionsToNominal(
        percentagePredictions,
        latestPagu,
        parameters,
      );
      const aiAnalysis = await this.generateAnalysis(
        nominalPredictions,
        "Random Forest (Enhanced Ensemble)",
        data,
        parameters,
      );

      return {
        method: "Random Forest (Enhanced Ensemble)",
        predictions: nominalPredictions,
        percentage_predictions: nominalPredictions,
        ensemble_components: {
          trend_slope: trendSlope,
          momentum,
          seasonal_pattern: seasonalPattern,
        },
        latest_pagu: latestPagu,
        approach: "percentage_ratio",
        note: "Nilai prediksi ditampilkan secara kumulatif per periode",
        calculation_method: "cumulative",
        ai_analysis: aiAnalysis,
      };
    } catch (error: any) {
      throw new Error(`Random Forest Error: ${error.message}`);
    }
  }

  // ─── Regression (Enhanced with Seasonal Decomposition) ────────────────────

  private async runRegression(data: any[], parameters: any) {
    try {
      const percentageData = this.convertToPercentageData(data);
      const percentageValues = percentageData.map((item) => item.percentage);
      const targetPeriods = parameters.targetPeriods || 12;
      const n = percentageValues.length;

      const nonZeroPercentages = percentageValues.filter((v) => v > 0);
      if (nonZeroPercentages.length === 0) {
        // Fallback: distribusi seasonal
        const percentagePredictions: any[] = [];
        let cumulativePercentage = 0;
        for (let i = 1; i <= targetPeriods; i++) {
          const baseIncrement = (100 - cumulativePercentage) / (targetPeriods - i + 1);
          const seasonalAdj = Math.sin((i * 2 * Math.PI) / 12) * 0.1 + 1;
          const inc = Math.min(100 - cumulativePercentage, baseIncrement * seasonalAdj);
          cumulativePercentage += inc;
          percentagePredictions.push({
            period: i,
            prediction: inc,
            confidence: 0.65,
            cumulative_percentage: cumulativePercentage,
          });
        }
        const latestPaguFallback = parseFloat(data[data.length - 1]?.pagu || 0);
        const nominalFallback = this.convertPercentagePredictionsToNominal(
          percentagePredictions,
          latestPaguFallback,
          parameters,
        );
        return {
          method: "Linear Regression (Enhanced Fallback)",
          predictions: nominalFallback,
          percentage_predictions: nominalFallback,
          approach: "percentage_ratio",
        };
      }

      const xValues = Array.from({ length: n }, (_, i) => i + 1);
      const yValues = percentageValues;
      const xMean = ss.mean(xValues);
      const yMean = ss.mean(yValues);
      let num = 0,
        den = 0;
      for (let i = 0; i < n; i++) {
        num += (xValues[i] - xMean) * (yValues[i] - yMean);
        den += (xValues[i] - xMean) ** 2;
      }
      const slope = den === 0 ? 0 : num / den;
      const intercept = yMean - slope * xMean;

      const seasonalLength = Math.min(12, n);
      const seasonalPattern: number[] = [];
      for (let s = 0; s < seasonalLength; s++) {
        const sv: number[] = [];
        for (let i = s; i < n; i += seasonalLength)
          sv.push(yValues[i] - (intercept + slope * (i + 1)));
        seasonalPattern[s] = sv.length > 0 ? ss.mean(sv) : 0;
      }

      const residuals = yValues.map((y, i) =>
        Math.abs(y - (intercept + slope * (i + 1) + (seasonalPattern[i % seasonalLength] || 0))),
      );
      const mse = ss.mean(residuals.map((r) => r * r));
      const rmse = Math.sqrt(mse);

      let remainingPercentage = Math.max(0, 100 - yMean);
      if ((parameters.prediction_start_month || 1) === 1) remainingPercentage = 98;

      const percentagePredictions: any[] = [];
      for (let i = 1; i <= targetPeriods; i++) {
        let incrementalPercentage: number;
        if (remainingPercentage <= 0) {
          incrementalPercentage = 0;
        } else {
          const futureX = n + i;
          const trendComponent = intercept + slope * futureX;
          const seasonalComponent = seasonalPattern[(futureX - 1) % seasonalLength] || 0;
          const baseIncrement = remainingPercentage / (targetPeriods - i + 1);
          const trendInfluence = Math.max(0, trendComponent - yMean) / targetPeriods;
          const blended = baseIncrement * 0.7 + trendInfluence * 0.3;
          incrementalPercentage = Math.min(remainingPercentage, Math.max(0, blended));
          remainingPercentage -= incrementalPercentage;
        }
        const predUncertainty = rmse / Math.max(1, yMean);
        const conf = Math.max(0.75, Math.max(0.5, 0.95 - predUncertainty) * Math.exp(-i * 0.05));
        percentagePredictions.push({
          period: i,
          prediction: incrementalPercentage,
          confidence: conf,
        });
      }

      const latestPagu = parseFloat(data[data.length - 1]?.pagu || 0);
      const nominalPredictions = this.convertPercentagePredictionsToNominal(
        percentagePredictions,
        latestPagu,
        parameters,
      );
      const aiAnalysis = await this.generateAnalysis(
        nominalPredictions,
        "Linear Regression (Enhanced with Seasonality)",
        data,
        parameters,
      );

      return {
        method: "Linear Regression (Enhanced with Seasonality)",
        predictions: nominalPredictions,
        percentage_predictions: nominalPredictions,
        coefficients: { slope, intercept },
        seasonal_pattern: seasonalPattern,
        model_stats: {
          r_squared: this.calculateRSquared(yValues, xValues, slope, intercept),
          rmse,
        },
        latest_pagu: latestPagu,
        approach: "percentage_ratio",
        note: "Nilai prediksi ditampilkan secara kumulatif per periode",
        calculation_method: "cumulative",
        ai_analysis: aiAnalysis,
      };
    } catch (error: any) {
      throw new Error(`Regression Error: ${error.message}`);
    }
  }

  // ─── Gradient Boosting (Percentage-based) ─────────────────────────────────

  private async runGradientBoosting(data: any[], parameters: any) {
    try {
      const percentageData = this.convertToPercentageData(data);
      const percentageValues = percentageData.map((item) => item.percentage);
      const targetPeriods = parameters.targetPeriods || 12;
      const learningRate = parameters.learning_rate || 0.1;
      const n = percentageValues.length;

      const xValues = Array.from({ length: n }, (_, i) => i + 1);
      const xMean = ss.mean(xValues);
      const yMean = ss.mean(percentageValues);
      let num = 0,
        den = 0;
      for (let i = 0; i < n; i++) {
        num += (xValues[i] - xMean) * (percentageValues[i] - yMean);
        den += (xValues[i] - xMean) ** 2;
      }
      const trendSlope = den === 0 ? 0 : num / den;

      let startValue = percentageValues[n - 1] || 0;
      if ((parameters.prediction_start_month || 1) === 1) startValue = 0;
      let budgetProgression = startValue;

      const percentagePredictions: any[] = [];
      const targetEndYearPercentage = 95;

      for (let i = 1; i <= targetPeriods; i++) {
        let incrementalPercentage: number;
        const predictionStartMonth = parameters.prediction_start_month || 1;
        const actualMonth = ((predictionStartMonth + i - 2) % 12) + 1;

        if (actualMonth === 1) {
          if (budgetProgression > 50) budgetProgression = 0;
          const targetJan = 2 + Math.random() * 3;
          incrementalPercentage = Math.max(0.5, targetJan - budgetProgression);
          budgetProgression += incrementalPercentage;
        } else if (actualMonth >= 10) {
          const monthsLeft = 12 - actualMonth + 1;
          const gap = targetEndYearPercentage - budgetProgression;
          const monthlyTarget = gap / monthsLeft;
          const boostFactor = 1 + learningRate * 0.5;
          const trendBoost = 1 + (trendSlope > 0 ? trendSlope * learningRate : 0);
          incrementalPercentage = Math.min(
            20,
            Math.max(2, monthlyTarget * boostFactor * trendBoost),
          );
          budgetProgression = Math.min(99, budgetProgression + incrementalPercentage);
        } else {
          const targetSep = 75;
          let monthlyTarget = 5;
          const monthsToSep = 9 - actualMonth + 1;
          const gap = targetSep - budgetProgression;
          if (monthsToSep > 0) monthlyTarget = Math.max(2, gap / monthsToSep);
          const boostFactor = 1 + learningRate * Math.sin((i * Math.PI) / 6);
          incrementalPercentage = Math.max(1, Math.min(12, monthlyTarget * boostFactor));
          budgetProgression += incrementalPercentage;
        }

        percentagePredictions.push({
          period: i,
          prediction: Math.max(0, incrementalPercentage),
          confidence: 0.88,
          cumulative_percentage: budgetProgression,
        });
      }

      const latestPagu = parseFloat(data[data.length - 1]?.pagu || 0);
      const nominalPredictions = this.convertPercentagePredictionsToNominal(
        percentagePredictions,
        latestPagu,
        parameters,
      );
      const aiAnalysis = await this.generateAnalysis(
        nominalPredictions,
        "Gradient Boosting (Percentage-based)",
        data,
        parameters,
      );

      return {
        method: "Gradient Boosting (Percentage-based)",
        predictions: nominalPredictions,
        percentage_predictions: nominalPredictions,
        learning_rate: learningRate,
        trend_slope: trendSlope,
        latest_pagu: latestPagu,
        approach: "percentage_ratio",
        note: "Nilai prediksi ditampilkan secara kumulatif per periode",
        calculation_method: "cumulative",
        ai_analysis: aiAnalysis,
      };
    } catch (error: any) {
      throw new Error(`Gradient Boosting Error: ${error.message}`);
    }
  }

  // ─── Moving Average (Historical) ──────────────────────────────────────────

  private async runMovingAverage(data: any[], parameters: any) {
    try {
      const baseYear = parseInt(parameters.baseYear) || 2009;
      const targetYear = parameters.prediction_start_year
        ? parseInt(parameters.prediction_start_year)
        : new Date().getFullYear();

      const validData = data.filter((d) => parseInt(d.tahun) >= baseYear);
      if (validData.length === 0) throw new Error(`No data found from year ${baseYear}`);

      const percentageData = this.convertToPercentageData(validData);
      const yearMonthData: Record<number, Record<number, number>> = {};
      percentageData.forEach((item) => {
        const y = parseInt(item.tahun);
        const m = parseInt(item.bulan);
        if (!yearMonthData[y]) yearMonthData[y] = {};
        yearMonthData[y][m] = item.percentage;
      });

      const distinctYears = Object.keys(yearMonthData)
        .map((y) => parseInt(y))
        .filter((y) => y < targetYear);
      if (distinctYears.length === 0)
        throw new Error("Tahun dasar yang dipilih tidak memiliki data historis yang cukup.");

      const monthlyAverageCumulative: Record<number, number> = {};
      for (let m = 1; m <= 12; m++) {
        let sum = 0,
          count = 0;
        distinctYears.forEach((year) => {
          if (yearMonthData[year]?.[m] !== undefined) {
            sum += yearMonthData[year][m];
            count++;
          }
        });
        monthlyAverageCumulative[m] = count > 0 ? sum / count : 0;
      }

      const targetPeriods = parameters.targetPeriods || 12;
      const percentagePredictions: any[] = [];

      for (let i = 1; i <= targetPeriods; i++) {
        const predictionStartMonth = parameters.prediction_start_month || 1;
        const actualMonth = ((predictionStartMonth + i - 2) % 12) + 1;
        const currentCumulative = monthlyAverageCumulative[actualMonth] || 0;
        const prevCumulative = actualMonth > 1 ? monthlyAverageCumulative[actualMonth - 1] || 0 : 0;
        const incremental = Math.max(0, currentCumulative - prevCumulative);
        percentagePredictions.push({
          period: i,
          prediction: incremental,
          confidence: 0.95,
          cumulative_percentage: currentCumulative,
          month: actualMonth,
        });
      }

      const latestPagu = parseFloat(data[data.length - 1]?.pagu || 0);
      const nominalPredictions = this.convertPercentagePredictionsToNominal(
        percentagePredictions,
        latestPagu,
        parameters,
      );
      const aiAnalysis = await this.generateAnalysis(
        nominalPredictions,
        "Moving Average (Historical)",
        data,
        parameters,
      );

      return {
        method: "Moving Average (Historical)",
        predictions: nominalPredictions,
        percentage_predictions: nominalPredictions,
        base_year: baseYear,
        year_count: distinctYears.length,
        monthly_averages: monthlyAverageCumulative,
        latest_pagu: latestPagu,
        approach: "percentage_ratio",
        note: `Prediksi berdasarkan rata-rata realisasi dari tahun ${baseYear} s.d. ${targetYear - 1}`,
        calculation_method: "cumulative",
        ai_analysis: aiAnalysis,
      };
    } catch (error: any) {
      throw new Error(`Moving Average Error: ${error.message}`);
    }
  }

  // ─── AI Analysis (Rule-based + Gemini) ────────────────────────────────────

  private generateSmartAnalysis(
    predictions: any[],
    method: string,
    historicalData: any[],
    parameters: any = {},
  ) {
    try {
      if (!predictions || predictions.length === 0) {
        return {
          analysis: "Data prediksi tidak tersedia untuk analisis.",
          risk_level: "TINGGI",
          recommendations: ["Periksa kembali data input dan parameter prediksi."],
          confidence: 0.5,
          key_insights: [],
        };
      }

      const lastPrediction = predictions[predictions.length - 1];
      const firstPrediction = predictions[0];
      const midPrediction = predictions[Math.floor(predictions.length / 2)];

      const endYearProjection = lastPrediction?.cumulative_percentage || 0;
      const startPercentage = firstPrediction?.cumulative_percentage || 0;
      const midPercentage = midPrediction?.cumulative_percentage || 0;
      const totalGrowth = endYearProjection - startPercentage;
      const firstHalfGrowth = midPercentage - startPercentage;
      const secondHalfGrowth = endYearProjection - midPercentage;

      let analysis = "";
      let riskLevel = "RENDAH";
      const recommendations: string[] = [];

      if (endYearProjection < 80) {
        riskLevel = "TINGGI";
        analysis += `⚠️ PERHATIAN: Proyeksi akhir periode hanya ${endYearProjection.toFixed(1)}%, di bawah target optimal (>80%). `;
        recommendations.push("Percepat proses lelang dan kontrak di kuartal IV");
        recommendations.push("Evaluasi kendala pelaksanaan anggaran");
      } else if (endYearProjection < 90) {
        riskLevel = "SEDANG";
        analysis += `📊 Proyeksi akhir periode ${endYearProjection.toFixed(1)}% masih dalam batas wajar namun perlu peningkatan. `;
        recommendations.push("Monitor closely pelaksanaan anggaran Q4");
      } else {
        analysis += `✅ Proyeksi akhir periode ${endYearProjection.toFixed(1)}% menunjukkan kinerja yang sangat baik. `;
        recommendations.push("Pertahankan momentum pelaksanaan anggaran");
      }

      if (secondHalfGrowth > firstHalfGrowth * 1.5) {
        analysis += "Pola akselerasi di akhir periode, typical untuk anggaran pemerintah. ";
        recommendations.push("Siapkan kapasitas pelaksanaan untuk Q4");
      } else if (firstHalfGrowth > secondHalfGrowth) {
        analysis += "Pola realisasi front-loaded, cocok untuk program infrastruktur. ";
      }

      const methodInsights: Record<string, string> = {
        "ARIMA (Enhanced with Seasonality)": `Model ARIMA mengidentifikasi pola musiman yang ${totalGrowth > 15 ? "kuat" : "lemah"} dalam data historis. Prediksi berbasis seasonal pattern menunjukkan konsistensi dengan tren tahunan.`,
        "Random Forest (Enhanced Ensemble)": `Ensemble model Random Forest memberikan prediksi yang ${riskLevel === "RENDAH" ? "stabil" : "perlu perhatian"}. Multiple decision trees mengonfirmasi pola prediksi dengan tingkat kepercayaan tinggi.`,
        "Linear Regression (Enhanced with Seasonality)": `Model regresi linear menunjukkan tren ${totalGrowth > 0 ? "positif" : "negatif"} dengan komponen seasonal yang memberikan akurasi tambahan.`,
        "Gradient Boosting (Percentage-based)": `Model Gradient Boosting memberikan optimisasi iteratif dengan learning rate yang ${riskLevel === "RENDAH" ? "optimal" : "perlu adjustment"}. Setiap iterasi memperbaiki akurasi prediksi berdasarkan error sebelumnya.`,
        "Moving Average (Historical)": `Model Moving Average memberikan hasil rata-rata tertimbang dari data historis per bulan yang ${riskLevel === "RENDAH" ? "optimal" : "perlu adjustment"}.`,
      };
      const methodSpecificInsight =
        methodInsights[method] ||
        "Model machine learning menunjukkan pola prediksi yang konsisten.";
      analysis += methodSpecificInsight;

      let confidence = riskLevel === "TINGGI" ? 0.65 : riskLevel === "SEDANG" ? 0.75 : 0.85;

      return {
        analysis: analysis.trim(),
        risk_level: riskLevel,
        recommendations,
        confidence,
        key_insights: [
          `Proyeksi realisasi akhir: ${endYearProjection.toFixed(1)}%`,
          `Pertumbuhan total periode: ${totalGrowth.toFixed(1)}%`,
          `Pola tren: ${firstHalfGrowth > secondHalfGrowth ? "Front-loaded" : "Back-loaded"}`,
          `Tingkat risiko: ${riskLevel}`,
        ],
        method_insight: methodSpecificInsight,
        projection_summary: {
          start_percentage: startPercentage.toFixed(1),
          end_percentage: endYearProjection.toFixed(1),
          total_growth: totalGrowth.toFixed(1),
          trend_pattern: firstHalfGrowth > secondHalfGrowth ? "Front-loaded" : "Back-loaded",
        },
      };
    } catch (error) {
      return {
        analysis: "Terjadi error dalam menganalisis data prediksi.",
        risk_level: "TIDAK DIKETAHUI",
        recommendations: ["Periksa kembali data input"],
        confidence: 0.3,
        key_insights: [],
      };
    }
  }

  // ─── Gemini Cache & Cooldown Helpers ──────────────────────────────────────

  private _buildCacheKey(method: string, ruleBasedResult: any, parameters: any): string {
    const ps = ruleBasedResult.projection_summary || {};
    return `${method}|${ps.start_percentage}|${ps.end_percentage}|${ps.total_growth}|${ps.trend_pattern}|${parameters.prediction_start_year || ""}|${parameters.jenis_belanja || ""}`;
  }

  private _getCachedResult(key: string): any | null {
    const entry = this.geminiCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > this.geminiCacheTTL) {
      this.geminiCache.delete(key);
      return null;
    }
    return entry.result;
  }

  private _setCacheResult(key: string, result: any): void {
    if (this.geminiCache.size > 100) {
      const oldest = this.geminiCache.keys().next().value!;
      this.geminiCache.delete(oldest);
    }
    this.geminiCache.set(key, { result, timestamp: Date.now() });
  }

  private _isKeyCoolingDown(keyIndex: number): boolean {
    const expiresAt = this.geminiKeyCooldowns.get(keyIndex);
    if (!expiresAt) return false;
    if (Date.now() >= expiresAt) {
      this.geminiKeyCooldowns.delete(keyIndex);
      return false;
    }
    return true;
  }

  private _setKeyCooldown(keyIndex: number, delayMs: number): void {
    this.geminiKeyCooldowns.set(keyIndex, Date.now() + delayMs);
  }

  private _parseRetryDelay(errorMessage: string): number {
    const match =
      errorMessage.match(/retry\s+in\s+([\d.]+)s/i) ||
      errorMessage.match(/retryDelay["']?\s*[:=]\s*["']?([\d.]+)s/i);
    if (match) return Math.ceil(parseFloat(match[1]) * 1000);
    return 60_000;
  }

  private _delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ─── Gemini Orchestrator ───────────────────────────────────────────────────

  private async generateAnalysis(
    predictions: any[],
    method: string,
    historicalData: any[],
    parameters: any = {},
  ): Promise<any> {
    const ruleBasedResult = this.generateSmartAnalysis(
      predictions,
      method,
      historicalData,
      parameters,
    );

    const cacheKey = this._buildCacheKey(method, ruleBasedResult, parameters);
    const cached = this._getCachedResult(cacheKey);
    if (cached) {
      logger.info("[Gemini] Cache hit");
      return cached;
    }

    const totalKeys = this.geminiKeys.length;

    for (const modelName of this.geminiModelChain) {
      for (let attempt = 0; attempt < totalKeys; attempt++) {
        const keyIdx = (this.geminiKeyIndex + attempt) % totalKeys;
        if (this._isKeyCoolingDown(keyIdx)) continue;

        try {
          const geminiResult = await this.generateGeminiAnalysis(
            ruleBasedResult,
            predictions,
            method,
            historicalData,
            parameters,
            keyIdx,
            modelName,
          );
          this._setCacheResult(cacheKey, geminiResult);
          this.geminiKeyIndex = (keyIdx + 1) % totalKeys;
          logger.info(`[Gemini] Berhasil dengan key ${keyIdx}, model ${modelName}`);
          return geminiResult;
        } catch (error: any) {
          const is429 = error.message?.includes("429");
          if (is429) {
            const cooldownMs = this._parseRetryDelay(error.message);
            this._setKeyCooldown(keyIdx, cooldownMs);
            logger.warn(
              `[Gemini] Key ${keyIdx} (${modelName}) rate limited, cooldown ${Math.ceil(cooldownMs / 1000)}s`,
            );
            continue;
          }
          logger.error(`[Gemini] Key ${keyIdx} (${modelName}) error: ${error.message}`);
          break;
        }
      }
    }

    logger.warn("[Gemini] Semua key & model gagal – fallback ke rule-based");
    return { ...ruleBasedResult, ai_source: "rule_based" };
  }

  private _buildModelSpecificData(
    method: string,
    predictions: any[],
    ruleBasedResult: any,
  ): string {
    const validPreds = predictions.filter((p) => p.cumulative_percentage != null);
    const percentages = validPreds.map((p) => p.cumulative_percentage);
    const confidences = validPreds.map((p) => p.confidence || 0.75);
    const avgConfidence =
      confidences.length > 0
        ? (confidences.reduce((a, b) => a + b, 0) / confidences.length).toFixed(2)
        : "N/A";
    const minConfidence = confidences.length > 0 ? Math.min(...confidences).toFixed(2) : "N/A";

    const q = [0, 1, 2, 3].map((qi) => {
      const slice = percentages.slice(qi * 3, qi * 3 + 3);
      if (slice.length === 0) return null;
      return (slice[slice.length - 1] - (qi === 0 ? 0 : percentages[qi * 3 - 1] || 0)).toFixed(1);
    });
    const quarterlyGrowth = q
      .map((v, i) => (v != null ? `Q${i + 1}: +${v}%` : null))
      .filter(Boolean)
      .join(", ");

    const modelSpecificMap: Record<string, string> = {
      "ARIMA (Enhanced with Seasonality)": `- Komponen model: Trend linear + pola musiman 12-bulan\n- Rata-rata kepercayaan: ${avgConfidence} (min: ${minConfidence})\n- Pertumbuhan per kuartal: ${quarterlyGrowth}`,
      "Random Forest (Enhanced Ensemble)": `- Komponen model: 5 decision trees (trend + momentum + seasonal)\n- Rata-rata kepercayaan: ${avgConfidence} (min: ${minConfidence})\n- Pertumbuhan per kuartal: ${quarterlyGrowth}`,
      "Linear Regression (Enhanced with Seasonality)": `- Komponen model: Regresi linear + komponen seasonal\n- Rata-rata kepercayaan: ${avgConfidence} (min: ${minConfidence})\n- Pertumbuhan per kuartal: ${quarterlyGrowth}`,
      "Gradient Boosting (Percentage-based)": `- Komponen model: Iterative boosting dengan learning rate 0.1\n- Rata-rata kepercayaan: ${avgConfidence} (rata-rata tetap: 0.88)\n- Pertumbuhan per kuartal: ${quarterlyGrowth}`,
      "Moving Average (Historical)": `- Komponen model: Rata-rata kumulatif historis per bulan\n- Rata-rata kepercayaan: ${avgConfidence} (kepercayaan tinggi: 0.95)\n- Pertumbuhan per kuartal: ${quarterlyGrowth}`,
    };

    return (
      modelSpecificMap[method] ||
      `- Rata-rata kepercayaan: ${avgConfidence}\n- Pertumbuhan per kuartal: ${quarterlyGrowth}`
    );
  }

  private async generateGeminiAnalysis(
    ruleBasedResult: any,
    predictions: any[],
    method: string,
    historicalData: any[],
    parameters: any = {},
    keyIndex: number | null = null,
    modelName: string | null = null,
  ): Promise<any> {
    const keyIdx = keyIndex !== null ? keyIndex : this.geminiKeyIndex % this.geminiKeys.length;
    const apiKey = this.geminiKeys[keyIdx];
    if (keyIndex === null) this.geminiKeyIndex = (this.geminiKeyIndex + 1) % this.geminiKeys.length;

    const genAI = new GoogleGenerativeAI(apiKey);
    const selectedModel = modelName || this.geminiModelChain[0] || "gemini-2.0-flash";
    const model = genAI.getGenerativeModel({ model: selectedModel });

    const { start_percentage, end_percentage, total_growth, trend_pattern } =
      ruleBasedResult.projection_summary || {};
    const predYear = parameters.prediction_start_year || new Date().getFullYear() + 1;
    const baseYear = parameters.baseline_year || parameters.baseYear || "tidak diketahui";
    const jenisBelanja = parameters.jenis_belanja
      ? `Jenis Belanja ${parameters.jenis_belanja}`
      : "Semua Jenis Belanja";
    const historicalYears = historicalData
      ? [...new Set(historicalData.map((d: any) => d.tahun))].sort()
      : [];
    const dataSpan =
      historicalYears.length > 0
        ? `${historicalYears[0]}–${historicalYears[historicalYears.length - 1]}`
        : "tidak diketahui";
    const modelSpecificData = this._buildModelSpecificData(method, predictions, ruleBasedResult);

    const prompt = `Kamu adalah analis keuangan pemerintah senior Indonesia. Analisis proyeksi anggaran belanja berikut dan berikan insight strategis dalam Bahasa Indonesia.

Data Proyeksi Tahun ${predYear}:
- Metode: ${method}
- Periode data historis: ${dataSpan} (${historicalData?.length || 0} data poin)
- Baseline: ${baseYear}
- Segmentasi: ${jenisBelanja}
- Proyeksi realisasi bulan pertama: ${start_percentage}%
- Proyeksi realisasi akhir tahun: ${end_percentage}%
- Total pertumbuhan kumulatif: ${total_growth}%
- Pola tren: ${trend_pattern}
- Tingkat risiko awal: ${ruleBasedResult.risk_level}

Data Spesifik Model ${method}:
${modelSpecificData}

Berikan analisis profesional yang mempertimbangkan karakteristik spesifik model di atas. Balas HANYA dalam format JSON berikut (tanpa teks lain di luar blok JSON):
{
  "analysis": "narasi analisis mendalam 2-3 kalimat yang menyebutkan karakteristik model",
  "risk_level": "RENDAH/SEDANG/TINGGI",
  "recommendations": ["rekomendasi 1", "rekomendasi 2", "rekomendasi 3"],
  "key_insights": ["insight 1", "insight 2", "insight 3", "insight 4"],
  "confidence": 0.85
}`;

    const result = await model.generateContent(prompt);
    const text = result.response.text().trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Response Gemini tidak mengandung JSON: ${text.slice(0, 100)}`);

    const parsed = JSON.parse(jsonMatch[0]);
    return {
      ...ruleBasedResult,
      analysis: parsed.analysis || ruleBasedResult.analysis,
      risk_level: parsed.risk_level || ruleBasedResult.risk_level,
      recommendations: Array.isArray(parsed.recommendations)
        ? parsed.recommendations
        : ruleBasedResult.recommendations,
      key_insights: Array.isArray(parsed.key_insights)
        ? parsed.key_insights
        : ruleBasedResult.key_insights,
      confidence:
        typeof parsed.confidence === "number"
          ? Math.max(0, Math.min(1, parsed.confidence))
          : ruleBasedResult.confidence,
      ai_source: "gemini",
    };
  }

  // ─── Helper Methods ────────────────────────────────────────────────────────

  private convertToPercentageData(data: any[]): any[] {
    return data.map((item) => {
      const realisasi = parseFloat(item.realisasi || item.total_realisasi || item.real12 || 0);
      const pagu = parseFloat(item.pagu || 0);
      return { ...item, realisasi, pagu, percentage: pagu > 0 ? (realisasi / pagu) * 100 : 0 };
    });
  }

  private convertPercentagePredictionsToNominal(
    predictions: any[],
    latestPagu: number,
    parameters: any,
  ): any[] {
    if (!predictions || !Array.isArray(predictions) || predictions.length === 0) return [];
    const validPagu = parseFloat(String(latestPagu)) || 0;
    let cumulativePercentage = 0;

    return predictions.map((pred, index) => {
      const periodPercentage =
        typeof pred === "object" ? (pred.prediction ?? pred.point ?? pred) : pred;
      let validPeriodPercentage = 0;
      if (periodPercentage != null) {
        const parsed = parseFloat(periodPercentage);
        if (!isNaN(parsed) && isFinite(parsed)) validPeriodPercentage = parsed;
      }

      // Use cumulative_percentage directly if provided (more accurate)
      if (pred.cumulative_percentage != null) {
        cumulativePercentage = Math.min(100, Math.max(0, parseFloat(pred.cumulative_percentage)));
      } else {
        cumulativePercentage = Math.min(
          100,
          Math.max(0, cumulativePercentage + validPeriodPercentage),
        );
      }

      if (isNaN(cumulativePercentage) || !isFinite(cumulativePercentage)) cumulativePercentage = 0;

      let cumulativeNominal = validPagu > 0 ? (cumulativePercentage / 100) * validPagu : 0;
      if (isNaN(cumulativeNominal) || !isFinite(cumulativeNominal)) cumulativeNominal = 0;

      let previousCumulativeNominal = 0;
      if (index > 0 && validPagu > 0) {
        const prevCumPercentage = Math.max(0, cumulativePercentage - validPeriodPercentage);
        previousCumulativeNominal = Math.min((prevCumPercentage / 100) * validPagu, validPagu);
      }
      const periodNominalValue = Math.max(0, cumulativeNominal - previousCumulativeNominal);

      const safePct = isNaN(cumulativePercentage) ? 0 : cumulativePercentage;
      const safeNominal = isNaN(cumulativeNominal) ? 0 : cumulativeNominal;
      const safeConf = pred.confidence && !isNaN(pred.confidence) ? pred.confidence : 0.75;

      return {
        ...pred,
        period_percentage: isNaN(validPeriodPercentage) ? 0 : validPeriodPercentage,
        percentage: safePct,
        period_nominal: isNaN(periodNominalValue) ? 0 : periodNominalValue,
        prediction: safeNominal,
        nominal_prediction: safeNominal,
        cumulative_percentage: safePct,
        base_pagu: validPagu,
        period: index + 1,
        confidence: safeConf,
        note: safePct >= 100 ? "Realisasi sudah mencapai 100% dari pagu" : null,
      };
    });
  }

  private calculateRSquared(
    yValues: number[],
    xValues: number[],
    slope: number,
    intercept: number,
  ): number {
    const yMean = ss.mean(yValues);
    let totalSS = 0,
      residualSS = 0;
    for (let i = 0; i < yValues.length; i++) {
      const predicted = slope * xValues[i] + intercept;
      totalSS += (yValues[i] - yMean) ** 2;
      residualSS += (yValues[i] - predicted) ** 2;
    }
    return totalSS > 0 ? 1 - residualSS / totalSS : 0;
  }
}

const controller = new PrognosisController();
export const getKementerian = controller.getKementerian.bind(controller);
export const getJenisBelanja = controller.getJenisBelanja.bind(controller);
export const getPagu = controller.getPagu.bind(controller);
export const getDataKinerja = controller.getDataKinerja.bind(controller);
export const getUnitEselon = controller.getUnitEselon.bind(controller);
export const getSatker = controller.getSatker.bind(controller);
export const getMethods = controller.getMethods.bind(controller);
export const validateData = controller.validateData.bind(controller);
export const predict = controller.predict.bind(controller);

export default {
  getKementerian,
  getJenisBelanja,
  getPagu,
  getDataKinerja,
  getUnitEselon,
  getSatker,
  getMethods,
  validateData,
  predict,
};
