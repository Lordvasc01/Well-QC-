import type {
  ColumnConfig,
  ConfigChangeEvent,
  DataPointRow,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";

export const HAWK_WELL_HEADER: WellHeaderMetadata = {
  field: "HAWK",
  lease: "HAWK",
  wellNumber: "3",
  state: "TX",
  formation: "EAGLE FORD",
  initialPressurePsi: 5650,
  reservoirTempF: 225,
  netPayFt: 67.17,
  porosity: 0.063,
  waterSaturation: 0.271,
  oilGravityApi: 34.6,
  initialGorScfBbl: 275,
  bubblePointPsi: 1370,
  tvdFt: 7516.68,
  lateralLengthFt: 10672,
  stages: 68,
  clusters: 1020,
  proppantLbs: 38064782,
  fluidBbls: 596128,
  pressureLossCorrelation: "Beggs & Brill",
  description:
    "Exterior well on a 3-well pad that was shut-in due to market conditions. Interpreted well response showed decreased productivity post shut-in period.",
  rawPairs: [
    { key: "Field", value: "HAWK" },
    { key: "Lease", value: "HAWK" },
    { key: "Well Number", value: "3" },
    { key: "State", value: "TX" },
    { key: "Formation/Reservoir", value: "EAGLE FORD" },
    { key: "Initial Pressure Estimate (psi)", value: "5650" },
    { key: "Reservoir Temperature (deg F)", value: "225" },
    { key: "Net Pay (ft)", value: "67.17" },
    { key: "Porosity", value: "0.063" },
    { key: "Water Saturation", value: "0.271" },
    { key: "Oil Gravity (API)", value: "34.6" },
    { key: "Initial GOR (scf/bbl)", value: "275" },
    { key: "Bubble Point Pressure (psi)", value: "1370" },
    { key: "TVD (ft)", value: "7516.675" },
    { key: "Lateral Length (ft)", value: "10672" },
    { key: "# Stages", value: "68" },
    { key: "# Clusters", value: "1020" },
    { key: "Pressure Loss Correlation", value: "Beggs & Brill" },
  ],
};

export const HAWK_CONFIG_EVENTS: ConfigChangeEvent[] = [
  {
    day: 0,
    productionPath: "Tubing",
    correlation: "Beggs & Brill",
    tubingIdIn: 1.995,
    tubingDepthFt: 7325,
  },
  {
    day: 40,
    productionPath: "Gas Lift",
    correlation: "Beggs & Brill",
    tubingIdIn: 1.995,
    tubingDepthFt: 7325,
  },
  {
    day: 125,
    productionPath: "Tubing",
    correlation: "Beggs & Brill",
    tubingIdIn: 1.995,
    tubingDepthFt: 7325,
  },
  {
    day: 233,
    productionPath: "Gas Lift",
    correlation: "Beggs & Brill",
    tubingIdIn: 1.995,
    tubingDepthFt: 7325,
  },
];

export const HAWK_WORKBOOK_INFO: ParsedWorkbookInfo = {
  fileName: "SPE_Dataset_1_HAWK_Well_3_Demo.xlsx",
  fileFormat: "xlsx",
  sheetNames: ["Well_Header_Config", "Daily_Production_Logs"],
  headerSheetName: "Well_Header_Config",
  dataSheetName: "Daily_Production_Logs",
  indexType: "time",
  nullSentinel: null,
};

export const HAWK_COLUMNS: ColumnConfig[] = [
  {
    id: "oil_rate",
    name: "Oil Rate (STB/d)",
    standardMnemonic: "QO",
    label: "Débit Huile",
    unit: "STB/d",
    role: "oilRate",
    isNumeric: true,
    selectedForQc: true,
    color: "#059669",
  },
  {
    id: "gas_rate",
    name: "Gas Rate (Mcf/d)",
    standardMnemonic: "QG",
    label: "Débit Gaz",
    unit: "Mcf/d",
    role: "gasRate",
    isNumeric: true,
    selectedForQc: true,
    color: "#DC2626",
  },
  {
    id: "water_rate",
    name: "Water Rate (STB/d)",
    standardMnemonic: "QW",
    label: "Débit Eau",
    unit: "STB/d",
    role: "waterRate",
    isNumeric: true,
    selectedForQc: true,
    color: "#0284C7",
  },
  {
    id: "bhp",
    name: "BHP (psi)",
    standardMnemonic: "BHP",
    label: "Pression Fond (BHP)",
    unit: "psi",
    role: "bhp",
    isNumeric: true,
    selectedForQc: true,
    color: "#1D4ED8",
  },
  {
    id: "thp",
    name: "THP (psi)",
    standardMnemonic: "THP",
    label: "Pression Tête (THP)",
    unit: "psi",
    role: "thp",
    isNumeric: true,
    selectedForQc: true,
    color: "#D97706",
  },
  {
    id: "gas_lift",
    name: "Gas Lift Inj (Mcf/d)",
    standardMnemonic: "GLIR",
    label: "Injection Gas Lift",
    unit: "Mcf/d",
    role: "gasLift",
    isNumeric: true,
    selectedForQc: true,
    color: "#6366F1",
  },
];

// Deterministic pseudo-random generator so the demo dataset is reproducible
function seededNoise(day: number, salt: number): number {
  const x = Math.sin(day * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export function buildHawkSampleRows(): DataPointRow[] {
  const rows: DataPointRow[] = [];
  const totalDays = 260;

  for (let day = 1; day <= totalDays; day++) {
    const isGasLift = (day >= 40 && day < 125) || day >= 233;
    const isShutIn = day >= 152 && day <= 171;
    const postShutInFactor = day > 171 ? 0.78 : 1.0; // Reflects PDF note: decreased productivity post shut-in
    const liftBoost = isGasLift ? 1.16 : 1.0;

    // Hyperbolic Eagle Ford decline
    const baseOil = 1120 / Math.pow(1 + 0.018 * day, 0.78);
    let oil: number | null = isShutIn
      ? 0
      : Number((baseOil * liftBoost * postShutInFactor * (1 + seededNoise(day, 1) * 0.025)).toFixed(1));

    // GOR increases once BHP drops below Bubble Point (1370 psi)
    let bhpBase = 4850 * Math.exp(-0.0056 * day) + 620;
    if (isShutIn) {
      // Pressure build-up during shut-in
      bhpBase += (day - 151) * 38;
    }
    let bhp: number | null = Number((bhpBase + seededNoise(day, 2) * 18).toFixed(1));

    const effectiveGor = bhp < 1370 ? 275 + (1370 - bhp) * 0.65 : 275;
    let gas: number | null = isShutIn
      ? 0
      : Number((((oil ?? 0) * effectiveGor) / 1000 * (1 + seededNoise(day, 3) * 0.03)).toFixed(1));

    let water: number | null = isShutIn
      ? 0
      : Number((420 / Math.pow(1 + 0.011 * day, 0.55) * (1 + seededNoise(day, 4) * 0.03)).toFixed(1));

    let thp: number | null = isShutIn
      ? Number((bhp * 0.48).toFixed(1))
      : Number(
          (
            Math.max(180, bhp * (isGasLift ? 0.34 : 0.28) - (water ?? 0) * 0.25) +
            seededNoise(day, 5) * 9
          ).toFixed(1)
        );

    let gasLift: number | null = isShutIn ? 0 : isGasLift ? Number((850 + seededNoise(day, 6) * 20).toFixed(1)) : 0;

    // Inject realistic QC anomalies found in SPE Excel files:
    // 1. Sentinel -999.25 gap in BHP (Days 56-68)
    if (day >= 56 && day <= 68) {
      bhp = -999.25;
    }
    // 2. Blank/null gap in BHP (Days 196-205)
    if (day >= 196 && day <= 205) {
      bhp = null;
    }
    // 3. Sensor flatline in THP (Days 92-99)
    if (day >= 92 && day <= 99) {
      thp = 1042.5;
    }
    // 4. Spike outlier in Gas Rate (Day 112) & Oil Rate (Day 214)
    if (day === 112) {
      gas = 1480.0;
    }
    if (day === 214) {
      oil = 895.0;
    }
    // 5. Impossible negative rate error (Day 81)
    if (day === 81) {
      water = -14.2;
    }

    rows.push({
      rowIndex: day - 1,
      indexValue: day,
      indexLabel: `J${day}`,
      modeLabel: isShutIn ? "Shut-in" : isGasLift ? "Gas Lift" : "Tubing",
      rawValues: {
        oil_rate: oil,
        gas_rate: gas,
        water_rate: water,
        bhp,
        thp,
        gas_lift: gasLift,
      },
      cleanedValues: {
        oil_rate: oil,
        gas_rate: gas,
        water_rate: water,
        bhp,
        thp,
        gas_lift: gasLift,
      },
      flags: {},
      imputedBy: {},
      isShutInRow: isShutIn,
    });
  }

  return rows;
}
