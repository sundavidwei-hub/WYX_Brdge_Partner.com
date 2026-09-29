export type ExtractedValue = { label: string; value: string; matchedTerm: string };

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let pdfjsPromise: Promise<PdfjsModule> | null = null;

const loadPdfjs = (): Promise<PdfjsModule> => {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then(async pdfjs => {
      if (typeof document !== "undefined") {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;
      } else {
        // Node (scripts / tests): pdf.js runs on a fake worker resolved from the real package path.
        const nodeModuleSpecifier = "node:module";
        const nodeModule: { createRequire?: (url: string) => { resolve: (id: string) => string } } | null =
          await import(/* @vite-ignore */ nodeModuleSpecifier).catch(() => null);
        try {
          pdfjs.GlobalWorkerOptions.workerSrc = nodeModule?.createRequire?.(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs") || "";
        } catch {
          pdfjs.GlobalWorkerOptions.workerSrc = "";
        }
      }
      return pdfjs;
    });
  }
  return pdfjsPromise;
};

export const extractPdfText = async (file: Blob): Promise<string> => {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const document = await loadingTask.promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map(item => ("str" in item ? item.str : "")).join(" "));
    page.cleanup();
  }
  await loadingTask.destroy();
  return pages.join("\n");
};

const labelAliases: Record<string, string[]> = {
  Height: ["Height"],
  Weight: ["Weight", "Body Weight"],
  "Systolic BP": ["Systolic BP", "Systolic Pressure", "Systolic"],
  "Diastolic BP": ["Diastolic BP", "Diastolic Pressure", "Diastolic"],
  Pulse: ["Pulse", "Pulse Rate", "Heart Rate"],
  Temperature: ["Temperature", "Temp"],
  "Respiratory Rate": ["Respiratory Rate", "Respiration Rate", "Resp Rate"],
  HGB: ["HGB", "Hemoglobin", "Haemoglobin"],
  RBC: ["RBC", "Red Blood Cell", "Red Cell Count"],
  HCT: ["HCT", "Hematocrit", "Haematocrit"],
  WBC: ["WBC", "White Blood Cell", "White Cell Count", "Leukocyte"],
  ANC: ["ANC", "Absolute Neutrophil"],
  Lymphocytes: ["Lymphocytes", "Lymphocyte"],
  Platelets: ["Platelets", "Platelet", "PLT", "Thrombocyte"],
  Monocytes: ["Monocytes", "Monocyte"],
  Eosinophils: ["Eosinophils", "Eosinophil"],
  Basophils: ["Basophils", "Basophil"],
  Creatinine: ["Creatinine"],
  BUN: ["BUN", "Urea Nitrogen"],
  Bicarbonate: ["Bicarbonate", "HCO3"],
  "Total CO2": ["Total CO2", "TCO2"],
  Urea: ["Urea"],
  "Total Protein": ["Total Protein"],
  Albumin: ["Albumin", "Alb"],
  "Direct Bilirubin": ["Direct Bilirubin", "Conjugated Bilirubin"],
  "Total Bilirubin": ["Total Bilirubin", "Bilirubin Total"],
  ALP: ["ALP", "Alkaline Phosphatase"],
  LDH: ["LDH", "Lactate Dehydrogenase"],
  AST: ["AST", "Aspartate Aminotransferase", "SGOT"],
  ALT: ["ALT", "Alanine Aminotransferase", "SGPT"],
  "Total Cholesterol": ["Total Cholesterol", "Cholesterol"],
  Glucose: ["Glucose"],
  Sodium: ["Sodium", "Na"],
  Potassium: ["Potassium", "K"],
  Chloride: ["Chloride", "Cl"],
  Calcium: ["Calcium", "Ca"],
  Phosphorus: ["Phosphorus", "Phosphate"],
  Magnesium: ["Magnesium", "Mg"],
  INR: ["INR"],
  PT: ["PT", "Prothrombin Time"],
  APTT: ["APTT", "aPTT", "Activated Partial Thromboplastin"],
  TT: ["TT", "Thrombin Time"],
  Fibrinogen: ["Fibrinogen"],
  "Urine RBC": ["Urine RBC", "Urine Red Blood Cell"],
  "Urine WBC": ["Urine WBC", "Urine White Blood Cell"],
  "Specific Gravity": ["Specific Gravity"],
  pH: ["pH"],
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const cleanNumber = (raw: string) => {
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) return raw.replace(/,/g, "");
  if (/^\d+,\d+$/.test(raw)) return raw.replace(",", ".");
  return raw;
};

