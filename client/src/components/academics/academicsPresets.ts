import type { BulkCreateResult, SubjectCurriculumScope } from '@shared/types.ts';

export interface GradePresetPack {
  id: string;
  label: string;
  curriculumCode: SubjectCurriculumScope;
  items: Array<{ name: string; code: string; curriculumCode: SubjectCurriculumScope }>;
}

export const GRADE_PRESET_PACKS: GradePresetPack[] = [
  {
    id: 'cbe-pre-primary',
    label: 'CBE Pre-Primary (PP1–PP2)',
    curriculumCode: 'CBE',
    items: [
      { name: 'PP1', code: 'PP1', curriculumCode: 'CBE' },
      { name: 'PP2', code: 'PP2', curriculumCode: 'CBE' },
    ],
  },
  {
    id: 'cbe-lower-primary',
    label: 'CBE Lower Primary (1–3)',
    curriculumCode: 'CBE',
    items: [
      { name: 'Grade 1', code: 'GR1', curriculumCode: 'CBE' },
      { name: 'Grade 2', code: 'GR2', curriculumCode: 'CBE' },
      { name: 'Grade 3', code: 'GR3', curriculumCode: 'CBE' },
    ],
  },
  {
    id: 'cbe-upper-primary',
    label: 'CBE Upper Primary (4–6)',
    curriculumCode: 'CBE',
    items: [
      { name: 'Grade 4', code: 'GR4', curriculumCode: 'CBE' },
      { name: 'Grade 5', code: 'GR5', curriculumCode: 'CBE' },
      { name: 'Grade 6', code: 'GR6', curriculumCode: 'CBE' },
    ],
  },
  {
    id: 'cbe-junior',
    label: 'CBE Junior School (7–9)',
    curriculumCode: 'CBE',
    items: [
      { name: 'Grade 7', code: 'GR7', curriculumCode: 'CBE' },
      { name: 'Grade 8', code: 'GR8', curriculumCode: 'CBE' },
      { name: 'Grade 9', code: 'GR9', curriculumCode: 'CBE' },
    ],
  },
  {
    id: 'cbe-senior',
    label: 'CBE Senior School (10–12)',
    curriculumCode: 'CBE',
    items: [
      { name: 'Grade 10', code: 'GR10', curriculumCode: 'CBE' },
      { name: 'Grade 11', code: 'GR11', curriculumCode: 'CBE' },
      { name: 'Grade 12', code: 'GR12', curriculumCode: 'CBE' },
    ],
  },
  {
    id: 'igcse-lower',
    label: 'IGCSE Lower (Years 7–9)',
    curriculumCode: 'IGCSE',
    items: [
      { name: 'Year 7', code: 'YR7', curriculumCode: 'IGCSE' },
      { name: 'Year 8', code: 'YR8', curriculumCode: 'IGCSE' },
      { name: 'Year 9', code: 'YR9', curriculumCode: 'IGCSE' },
    ],
  },
  {
    id: 'igcse-core',
    label: 'IGCSE Core (Years 10–11)',
    curriculumCode: 'IGCSE',
    items: [
      { name: 'Year 10', code: 'YR10', curriculumCode: 'IGCSE' },
      { name: 'Year 11', code: 'YR11', curriculumCode: 'IGCSE' },
    ],
  },
  {
    id: 'igcse-a-level',
    label: 'A-Level (Years 12–13)',
    curriculumCode: 'IGCSE',
    items: [
      { name: 'Year 12', code: 'YR12', curriculumCode: 'IGCSE' },
      { name: 'Year 13', code: 'YR13', curriculumCode: 'IGCSE' },
    ],
  },
];

export interface SubjectPresetItem {
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  syllabusRef: string;
  isElective: boolean;
}

export interface SubjectPresetPack {
  id: string;
  label: string;
  curriculumCode: SubjectCurriculumScope;
  items: SubjectPresetItem[];
}

