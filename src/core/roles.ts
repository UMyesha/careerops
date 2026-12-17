/** Title-based role relevance and seniority. Deterministic and conservative: unknown is not a rejection. */

const CORE = [
  /\bsoftware (development )?engineer/, /\bsoftware developer\b/, /\bsoftware engineering\b/, /\bsde\b/, /\bswe\b/,
  /\b(back[- ]?end|front[- ]?end|full[- ]?stack)\b.*\b(engineer|developer)\b/, /\b(engineer|developer)\b.*\b(back[- ]?end|front[- ]?end|full[- ]?stack)\b/,
  /\bapplication(s)? (developer|engineer)\b/, /\bweb (developer|engineer)\b/, /\bmobile (developer|engineer)\b/, /\b(ios|android) (developer|engineer)\b/,
  /\bprogrammer\b/, /\bgraduate software (engineer|developer)\b/, /\bnew grad\b.*\bengineer\b/, /\bengineer\b.*\bnew grad\b/, /\bdeveloper\b/,
  /\bmember of technical staff\b/, /\bproduct engineer\b/,
];
const SPECIALIZED = [
  /\b(ai|ml|machine learning|llm|genai|applied ai|deep learning|nlp|computer vision) (engineer|developer)\b/, /\bmachine learning\b.*\bengineer\b/,
  /\bdata engineer/, /\bplatform engineer/, /\bcloud engineer/, /\binfrastructure engineer/, /\bdistributed systems\b/,
  /\bquant(itative)? (developer|engineer|software)/, /\bresearch (software )?engineer\b/, /\bdeveloper (tools|productivity|experience)\b/,
  /\bsystems engineer\b/, /\bsystems software\b/, /\bsite reliability\b/, /\bsre\b/, /\bsecurity engineer\b/, /\bembedded software\b/,
  /\bfirmware engineer\b/, /\bdatabase engineer\b/, /\bsoftware engineer in (ai|ml)\b/, /\banalytics engineer\b/, /\bai engineer\b/, /\bforward deployed (software )?engineer\b/,
];
const ALTERNATIVE = [
  /\bsoftware development engineer in test\b/, /\bsdet\b/, /\b(qa|quality assurance|test) automation\b/, /\bautomation engineer\b/, /\bqa engineer\b/, /\btest engineer\b/,
  /\bintegration(s)? engineer\b/, /\btechnical solutions engineer\b/, /\bsolutions engineer\b/, /\bdevops\b/, /\bclinical (software|informatics)\b/,
  /\bhealthcare integration\b/, /\b(technical )?implementation engineer\b/, /\binterface (analyst|engineer)\b/, /\bsupport engineer\b/, /\bcustomer engineer\b/,
  /\btechnology analyst\b/, /\btechnology development program\b/, /\bengineering resident\b/, /\bresidency\b/,
  // research assistants and fellows count only in a computing context (a bare "Research Assistant" may be lab/clinical work)
  /\b(ai|ml|machine learning|computer science|computing|computational|software|data|tech|technology|engineering|nlp|robotics)\b.*\b(research assistant|fellow(ship)?)\b/,
  /\b(research assistant|fellow(ship)?)\b.*\b(ai|ml|machine learning|computer science|computing|computational|software|data|engineering|nlp|robotics)\b/,
  /\b(software|developer|engineering|technology|it|data|cyber|cloud)\b.*\bapprentice|\bapprentice.*\b(software|developer|engineer|technology|it|data|cyber|cloud)\b/,
];
// Clearly non-engineering titles that may contain "developer"/"engineer"-ish words.
const NON_ENGINEERING = [
  /\bbusiness development\b/, /\bsales\b/, /\baccount (executive|manager)\b/, /\brecruit/, /\bmarketing\b/, /\bhr\b/, /\bpeople partner\b/,
  /\breal estate developer\b/, /\bproperty\b/, /\bcustomer (service|support) (rep|representative|specialist|agent)\b/, /\badministrative\b/,
  /\bmechanical engineer\b/, /\bcivil engineer\b/, /\bchemical engineer\b/, /\bmanufacturing engineer\b/, /\bprocess engineer\b/,
  /\belectrical engineer\b/, /\bhardware engineer\b/, /\bfield engineer\b/, /\bstructural engineer\b/, /\bsales engineer\b/, /\bdesigner\b/,
  /\bcontent developer\b/, /\bcurriculum developer\b/, /\borganizational development\b/, /\bfund(raising)? development\b/,
  // trades, clinical and physical-engineering titles (false positives seen in live data, 2026-12-09)
  /\bplumb/, /\bhvac\b/, /\bchillers?\b/, /\bmaintenance\b/, /\belectrician\b/, /\bwelder\b/, /\bmachinist\b/, /\bcnc\b/, /\binstaller\b/,
  /\btechnician\b/, /\bnurse\b/, /\bchemotherapy\b/, /\bpharmac/, /\bmechanical\b/, /\bthermal\b/, /\bsignal integrity\b/, /\bpower (validation|electronics)\b/,
  /\behs\b/, /\bhardware systems engineer\b/, /\bdepartment administrator\b/, /\bproduct developer\b/, /\bfacilities engineer\b/,
  // semiconductor / hardware / energy titles seen in production alerts (2026-12-17 review). A title that also says
  // "software" is still kept by roleTier (e.g. "Software Engineer, ASIC Tools").
  /\basic\b/, /\bpcb\b/, /\bfpga\b/, /\bdesign verification\b/, /\bphysical design\b/, /\bheterogeneous integration\b/, /\banalog\b/,
  /\bmixed[- ]signal\b/, /\brf engineer\b/, /\bantenna\b/, /\bphotonics?\b/, /\boptical engineer(ing)?\b/, /\byield\b/, /\bpackaging engineer\b/,
  /\bprocess integration\b/, /\bproduct applications engineer\b/, /\bfluid\b/, /\bnuclear\b/, /\bpropulsion\b/, /\bproject developer\b/,
];

