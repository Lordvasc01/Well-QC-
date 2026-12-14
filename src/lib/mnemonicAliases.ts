import type { CurveRole } from "../types/well";

export interface MnemonicAliasDefinition {
  standardMnemonic: string;
  role: CurveRole;
  defaultUnit: string;
  labelFr: string;
  category: "production" | "pressure" | "petrophysics" | "system";
  exactTokens: string[];
  substrings: string[];
}

// Incorporates E. Ross Crain's Spec2000 & Thomas Martin's petrophysical alias tables (from welly/defaults.py)
// combined with SPE production & pressure engineering mnemonics.
export const ALIAS_DEFINITIONS: MnemonicAliasDefinition[] = [
  {
    standardMnemonic: "INDEX",
    role: "index",
    defaultUnit: "j",
    labelFr: "Index (Temps / Profondeur)",
    category: "system",
    exactTokens: [
      "DATE",
      "TIME",
      "DAY",
      "DAYS",
      "ETIM",
      "PROD_DAY",
      "DAYS_SINCE_FIRST_PROD",
      "DEPT",
      "DEPTH",
      "MD",
      "TVD",
      "TVDSS",
      "TDEP",
      "TWT",
    ],
    substrings: ["days since", "elapsed time", "measured depth", "depth", "profondeur"],
  },
  {
    standardMnemonic: "MODE",
    role: "mode",
    defaultUnit: "",
    labelFr: "Mode Activation / Statut",
    category: "system",
    exactTokens: ["MODE", "STATUS", "STATE", "PATH", "CONFIG", "PRODUCTION_PATH"],
    substrings: ["production path", "activation", "regime", "mode_"],
  },
  {
    standardMnemonic: "QO",
    role: "oilRate",
    defaultUnit: "STB/d",
    labelFr: "Débit Huile",
    category: "production",
    exactTokens: ["QO", "OIL", "OILRATE", "OIL_RATE", "BOPD", "QO_STB", "STBD", "HUILE"],
    substrings: ["oil rate", "oil_rate", "debit huile", "débit huile", "bopd", "huile"],
  },
  {
    standardMnemonic: "QG",
    role: "gasRate",
    defaultUnit: "Mcf/d",
    labelFr: "Débit Gaz",
    category: "production",
    exactTokens: ["QG", "GAS", "GASRATE", "GAS_RATE", "MCFD", "MMSCFD", "GAZ"],
    substrings: ["gas rate", "gas_rate", "debit gaz", "débit gaz", "mcfd"],
  },
  {
    standardMnemonic: "QW",
    role: "waterRate",
    defaultUnit: "STB/d",
    labelFr: "Débit Eau",
    category: "production",
    exactTokens: ["QW", "WATER", "WATERRATE", "WATER_RATE", "BWPD", "EAU"],
    substrings: ["water rate", "water_rate", "debit eau", "débit eau", "bwpd"],
  },
  {
    standardMnemonic: "BHP",
    role: "bhp",
    defaultUnit: "psi",
    labelFr: "Pression Fond (BHP)",
    category: "pressure",
    exactTokens: ["BHP", "FBHP", "PWF", "BHFP", "SBHP", "SANDFACE_P", "P_FOND"],
    substrings: [
      "bottomhole",
      "bottom hole",
      "sandface pressure",
      "calculated sandface",
      "pression fond",
      "pression de fond",
      "fbhp",
      "pwf",
    ],
  },
  {
    standardMnemonic: "THP",
    role: "thp",
    defaultUnit: "psi",
    labelFr: "Pression Tête (THP)",
    category: "pressure",
    exactTokens: ["THP", "WHP", "FTP", "FWHP", "PWH", "PT", "TUBING_P"],
    substrings: [
      "tubing head",
      "tubing pressure",
      "wellhead pressure",
      "well head",
      "pression tete",
      "pression tête",
      "whp",
      "thp",
      "ftp",
    ],
  },
  {
    standardMnemonic: "CHP",
    role: "casingPressure",
    defaultUnit: "psi",
    labelFr: "Pression Casing (CHP)",
    category: "pressure",
    exactTokens: ["CHP", "CSGP", "CASING_P", "ANNULUS_P", "PCAS"],
    substrings: ["casing pressure", "casing head", "annulus", "annulaire"],
  },
  {
    standardMnemonic: "GLIR",
    role: "gasLift",
    defaultUnit: "Mcf/d",
    labelFr: "Injection Gas Lift",
    category: "production",
    exactTokens: ["GLIR", "QGL", "GASLIFT", "GAS_LIFT", "INJ_GAS", "GL_INJ"],
    substrings: ["gas lift", "gas_lift", "glir", "lift inj"],
  },
  {
    standardMnemonic: "CHK",
    role: "choke",
    defaultUnit: "1/64 in",
    labelFr: "Duse (Choke)",
    category: "production",
    exactTokens: ["CHK", "CHOKE", "DUSE", "CHOKE_SIZE"],
    substrings: ["choke", "duse"],
  },
  {
    standardMnemonic: "GR",
    role: "gammaRay",
    defaultUnit: "gAPI",
    labelFr: "Gamma Ray (GR)",
    category: "petrophysics",
    exactTokens: [
      "GR", "HEHG", "GRS", "HGR_5A", "HGR_1A", "HGR_STGC", "HGR", "HCGR", "GRQH",
      "GRNP", "GRNC", "GRN", "GRGM", "GRGC", "GRDI", "GRDE", "GRCO", "GRC", "GR_A",
      "GR_ARC_FILT", "GGCE", "EHGR", "ECGR", "CGR", "G", "GAB", "GAM", "GAM1", "GAPI",
      "GR_AR", "GR1", "GR2", "GRA", "GRDA", "GRG", "GRGS", "GRH", "GRHD", "GRI", "GR_I",
      "GRLL", "GRML", "GR_ML", "GRP", "GRPD", "GRR", "GR_R", "GRSD", "GRSL", "GRZ",
      "GRZD", "HHGR", "HSGR", "MGR", "P01LGR", "P02LGR", "P03LGR", "RGR", "SGR", "SGRD",
      "GCPS", "GR_WL", "GR_LWD", "GRM1", "SGRC", "GAMMA",
    ],
    substrings: ["gamma ray", "gamma-ray", "gamma"],
  },
  {
    standardMnemonic: "RT",
    role: "resistivity",
    defaultUnit: "ohm.m",
    labelFr: "Résistivité (RT)",
    category: "petrophysics",
    exactTokens: [
      "RT", "RESD", "RDEP", "RT_H", "RLLD", "HATR", "HAT9", "ASTR", "AST9", "AS90",
      "AIT9", "AHTR", "AHT9", "ID40", "VRSD", "VP65", "RT_HRLT", "RLA3", "M4RX",
      "M1RX", "M0RX", "ILD2", "IDVR", "IDPH", "HRLD", "FE2", "DVR2", "DIPH", "ATRT",
      "AT90", "AST90", "AIT90", "AIT120", "AHTRT", "A22H", "A28H", "A34H", "AF60",
      "AF90", "AFRT", "AHF60", "AHF90", "AHO60", "AHO90", "AHT60", "AHT90", "AILD",
      "AIT", "AIT60", "AO12", "AO60", "AO90", "AORT", "ASF60", "ASF90", "ASO60",
      "ASO90", "AST60", "AT60", "DVR1", "DVR4", "GRD", "HILD", "HLLD", "HRL4", "HRL5",
      "IDER", "IL", "ILD", "ILD4", "LL", "LL3", "LL7", "LLD", "LN", "M0R6", "M0R9",
      "M1R6", "M1R9", "M2R6", "M2R9", "M2RX", "M4R6", "M4R9", "P10H", "P16H", "P22H",
      "P28H", "P34H", "P40H", "RFOC", "RILD", "RIPD", "RLA1", "RLA2", "RLA4", "RLA5",
      "RLL3", "RLL4", "RLL5", "VILD", "AIT6", "DDLL", "EIRD", "ID10", "ID20", "ID25",
      "ILD1", "LLG", "REID", "RLL", "AHF6", "AHF9", "AHO6", "AHO9", "AHOR", "AHT6",
      "AS60", "ASF6", "ASF9", "ASFR", "ASRT", "AST6", "HAT6", "RESM", "RMED", "ILM",
      "LLS", "RESS", "RSHAL", "MSFL", "SFLU", "RXOZ", "RXO", "AT10", "AT20", "AT30",
    ],
    substrings: ["resistivity", "resistivite", "résistivité", "deep res", "induction"],
  },
  {
    standardMnemonic: "RHOB",
    role: "density",
    defaultUnit: "g/cm3",
    labelFr: "Densité (RHOB)",
    category: "petrophysics",
    exactTokens: ["RHOB", "RHO8", "DEN", "DENS", "ZDEN", "ZDNC", "RHOM", "RHOZ", "BDEN", "CDL"],
    substrings: ["bulk density", "density", "densite", "densité"],
  },
  {
    standardMnemonic: "NPHI",
    role: "neutron",
    defaultUnit: "v/v",
    labelFr: "Neutron (NPHI)",
    category: "petrophysics",
    exactTokens: [
      "NPHI", "PHIN", "NEUT", "NPHI_S", "HNPH", "TNPH_SAN1", "TNPH_SAN", "POS",
      "NPSS_C", "NPSS", "NPRS", "NPORSS", "NPOR_SAN", "NPHS", "NPHIS", "NPHI_SAN",
      "HTNP_SAN", "HNPSS", "HNPS", "HNPO_SAN", "HASC", "CNSS", "CNCSSQH", "CNCSS",
      "CNCSGS", "CNCS", "CN", "CNC", "FNPS", "FPSC", "HHNPO", "HNPHI", "HNPO", "HTNP",
      "NCN", "NCNL", "NPOR", "NPOR_1", "PRON", "QNP_1A", "QNP_5A", "RPOR", "SNP",
      "TNPH", "ENPH", "SPLE", "CNL",
    ],
    substrings: ["neutron porosity", "neutron", "porosity neutron"],
  },
  {
    standardMnemonic: "DT",
    role: "sonic",
    defaultUnit: "us/ft",
    labelFr: "Sonic (DT)",
    category: "petrophysics",
    exactTokens: [
      "DT", "AC1", "TTC", "DTP", "DTMX", "DTMN", "DTLF", "DTL", "DTCO", "DTCM",
      "DTC2", "DTC", "DT4P_C", "DT4P", "DT41", "AC", "ACCO", "ACL", "ACN", "DT24",
      "DT24_A", "DT24AQI", "DT24QI", "DT24SQA", "DT34", "DT35", "DT5", "DTC1",
      "DTCA", "DTCR", "DTCX", "DTSC", "MSTT", "DTS", "DT4S", "DTSS", "TTS", "SHSL",
    ],
    substrings: ["sonic", "slowness", "compressional", "acoustic"],
  },
  {
    standardMnemonic: "CALI",
    role: "caliper",
    defaultUnit: "in",
    labelFr: "Diamètre Puits (CALI)",
    category: "petrophysics",
    exactTokens: [
      "CALI", "CAL", "HHCA", "SA", "HCALX", "DCAL", "CLXC", "CAX", "CAPD", "CANC",
      "CALZ", "CALX", "CAL1", "CADF", "CADE", "CA2", "CA1", "C13Z", "C13P", "C13M",
      "C13L", "C13I", "C13H", "C13_A", "C13A", "C13", "ACAL", "C1", "C2", "C24",
      "C24A", "C24H", "C24I", "C24L", "C24M", "C24P", "C24Z", "CA", "CAL2", "CAL3",
      "CALA", "CAL_A", "CALD", "CALE", "CALH", "CALI_SPCS", "CALL", "CALM", "CALN",
      "CALP", "CALS", "CALT", "CALXH", "CALXM", "CALY", "CALYH", "CALYM", "CAY",
      "CLCM", "CLDC", "CLDM", "CLLO", "CLTC", "CLYC", "CQLI", "HCAL", "HCAL2",
      "HCALI", "HCALY", "HD", "HD_1", "HD1", "HD2", "HD3", "HDAR", "HDIA", "HDMI",
      "HDMN", "HDMX", "HLCA", "LCAL", "MCAL", "MLTC", "TAC2", "C3", "CLS2", "MBTC",
      "TACC", "DCAV", "CALCFM", "CALI_WL", "CALI_LWD", "APPC",
    ],
    substrings: ["caliper", "diametre", "hole size"],
  },
  {
    standardMnemonic: "SP",
    role: "sp",
    defaultUnit: "mV",
    labelFr: "Polarisation Spontanée (SP)",
    category: "petrophysics",
    exactTokens: [
      "SP", "SP_S", "AHSF", "SPSB", "SPH", "SPDH", "HSP", "PCH1", "SPBR",
      "SPC", "SPCG", "SPD", "SPDF", "SPP", "SSPK", "SPS", "AHSC", "SPA",
    ],
    substrings: ["spontaneous potential", "polarisation"],
  },
  {
    standardMnemonic: "PE",
    role: "photoelectric",
    defaultUnit: "b/e",
    labelFr: "Facteur Photoélectrique (PE)",
    category: "petrophysics",
    exactTokens: [
      "PE", "LPE", "PEFL", "PEFI", "HPEF", "SPEF", "PEQH", "PEFZ", "PEFSA",
      "PEFA", "PEF8", "PEF_SLDT_HR", "PEF_SLDT", "PEF", "PEDN", "PEDF",
      "PE2QH", "PE2", "PDPE", "HPEF8", "HPEDN", "2PEF", "PEFS", "DPEFM", "SNPE",
    ],
    substrings: ["photoelectric", "photo-electric", "pef"],
  },
  {
    standardMnemonic: "PHID",
    role: "porosity",
    defaultUnit: "v/v",
    labelFr: "Porosité Densité / Sonique",
    category: "petrophysics",
    exactTokens: [
      "PHID", "PHIS", "2DPS", "APSC", "APSU", "DDPP", "DEPO", "DNPH", "DPH8",
      "DPHI", "DPHI_SAN", "DPHI_SLDT", "DPHI_SLDT_HR", "DPHIS", "DPHS", "DPHZ",
      "DPO", "DPOR", "DPRS", "DPS8", "DPSS", "DPSZ", "HDPH", "HDPHI", "HDPO",
      "HDPSS", "HFSC", "NDPH", "PDS", "POD", "POR", "PORS", "PORZ", "SSD",
      "DPH", "DPS1", "ACPD", "ACPL", "ACPS", "PORA", "RPHI", "SPHI", "SPSS", "TPHI",
    ],
    substrings: ["density porosity", "sonic porosity", "effective porosity", "porosity"],
  },
];