export const SUBJECT_PRESET_PACKS: SubjectPresetPack[] = [
  {
    id: 'cbe-core',
    label: 'CBE Core Learning Areas',
    curriculumCode: 'CBE',
    items: [
      { name: 'Mathematics', code: 'CBE-MATH', curriculumCode: 'CBE', syllabusRef: 'KICD Core', isElective: false },
      { name: 'English', code: 'CBE-ENG', curriculumCode: 'CBE', syllabusRef: 'KICD Core', isElective: false },
      { name: 'Kiswahili', code: 'CBE-KIS', curriculumCode: 'CBE', syllabusRef: 'KICD Core', isElective: false },
      { name: 'Integrated Science', code: 'CBE-SCI', curriculumCode: 'CBE', syllabusRef: 'KICD JSS', isElective: false },
      { name: 'Social Studies', code: 'CBE-SST', curriculumCode: 'CBE', syllabusRef: 'KICD Core', isElective: false },
      { name: 'Religious Education', code: 'CBE-RE', curriculumCode: 'CBE', syllabusRef: 'KICD Core', isElective: false },
      { name: 'Agriculture & Nutrition', code: 'CBE-AGR', curriculumCode: 'CBE', syllabusRef: 'KICD JSS', isElective: false },
      { name: 'Creative Arts & Sports', code: 'CBE-CAS', curriculumCode: 'CBE', syllabusRef: 'KICD Core', isElective: false },
      { name: 'Pre-Technical Studies', code: 'CBE-PTS', curriculumCode: 'CBE', syllabusRef: 'KICD JSS', isElective: false },
    ],
  },
  {
    id: 'cbe-electives',
    label: 'CBE Electives',
    curriculumCode: 'CBE',
    items: [
      { name: 'Computer Science', code: 'CBE-CS', curriculumCode: 'CBE', syllabusRef: 'KICD Optional', isElective: true },
      { name: 'Business Studies', code: 'CBE-BST', curriculumCode: 'CBE', syllabusRef: 'KICD Optional', isElective: true },
      { name: 'French', code: 'CBE-FRE', curriculumCode: 'CBE', syllabusRef: 'KICD Language', isElective: true },
      { name: 'German', code: 'CBE-GER', curriculumCode: 'CBE', syllabusRef: 'KICD Language', isElective: true },
      { name: 'Music & Dance', code: 'CBE-MUS', curriculumCode: 'CBE', syllabusRef: 'KICD Arts', isElective: true },
      { name: 'Home Science', code: 'CBE-HSC', curriculumCode: 'CBE', syllabusRef: 'KICD Optional', isElective: true },
    ],
  },
  {
    id: 'igcse-core',
    label: 'IGCSE Core Syllabi',
    curriculumCode: 'IGCSE',
    items: [
      { name: 'Cambridge Mathematics', code: 'IG-0580', curriculumCode: 'IGCSE', syllabusRef: '0580 Extended', isElective: false },
      { name: 'First Language English', code: 'IG-0500', curriculumCode: 'IGCSE', syllabusRef: '0500', isElective: false },
      { name: 'IGCSE Physics', code: 'IG-0625', curriculumCode: 'IGCSE', syllabusRef: '0625 Core/Ext', isElective: false },
      { name: 'IGCSE Chemistry', code: 'IG-0620', curriculumCode: 'IGCSE', syllabusRef: '0620 Core/Ext', isElective: false },
      { name: 'IGCSE Biology', code: 'IG-0610', curriculumCode: 'IGCSE', syllabusRef: '0610 Core/Ext', isElective: false },
      { name: 'IGCSE Kiswahili', code: 'IG-0262', curriculumCode: 'IGCSE', syllabusRef: '0262', isElective: false },
    ],
  },
  {
    id: 'igcse-electives',
    label: 'IGCSE Electives',
    curriculumCode: 'IGCSE',
    items: [
      { name: 'IGCSE Computer Science', code: 'IG-0478', curriculumCode: 'IGCSE', syllabusRef: '0478', isElective: true },
      { name: 'IGCSE Economics', code: 'IG-0455', curriculumCode: 'IGCSE', syllabusRef: '0455', isElective: true },
      { name: 'IGCSE Business Studies', code: 'IG-0450', curriculumCode: 'IGCSE', syllabusRef: '0450', isElective: true },
      { name: 'IGCSE Geography', code: 'IG-0460', curriculumCode: 'IGCSE', syllabusRef: '0460', isElective: true },
      { name: 'IGCSE History', code: 'IG-0470', curriculumCode: 'IGCSE', syllabusRef: '0470', isElective: true },
      { name: 'Global Perspectives', code: 'IG-0457', curriculumCode: 'IGCSE', syllabusRef: '0457', isElective: true },
      { name: 'IGCSE Art & Design', code: 'IG-0400', curriculumCode: 'IGCSE', syllabusRef: '0400', isElective: true },
      { name: 'IGCSE French', code: 'IG-0520', curriculumCode: 'IGCSE', syllabusRef: '0520', isElective: true },
    ],
  },
];