const findValueAfterLabel = (text: string, aliases: string[]): ExtractedValue | null => {
  for (const alias of aliases) {
    const labelPattern = new RegExp(`(?:^|[^A-Za-z])${escapeRegExp(alias)}(?![A-Za-z])`, "gi");
    let labelMatch: RegExpExecArray | null;
    while ((labelMatch = labelPattern.exec(text))) {
      const afterLabel = labelMatch.index + labelMatch[0].length;
      const window = text.slice(afterLabel, afterLabel + 70);
      const numbers: { value: string; start: number }[] = [];
      const numberRegex = /\d+(?:[.,]\d+)?/g;
      let numberMatch: RegExpExecArray | null;
      while ((numberMatch = numberRegex.exec(window))) {
        const before = window[numberMatch.index - 1];
        if (before === "x" || before === "×") continue; // unit multiplier such as x10³
        numbers.push({ value: numberMatch[0], start: numberMatch.index });
      }
      const separator = /^[\s]*[-–—~][\s]*$/;
      const candidates = numbers.filter((number, index) => {
        const next = numbers[index + 1];
        const previous = numbers[index - 1];
        const gapToNext = next ? window.slice(number.start + number.value.length, next.start) : "";
        const gapFromPrev = previous ? window.slice(previous.start + previous.value.length, number.start) : "";
        if (next && separator.test(gapToNext)) return false; // low bound of a reference range
        if (previous && separator.test(gapFromPrev)) return false; // high bound of a reference range
        return number.start <= 35; // value must sit close to its own label
      });
      const chosen = candidates[0];
      if (chosen) {
        return { label: "", value: cleanNumber(chosen.value), matchedTerm: `${alias} … ${chosen.value}` };
      }
    }
  }
  return null;
};

export const extractLabValues = (text: string, labels: string[]): ExtractedValue[] => {
  const normalized = text.replace(/\s+/g, " ");
  const results: ExtractedValue[] = [];
  for (const label of labels) {
    if (label === "BMI") continue; // auto-calculated
    // Blood pressure is usually reported as a pair, e.g. "Blood Pressure 120/80 mmHg".
    if (label === "Systolic BP" || label === "Diastolic BP") {
      const bpMatch = /(?:blood\s*pressure|BP|systolic[^\d]{0,15})\s*(\d{2,3})\s*\/\s*(\d{2,3})/i.exec(normalized);
      if (bpMatch) {
        results.push({ label, value: label === "Systolic BP" ? bpMatch[1] : bpMatch[2], matchedTerm: `blood pressure ${bpMatch[1]}/${bpMatch[2]}` });
        continue;
      }
    }
    const aliases = [label, ...(labelAliases[label] || [])];
    const found = findValueAfterLabel(normalized, aliases);
    if (found) results.push({ ...found, label });
  }
  return results;
};

export type ExamSystemFinding = { result: string; comment: string };

export type ExamFindings = {
  performed?: string;
  examDate?: string;
  ecog?: string;
  systems: Record<string, ExamSystemFinding>;
};

const examSystemAliases: Record<string, string[]> = {
  Appearance: ["General Appearance", "Appearance", "General"],
  Skin: ["Skin"],
  Eye: ["Eyes", "Eye"],
  "Ear / Nose / Throat": ["Ear / Nose / Throat", "Ears / Nose / Throat", "Ear/Nose/Throat", "Ears, Nose, Throat", "HEENT", "ENT"],
  "Head / Neck": ["Head and Neck", "Head / Neck", "Head/Neck", "Neck", "Head"],
  Heart: ["Cardiovascular", "Heart", "Cardiac"],
  "Chest / Lung": ["Chest / Lung", "Chest/Lung", "Respiratory", "Pulmonary", "Lungs", "Chest", "Lung"],
  Abdomen: ["Abdomen"],
  Extremities: ["Extremities", "Limbs"],
  "Lymph Nodes": ["Lymph Nodes", "Lymphadenopathy", "Lymphatic"],
  Musculoskeletal: ["Musculoskeletal", "Musculo-skeletal", "MSK"],
  Neurological: ["Neurological", "Neurologic", "Neuro"],
  Other: ["Other"],
};

const examAliasesForDetection = Object.values(examSystemAliases)
  .flat()
  .map(alias => ({ alias, pattern: new RegExp(`(?<![A-Za-z])${escapeRegExp(alias)}(?![A-Za-z])`, "i") }));