export interface PhysicalBounds {
  min: number;
  max: number;
  unitHint: string;
}

export function getPhysicalBoundsForCurve(
  role: CurveRole,
  unit = "",
  medianSample: number | null = null
): PhysicalBounds | null {
  const u = unit.toLowerCase();
  switch (role) {
    case "gammaRay":
      return { min: 0, max: 350, unitHint: "gAPI" };
    case "density":
      // Metric kg/m3 vs g/cm3
      if (u.includes("kg") || (medianSample !== null && medianSample > 500)) {
        return { min: 1000, max: 3300, unitHint: "kg/m3" };
      }
      return { min: 1.0, max: 3.3, unitHint: "g/cm3" };
    case "neutron":
    case "porosity":
      if (u.includes("%") || u.includes("pu") || (medianSample !== null && medianSample > 1.5)) {
        return { min: -5, max: 75, unitHint: "%" };
      }
      return { min: -0.05, max: 0.75, unitHint: "v/v" };
    case "sonic":
      if (u.includes("/m") || u.includes("us/m") || (medianSample !== null && medianSample > 260)) {
        return { min: 115, max: 780, unitHint: "us/m" };
      }
      return { min: 35, max: 240, unitHint: "us/ft" };
    case "resistivity":
      return { min: 0.01, max: 20000, unitHint: "ohm.m" };
    case "caliper":
      if (u.includes("mm") || (medianSample !== null && medianSample > 50)) {
        return { min: 50, max: 900, unitHint: "mm" };
      }
      return { min: 2, max: 36, unitHint: "in" };
    case "photoelectric":
      return { min: 0.5, max: 15, unitHint: "b/e" };
    case "bhp":
      return { min: 0, max: 20000, unitHint: "psi" };
    case "thp":
    case "casingPressure":
      return { min: 0, max: 15000, unitHint: "psi" };
    case "oilRate":
    case "waterRate":
      return { min: 0, max: 100000, unitHint: "STB/d" };
    case "gasRate":
    case "gasLift":
      return { min: 0, max: 500000, unitHint: "Mcf/d" };
    case "choke":
      return { min: 0, max: 256, unitHint: "1/64 in" };
    default:
      return null;
  }
}