export const STREAM_PRESETS = [
  { label: 'East, West', value: 'East, West' },
  { label: 'North, South, East, West', value: 'North, South, East, West' },
  { label: 'A, B, C', value: 'A, B, C' },
  { label: 'Alpha, Beta, Gamma', value: 'Alpha, Beta, Gamma' },
];

export function streamCodeSuffix(stream: string): string {
  const cleaned = stream.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
  if (!cleaned) return '';
  if (cleaned.length <= 2) return cleaned;
  const directional = new Set(['NORTH', 'SOUTH', 'EAST', 'WEST']);
  if (directional.has(cleaned)) return cleaned[0];
  return cleaned.slice(0, 3);
}

export function sanitizeCodeToken(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9/_-]+/g, '');
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseSubjectLines(
  rawText: string,
  defaultCurriculum: SubjectCurriculumScope
): { items: SubjectPresetItem[]; warnings: string[] } {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: SubjectPresetItem[] = [];
  const warnings: string[] = [];

  lines.forEach((line, idx) => {
    const delimiter = line.includes('\t') ? '\t' : ',';
    const cols = splitDelimitedLine(line, delimiter);
    if (cols.length < 2) {
      warnings.push(`Line ${idx + 1}: expected at least "Name, Code".`);
      return;
    }
    const firstLower = cols[0].toLowerCase();
    const secondLower = cols[1].toLowerCase();
    if (
      idx === 0 &&
      (firstLower === 'name' || firstLower === 'subject' || firstLower === 'subject name') &&
      secondLower.includes('code')
    ) {
      return;
    }

    const name = cols[0];
    const code = sanitizeCodeToken(cols[1]);
    if (!name || !code) {
      warnings.push(`Line ${idx + 1}: missing valid subject name or code.`);
      return;
    }
    const rawCurr = (cols[2] ?? '').trim().toUpperCase();
    const curriculumCode: SubjectCurriculumScope =
      rawCurr === 'CBE' || rawCurr === 'IGCSE' || rawCurr === 'SHARED'
        ? rawCurr
        : defaultCurriculum;
    const syllabusRef = (cols[3] ?? '').trim();
    const rawElective = (cols[4] ?? '').trim().toLowerCase();
    const isElective =
      rawElective === 'true' ||
      rawElective === 'yes' ||
      rawElective === 'y' ||
      rawElective === '1' ||
      rawElective === 'elective';

    items.push({ name, code, curriculumCode, syllabusRef, isElective });
  });

  return { items, warnings };
}

export function formatBulkSummary<T>(
  result: BulkCreateResult<T>,
  singular: string,
  plural: string
): { tone: 'success' | 'error'; message: string } {
  const { created, skipped, failed } = result.summary;
  const label = (n: number) => (n === 1 ? singular : plural);
  const parts: string[] = [];
  if (created > 0) parts.push(`${created} ${label(created)} added`);
  if (skipped > 0) parts.push(`${skipped} skipped (already exists)`);
  if (failed > 0) parts.push(`${failed} failed`);
  const message = parts.length > 0 ? `${parts.join(', ')}.` : `No ${plural} were added.`;
  return {
    tone: created > 0 || failed === 0 ? 'success' : 'error',
    message,
  };
}