/** Hardware test titles; software/QA/automation test roles are kept (they match QA experience). */
const HARDWARE_TEST = /\btest engineer\b/;
const SOFTWARE_TEST_CONTEXT = /\b(software|qa|quality assurance|sdet|automation|automated|web|mobile|api|game)\b/;

// Non-engineering even when the title mentions software (e.g. "Department Administrator, Software Engineering").
const HARD_NON_ENGINEERING = /\b(department administrator|administrative assistant|executive assistant|office manager|plumb\w*|nurse|chemotherapy|hvac|welder|electrician|recruit\w*|talent acquisition)\b/;

const SENIOR =/\b(engineer|developer|sde|swe)\s+(3|4|5)\b|\b(senio|sme|subject matter expert)\b|\b(senior|sr|staff|principal|lead|manager|director|head of|vp|vice president|chief|distinguished|architect|supervisor)\b|\b(iii|iv|v)\b|\b(level|l)\s?[5-9]\b|\be[5-9]\b/;
const ENTRY = /\b(new grad|new graduate|graduate|entry[- ]level|early career|early[- ]career|junior|jr|associate|apprentice|resident|residency|university grad|college grad|campus|i|1|level 1|l1|l3|e3|20(26|27))\b/;
const MID = /\b(ii|2|level 2|l4|e4|mid[- ]level)\b/;
const INTERN = /\b(intern|internship|co-?op)\b/;

export type RoleTier = "core" | "specialized" | "alternative" | "irrelevant";

export function roleTier(title: string): RoleTier {
  const t = title.toLowerCase();
  if (HARD_NON_ENGINEERING.test(t)) return "irrelevant";
  if (NON_ENGINEERING.some((r) => r.test(t)) && !/\bsoftware\b/.test(t)) return "irrelevant";
  if (HARDWARE_TEST.test(t) && !SOFTWARE_TEST_CONTEXT.test(t)) return "irrelevant";
  if (SPECIALIZED.some((r) => r.test(t))) return "specialized";
  if (ALTERNATIVE.some((r) => r.test(t))) return "alternative";
  if (CORE.some((r) => r.test(t))) return "core";
  if (/\bengineer\b/.test(t) && /\b(software|data|cloud|platform|backend|ml|ai)\b/.test(t)) return "specialized";
  return "irrelevant";
}

export function seniority(title: string): "entry" | "junior_mid" | "senior" | "unknown" {
  const t = title.toLowerCase().replace(/[()\-–,/]/g, " ");
  if (SENIOR.test(t)) {
    // "Senior Associate" at banks is often early-career-ish but still not entry; keep as senior unless explicitly entry/new grad
    if (/\b(new grad|entry[- ]level|early career)\b/.test(t)) return "entry";
    return "senior";
  }
  if (ENTRY.test(t)) return "entry";
  if (MID.test(t)) return "junior_mid";
  return "unknown";
}

export function isInternship(title: string): boolean {
  return INTERN.test(title.toLowerCase());
}