export interface ResolvedMnemonic {
  standardMnemonic: string;
  role: CurveRole;
  unit: string;
  label: string;
  matchedAlias: boolean;
}

function normalizeToken(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function resolveMnemonicAlias(
  headerName: string,
  unitHint = "",
  descriptionHint = ""
): ResolvedMnemonic {
  const clean = headerName.trim();
  const unitMatch = clean.match(/\(([^)]+)\)/);
  const extractedUnit = unitHint.trim() || (unitMatch ? unitMatch[1].trim() : "");

  const normHeader = normalizeToken(clean);
  const splitParts = normHeader.split("_").filter(Boolean);
  const lowerCombined = `${clean} ${descriptionHint}`.toLowerCase();

  // Pass 1: exact mnemonic token match (full header or leading token e.g. GR_CORR)
  for (const def of ALIAS_DEFINITIONS) {
    if (
      def.exactTokens.includes(normHeader) ||
      (splitParts.length > 0 && def.exactTokens.includes(splitParts[0]))
    ) {
      return {
        standardMnemonic: def.standardMnemonic,
        role: def.role,
        unit: extractedUnit || def.defaultUnit,
        label: def.labelFr,
        matchedAlias: true,
      };
    }
  }

  // Pass 2: descriptive substring match (handles SPE headers like "Calculated Sandface Pressure")
  for (const def of ALIAS_DEFINITIONS) {
    // Prevent gas lift headers from matching gasRate first
    if (def.standardMnemonic === "QG" && lowerCombined.includes("lift")) continue;

    if (def.substrings.some((sub) => lowerCombined.includes(sub))) {
      return {
        standardMnemonic: def.standardMnemonic,
        role: def.role,
        unit: extractedUnit || def.defaultUnit,
        label: def.labelFr,
        matchedAlias: true,
      };
    }
  }

  return {
    standardMnemonic: normHeader.slice(0, 14) || clean.slice(0, 14),
    role: "other",
    unit: extractedUnit,
    label: clean,
    matchedAlias: false,
  };
}

export function getAliasDictionaryGroups() {
  return ALIAS_DEFINITIONS.filter((d) => d.category !== "system").map((d) => ({
    standardMnemonic: d.standardMnemonic,
    labelFr: d.labelFr,
    category: d.category,
    defaultUnit: d.defaultUnit,
    aliases: d.exactTokens.slice(0, 10),
    totalAliases: d.exactTokens.length,
  }));
}
