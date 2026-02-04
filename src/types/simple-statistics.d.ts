declare module 'simple-statistics' {
    export function mean(input: number[]): number;
    export function median(input: number[]): number;
    export function mode(input: number[]): number;
    export function min(input: number[]): number;
    export function max(input: number[]): number;
    export function sum(input: number[]): number;
    export function product(input: number[]): number;
    export function quantile(input: number[], quantile: number): number;
    export function quantileRank(input: number[], value: number): number;
    export function sampleWithReplacement(input: number[], n: number): number[];
    export function shuffle(input: number[]): number[];
    export function sample(input: number[], n: number): number[];
    export function tTest(sample: number[], x: number): number;
    export function tTestTwoSample(sample1: number[], sample2: number[], difference?: number): number;
    export function linearRegression(data: Array<[number, number]>): { m: number; b: number };
    export function linearRegressionLine(m: number, b: number): (x: number) => number;
    export function linearCorrelation(data: Array<[number, number]>): number;
    export function rSquared(data: Array<[number, number]>, line: (x: number) => number): number;
    export function rootMeanSquareError(
        predicted: number[],
        actual: number[]
    ): number;
    export function standardDeviation(input: number[], sample?: boolean): number;
    export function variance(input: number[], sample?: boolean): number;
    export function standardDeviationSample(input: number[]): number;
    export function standardDeviationPopulation(input: number[]): number;
    export function variancePopulation(input: number[]): number;
    export function mad(input: number[]): number;
    export function iqr(input: number[]): number;
    export function medianAbsoluteDeviation(input: number[]): number;
    export function count(input: number[], value: number): number;
    export function countSkip(
        input: number[],
        test: (n: number) => boolean
    ): number;
    export function equal(
        test: number,
        target: number,
        tolerance?: number
    ): boolean;
    export function geometricMean(input: number[]): number;
    export function harmonicMean(input: number[]): number;
    export function rootMeanSquare(input: number[]): number;
    export function sumNthPowerDeviations(input: number[], n: number): number;
    export function chiSquaredGoodnessOfFit(
        data: number[],
        distribution: number[],
        binAccuracyEpsilon?: number
    ): { p: number; chi: number };
    export function oneSampleChiSquared(
        data: number[],
        key: (x: any) => any,
        alpha?: number
    ): boolean;
    export function km(data: any, event: any, censor: any, time: any): any;
    export function mixBlend(
        color1: string,
        color2: string,
        weight?: number
    ): string;
    export function mix(
        color1: string,
        color2: string,
        weight?: number
    ): string;
    export function hexToRgb(hex: string): { r: number; g: number; b: number } | null;
    export function rgbToHex(r: number, g: number, b: number): string;
    export function shuffleInPlace<T>(array: T[]): T[];
    export function shuffleCopy<T>(array: T[]): T[];
    export function cumSum(input: number[]): number[];
    export function cumProduct(input: number[]): number[];
    export function interquartileRange(input: number[]): number;
    export function subtractFromMean(input: number[], amount: number): number;
    export function modeSorted(input: number[]): number[];
    export function modeFast(input: number[]): number;
    export function medianSorted(input: number[]): number;
    export function meanWeighted(
        data: number[],
        weights: number[]
    ): number;
    export function meanCi(
        input: number[],
        confidence?: number
    ): [number, number];
    export function standardNormal(): number;
    export function zScore(x: number, mean: number, standardDeviation: number): number;
}
