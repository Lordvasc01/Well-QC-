export type CurveRole =
  | "index"
  | "oilRate"
  | "gasRate"
  | "waterRate"
  | "bhp"
  | "thp"
  | "casingPressure"
  | "choke"
  | "gasLift"
  | "gammaRay"
  | "resistivity"
  | "density"
  | "neutron"
  | "sonic"
  | "mode"
  | "other";

export type ImputationMethod =
  | "none"
  | "linear"
  | "pchip"
  | "multivariate_regression"
  | "median_despike";

export type QcFlagType =
  | "nominal"
  | "missing"
  | "sentinel"
  | "negative"
  | "flatline"
  | "spike"
  | "below_bubble_point"
  | "shut_in"
  | "imputed";

export interface WellHeaderMetadata {
  field: string;
  lease: string;
  wellNumber: string;
  state: string;
  formation: string;
  initialPressurePsi: number | null;
  reservoirTempF: number | null;
  netPayFt: number | null;
  porosity: number | null;
  waterSaturation: number | null;
  oilGravityApi: number | null;
  initialGorScfBbl: number | null;
  bubblePointPsi: number | null;
  tvdFt: number | null;
  lateralLengthFt: number | null;
  stages: number | null;
  clusters: number | null;
  proppantLbs: number | null;
  fluidBbls: number | null;
  pressureLossCorrelation: string;
  description: string;
  rawPairs: Array<{ key: string; value: string }>;
}

export interface ConfigChangeEvent {
  day: number;
  productionPath: string;
  correlation: string;
  tubingIdIn: number | null;
  tubingDepthFt: number | null;
}

export interface ColumnConfig {
  id: string;
  name: string;
  label: string;
  unit: string;
  role: CurveRole;
  isNumeric: boolean;
  selectedForQc: boolean;
  color: string;
}

export interface DataPointRow {
  rowIndex: number;
  indexValue: number;
  indexLabel: string;
  modeLabel?: string;
  rawValues: Record<string, number | null>;
  cleanedValues: Record<string, number | null>;
  flags: Record<string, QcFlagType[]>;
  imputedBy: Record<string, ImputationMethod | null>;
  isShutInRow: boolean;
}

export interface AnomalyRecord {
  id: string;
  rowIndex: number;
  indexLabel: string;
  indexValue: number;
  columnId: string;
  columnName: string;
  flag: QcFlagType;
  severity: "critical" | "warning" | "info";
  rawValue: number | null;
  cleanedValue: number | null;
  message: string;
}

export interface CurveSummary {
  columnId: string;
  name: string;
  label: string;
  unit: string;
  role: CurveRole;
  totalPoints: number;
  validPoints: number;
  missingCount: number;
  sentinelCount: number;
  negativeCount: number;
  flatlineCount: number;
  spikeCount: number;
  belowPbCount: number;
  imputedCount: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  completenessPct: number;
  appliedMethod: ImputationMethod;
  rSquared?: number | null;
}

export interface AiFinding {
  title: string;
  severity: string;
  observation: string;
  physicalCause: string;
  recommendedAction: string;
}

export interface AiImputationRecommendation {
  curveName: string;
  recommendedMethod: ImputationMethod | string;
  predictorCurves: string[];
  rationale: string;
}

export interface AiQcReport {
  executiveSummary: string;
  reliabilityLabel: string;
  shutInAndActivationInsight: string;
  keyFindings: AiFinding[];
  imputationPlan: AiImputationRecommendation[];
}

export interface ParsedWorkbookInfo {
  fileName: string;
  sheetNames: string[];
  headerSheetName: string | null;
  dataSheetName: string;
  indexType: "time" | "depth";
}