const truncateAtNextLabel = (value: string) => {
  let cut = value.length;
  for (const { alias } of examAliasesForDetection) {
    // A real next label is a system name followed by a separator, e.g. "Lungs:" —
    // not a body location mentioned inside a comment such as "upper extremities".
    const index = value.search(new RegExp(`(?<![A-Za-z])${escapeRegExp(alias)}(?![A-Za-z])\\s*[:\\u2014-]`, "i"));
    if (index > 0 && index < cut) cut = index;
  }
  return value.slice(0, cut).replace(/[\s,;:.\-]+$/, "").trim();
};

const detectExamResult = (window: string): ExamSystemFinding | null => {
  const lower = window.toLowerCase();
  if (/abnormal[^.\n]{0,50}?(?:\bcs\b|clinically\s*significant)/.test(lower) || /clinically\s*significant\s*(?:abnormal|finding)/.test(lower)) {
    const keywordMatch = /(?:clinically\s*significant|\bcs\b)[^.\n]{0,100}/i.exec(window);
    const comment = keywordMatch ? truncateAtNextLabel(keywordMatch[0].replace(/^clinically\s*significant\s*:?\s*/i, "").replace(/^\bcs\b[:\s-]*/i, "").trim()) : "";
    return { result: "Abnormal - CS", comment };
  }
  if (/abnormal/.test(lower)) return { result: "Abnormal - NCS", comment: "" };
  if (/(?<!no )(?<!not )(?<!without )(edema|rash|murmur|lymphadenopathy|jaundice|cyanosis|clubbing|crackles|wheez\w+|tenderness|\bbruit)/.test(lower)) return { result: "Abnormal - NCS", comment: "" };
  if (/not done|not examined|not assessed|deferred/.test(lower)) return { result: "Not Done", comment: "" };
  if (/normal|wnl|within normal limits|unremarkable|no abnormality|clear to auscultation|\bclear\b|negative|supple|non-?tender|no edema|no lymphadenopathy|no murmur|no rash|regular rate|soft,/.test(lower)) return { result: "Normal", comment: "" };
  return null;
};

const toIsoDate = (year: string, month: string, day: string) =>
  `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;

export const extractExamFindings = (text: string): ExamFindings => {
  const normalized = text.replace(/\s+/g, " ");
  const findings: ExamFindings = { systems: {} };
  const performedMatch = /physical exam(?:ination)?[^\n.]{0,40}?(not\s+performed|not\s+done)/i.exec(normalized);
  if (performedMatch) {
    findings.performed = "No";
  } else if (/physical exam(?:ination)?[^\n.]{0,40}?(performed|completed|\byes\b)/i.test(normalized)) {
    findings.performed = "Yes";
  }
  const isoDateMatch = /(?:exam(?:ination)?\s*date|date\s*of\s*(?:physical\s*)?exam(?:ination)?)[^0-9]{0,8}(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/i.exec(normalized);
  if (isoDateMatch) {
    findings.examDate = toIsoDate(isoDateMatch[1], isoDateMatch[2], isoDateMatch[3]);
  } else {
    const localDateMatch = /(?:exam(?:ination)?\s*date|date\s*of\s*(?:physical\s*)?exam(?:ination)?)[^0-9]{0,8}(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/i.exec(normalized);
    if (localDateMatch) findings.examDate = toIsoDate(localDateMatch[4], localDateMatch[2], localDateMatch[1]);
  }
  const ecogMatch = /ecog(?:\s*performance\s*status)?[^0-5]{0,25}([0-5])\b/i.exec(normalized);
  if (ecogMatch) findings.ecog = ecogMatch[1];
  for (const [system, aliases] of Object.entries(examSystemAliases)) {
    let fallback: ExamSystemFinding | null = null;
    let resolved = false;
    for (const alias of aliases) {
      if (resolved) break;
      const aliasPattern = new RegExp(`(?<![A-Za-z])${escapeRegExp(alias)}(?![A-Za-z])(.{0,90})`, "gi");
      let aliasMatch: RegExpExecArray | null;
      while ((aliasMatch = aliasPattern.exec(normalized))) {
        const detected = detectExamResult(truncateAtNextLabel(aliasMatch[1]));
        if (!detected) continue;
        if (detected.result !== "Normal") {
          findings.systems[system] = detected;
          resolved = true;
          break;
        }
        if (!fallback) fallback = detected;
      }
    }
    if (!resolved && fallback) findings.systems[system] = fallback;
  }
  return findings;
};
