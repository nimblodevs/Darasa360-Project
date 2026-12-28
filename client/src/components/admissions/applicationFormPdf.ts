import type {
  ApplicantDocumentType,
  ApplicationSource,
  BoardingPreference,
  Gender,
  GuardianRelationship,
  IntakeTerm,
  MealPlanPreference,
} from '@shared/types.ts';
import { APPLICANT_DOCUMENT_TYPES } from './applicantUtils.ts';
import { formatDocumentSize } from '../DocumentPreviewModal.tsx';

export interface PdfGuardianItem {
  fullName: string;
  relationship: GuardianRelationship;
  phone: string;
  email?: string;
  occupation?: string;
  nationalId?: string;
  address?: string;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

export interface ApplicationFormPdfData {
  applicationNumber?: string | null;
  status?: string | null;
  submittedAt?: string | null;
  schoolName?: string | null;
  schoolCode?: string | null;
  organizationName?: string | null;
  schoolLocation?: string | null;
  campusName?: string | null;
  alternateCampusName?: string | null;
  source: ApplicationSource;
  intakeYear?: string;
  intakeTerm?: IntakeTerm | '';
  boardingPreference?: BoardingPreference | '';
  targetGradeLevel: string;
  preferredStream: string;
  previousSchool: string;
  previousGradeCompleted?: string;
  reasonForTransfer?: string;
  transportRequired?: boolean;
  mealPlanPreference?: MealPlanPreference | '';
  coCurricularInterests?: string;
  firstName: string;
  middleName: string;
  lastName: string;
  dateOfBirth: string;
  gender: Gender;
  nationalNemisUpi: string;
  nationality?: string;
  birthCertificateNumber?: string;
  religion?: string;
  county?: string;
  subCounty?: string;
  homeAddress?: string;
  languagesSpoken?: string;
  bloodGroup?: string;
  allergies?: string;
  specialNeeds?: string;
  medicalNotes: string;
  guardianName: string;
  guardianRelationship: GuardianRelationship;
  guardianPhone: string;
  guardianEmail: string;
  guardianOccupation: string;
  isPrimary: boolean;
  isEmergencyContact: boolean;
  guardians?: PdfGuardianItem[];
  notes: string;
  documents: Array<{
    type: ApplicantDocumentType | string;
    name: string;
    sizeBytes?: number;
  }>;
  blankMode?: boolean;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 36;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const SOURCE_LABELS: Record<ApplicationSource, string> = {
  ONLINE: 'Online admission',
  TRANSFER: 'Transfer student',
  WALK_IN: 'Walk-in / assisted',
};

const GENDER_LABELS: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const INTAKE_TERM_LABELS: Record<IntakeTerm, string> = {
  TERM_1: 'Term 1',
  TERM_2: 'Term 2',
  TERM_3: 'Term 3',
};

const BOARDING_LABELS: Record<BoardingPreference, string> = {
  DAY: 'Day scholar',
  BOARDING: 'Boarding',
  FLEXIBLE: 'Day / Boarding flexible',
};

const MEAL_LABELS: Record<MealPlanPreference, string> = {
  SCHOOL_LUNCH: 'School lunch',
  PACKED_LUNCH: 'Packed lunch',
  NOT_APPLICABLE: 'N/A',
};

/** Calculate readable age from a YYYY-MM-DD date string without timezone drift. */
function formatAgeLabel(dateOfBirth: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return '';
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  const dob = new Date(y, m - 1, d);
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getFullYear() !== y ||
    dob.getMonth() !== m - 1 ||
    dob.getDate() !== d
  ) {
    return '';
  }
  const today = new Date();
  if (dob > today) return '';
  let years = today.getFullYear() - y;
  let months = today.getMonth() - (m - 1);
  if (today.getDate() < d) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return '';
  if (years === 0) return months === 1 ? '1 month' : `${months} months`;
  return years === 1 ? '1 year' : `${years} years`;
}

/** Normalize Unicode punctuation into clean single-byte WinAnsi-safe text for standard PDF Helvetica. */
function toWinAnsiSafe(input: string): string {
  return (input ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00B7/g, ' - ')
    .replace(/[^\x20-\x7E\xB0]/g, ' ');
}

function escapePdfString(input: string): string {
  return toWinAnsiSafe(input)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/\u00B0/g, '\\260');
}

function wrapText(text: string, maxChars: number, maxLines = 3): string[] {
  const cleaned = toWinAnsiSafe(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines) return lines;
      }
      current = word.length > maxChars ? `${word.slice(0, Math.max(1, maxChars - 3))}...` : word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

class PdfCanvas {
  private ops: string[] = [];

  setFill(r: number, g: number, b: number) {
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  }

  setStroke(r: number, g: number, b: number, lineWidth = 0.6) {
    this.ops.push(`${lineWidth.toFixed(2)} w ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
  }

  rect(x: number, yTop: number, w: number, h: number, mode: 'fill' | 'stroke' | 'fillStroke') {
    const yBottom = A4_HEIGHT - yTop - h;
    const op = mode === 'fill' ? 'f' : mode === 'stroke' ? 'S' : 'B';
    this.ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`);
  }

  line(x1: number, y1Top: number, x2: number, y2Top: number) {
    const y1 = A4_HEIGHT - y1Top;
    const y2 = A4_HEIGHT - y2Top;
    this.ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }

  text(
    str: string,
    x: number,
    yBaselineTop: number,
    size: number,
    bold = false,
    color: [number, number, number] = [0.06, 0.09, 0.16]
  ) {
    const y = A4_HEIGHT - yBaselineTop;
    const font = bold ? '/F2' : '/F1';
    this.ops.push(
      `BT ${font} ${size.toFixed(2)} Tf ${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfString(str)}) Tj ET`
    );
  }

  textRight(
    str: string,
    rightX: number,
    yBaselineTop: number,
    size: number,
    bold = false,
    color: [number, number, number] = [0.06, 0.09, 0.16]
  ) {
    const factor = bold ? 0.54 : 0.49;
    const approxWidth = toWinAnsiSafe(str).length * size * factor;
    this.text(str, rightX - approxWidth, yBaselineTop, size, bold, color);
  }

  checkbox(x: number, yTop: number, size: number, checked: boolean) {
    this.setFill(1, 1, 1);
    this.setStroke(0.58, 0.64, 0.72, 0.7);
    this.rect(x, yTop, size, size, 'fillStroke');
    if (checked) {
      this.setStroke(0.11, 0.43, 0.11, 1.35);
      this.line(x + 1.8, yTop + size * 0.55, x + size * 0.42, yTop + size - 1.8);
      this.line(x + size * 0.42, yTop + size - 1.8, x + size - 1.6, yTop + 1.8);
    }
  }

  build(): string {
    return this.ops.join('\n');
  }
}

function drawSectionTitle(canvas: PdfCanvas, y: number, num: string, title: string): number {
  const h = 18;
  canvas.setFill(0.94, 0.97, 0.94);
  canvas.setStroke(0.8, 0.87, 0.8, 0.6);
  canvas.rect(MARGIN_X, y, CONTENT_WIDTH, h, 'fillStroke');
  canvas.setFill(0.13, 0.55, 0.13);
  canvas.rect(MARGIN_X, y, 3.5, h, 'fill');
  canvas.text(`${num}.  ${title.toUpperCase()}`, MARGIN_X + 10, y + 12.2, 8.2, true, [0.1, 0.36, 0.1]);
  return y + h;
}

function drawFieldBox(
  canvas: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  blank: boolean,
  options?: { maxLines?: number; subtleFill?: boolean }
) {
  canvas.setFill(
    options?.subtleFill ? 0.975 : 1,
    options?.subtleFill ? 0.98 : 1,
    options?.subtleFill ? 0.988 : 1
  );
  canvas.setStroke(0.82, 0.85, 0.89, 0.55);
  canvas.rect(x, y, w, h, 'fillStroke');
  const compact = h <= 24;
  canvas.text(
    label.toUpperCase(),
    x + 6,
    y + (compact ? 7.8 : 9.8),
    compact ? 5.3 : 5.9,
    true,
    [0.39, 0.45, 0.55]
  );
  if (!blank && value.trim()) {
    const maxChars = Math.max(12, Math.floor((w - 12) / (compact ? 4.2 : 4.5)));
    const maxLines = options?.maxLines ?? (h > 36 ? 3 : h > 26 ? 2 : 1);
    const lines = wrapText(value, maxChars, maxLines);
    lines.forEach((line, idx) => {
      canvas.text(
        line,
        x + 6,
        y + (compact ? 17.5 : 19.5) + idx * 9.8,
        compact ? 7.8 : 8.1,
        false,
        [0.06, 0.09, 0.16]
      );
    });
  }
}

function buildPdfBytes(pageStreams: string[]): Uint8Array {
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontRegularId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const fontBoldId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );

  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4_WIDTH.toFixed(2)} ${A4_HEIGHT.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function generateApplicationFormPdf(data: ApplicationFormPdfData): Uint8Array {
  const c = new PdfCanvas();
  const blank = Boolean(data.blankMode);
  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  // Top emerald header banner
  c.setFill(0.106, 0.431, 0.106); // #1B6E1B
  c.rect(0, 0, A4_WIDTH, 63, 'fill');

  // Accent strip
  c.setFill(0.133, 0.545, 0.133); // #228B22
  c.rect(0, 63, A4_WIDTH, 3, 'fill');

  c.text('Darasa360°', MARGIN_X, 22, 11.5, true, [1, 1, 1]);
  c.text('STUDENT ADMISSION APPLICATION FORM', MARGIN_X, 38.5, 14, true, [1, 1, 1]);
  const subtitle = data.schoolName
    ? `${data.schoolName}${data.schoolCode ? ` (${data.schoolCode})` : ''}${data.schoolLocation ? `  -  ${data.schoolLocation}` : ''}`
    : 'Standard A4 Admissions Form';
  c.text(subtitle, MARGIN_X, 53, 7.8, false, [0.85, 0.96, 0.85]);

  // Right-hand reference box inside header
  const refBoxW = 148;
  const refBoxX = A4_WIDTH - MARGIN_X - refBoxW;
  c.setFill(0.08, 0.34, 0.08);
  c.rect(refBoxX, 12, refBoxW, 39, 'fill');
  c.text('APPLICATION REFERENCE', refBoxX + 9, 22.5, 5.6, true, [0.76, 0.93, 0.76]);
  c.text(
    data.applicationNumber ? data.applicationNumber : blank ? 'BLANK PRINTABLE COPY' : 'DRAFT (UNSUBMITTED)',
    refBoxX + 9,
    34.5,
    8.2,
    true,
    [1, 1, 1]
  );
  c.text(
    `Date: ${data.submittedAt ? new Date(data.submittedAt).toLocaleDateString('en-GB') : today}`,
    refBoxX + 9,
    45.5,
    6.8,
    false,
    [0.85, 0.96, 0.85]
  );

  let y = 74;

  // Brief instruction note
  c.text(
    blank
      ? 'Please complete in BLOCK LETTERS using blue or black ink and attach copies of all applicable supporting documents.'
      : 'Summary of application details for admissions review. Present this copy along with original verification documents when requested.',
    MARGIN_X,
    y + 7,
    7.1,
    false,
    [0.39, 0.45, 0.55]
  );
  y += 14;

  const rowH = 22;
  const halfW = CONTENT_WIDTH / 2;
  const thirdW = CONTENT_WIDTH / 3;

  // Section 1: School & Placement
  y = drawSectionTitle(c, y, '1', 'School & Placement');

  drawFieldBox(
    c,
    MARGIN_X,
    y,
    halfW,
    rowH,
    'School',
    data.schoolName ? `${data.schoolName}${data.schoolCode ? ` (${data.schoolCode})` : ''}` : '',
    blank
  );
  drawFieldBox(
    c,
    MARGIN_X + halfW,
    y,
    halfW,
    rowH,
    'Application Type',
    SOURCE_LABELS[data.source] ?? data.source,
    blank
  );
  y += rowH;

  drawFieldBox(
    c,
    MARGIN_X,
    y,
    halfW,
    rowH,
    'Preferred Branch / Campus',
    data.campusName ?? (data.schoolName ? 'Main Campus' : ''),
    blank
  );
  drawFieldBox(
    c,
    MARGIN_X + halfW,
    y,
    halfW,
    rowH,
    'Alternate Branch (if applicable)',
    data.alternateCampusName ?? '',
    blank
  );
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Target Grade / Class', data.targetGradeLevel, blank);
  drawFieldBox(c, MARGIN_X + thirdW, y, thirdW, rowH, 'Preferred Stream', data.preferredStream, blank);
  const intakeSummary = [
    data.intakeTerm ? INTAKE_TERM_LABELS[data.intakeTerm] : '',
    data.intakeYear ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'Intake Term / Year', intakeSummary, blank);
  y += rowH;

  drawFieldBox(
    c,
    MARGIN_X,
    y,
    thirdW,
    rowH,
    'Day / Boarding Preference',
    data.boardingPreference ? BOARDING_LABELS[data.boardingPreference] : '',
    blank
  );
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Meal Plan Preference',
    data.mealPlanPreference ? MEAL_LABELS[data.mealPlanPreference] : '',
    blank
  );
  // School transport checkbox cell
  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X + thirdW * 2, y, thirdW, rowH, 'fillStroke');
  c.text('SCHOOL TRANSPORT / BUS', MARGIN_X + thirdW * 2 + 6, y + 7.8, 5.3, true, [0.39, 0.45, 0.55]);
  c.checkbox(MARGIN_X + thirdW * 2 + 6, y + 11.2, 7.5, !blank && Boolean(data.transportRequired));
  c.text('Required', MARGIN_X + thirdW * 2 + 16.5, y + 17.5, 7.3, false, [0.15, 0.2, 0.28]);
  c.checkbox(MARGIN_X + thirdW * 2 + 68, y + 11.2, 7.5, !blank && !data.transportRequired);
  c.text('Not needed', MARGIN_X + thirdW * 2 + 78.5, y + 17.5, 7.3, false, [0.15, 0.2, 0.28]);
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Previous School', data.previousSchool, blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Previous Grade Completed',
    data.previousGradeCompleted ?? '',
    blank
  );
  drawFieldBox(
    c,
    MARGIN_X + thirdW * 2,
    y,
    thirdW,
    rowH,
    'Co-curricular Interests',
    data.coCurricularInterests ?? '',
    blank
  );
  y += rowH;

  if (!blank && data.source === 'TRANSFER' && data.reasonForTransfer?.trim()) {
    drawFieldBox(c, MARGIN_X, y, CONTENT_WIDTH, rowH, 'Reason for Transfer', data.reasonForTransfer, blank);
    y += rowH;
  }
  y += 5;

  // Section 2: Applicant Details (Place of birth removed; calculated Age added beside DOB)
  y = drawSectionTitle(c, y, '2', 'Applicant Details');
  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'First Name', data.firstName, blank);
  drawFieldBox(c, MARGIN_X + thirdW, y, thirdW, rowH, 'Middle Name', data.middleName, blank);
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'Last Name', data.lastName, blank);
  y += rowH;

  const calculatedAge = !blank ? formatAgeLabel(data.dateOfBirth) : '';
  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Date of Birth (YYYY-MM-DD)', data.dateOfBirth, blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Age (Calculated from DOB)',
    calculatedAge,
    blank,
    { subtleFill: true }
  );
  drawFieldBox(
    c,
    MARGIN_X + thirdW * 2,
    y,
    thirdW,
    rowH,
    'Gender',
    GENDER_LABELS[data.gender] ?? '',
    blank
  );
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'NEMIS / UPI Number', data.nationalNemisUpi, blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Birth Certificate No.',
    data.birthCertificateNumber ?? '',
    blank
  );
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'Nationality', data.nationality ?? '', blank);
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Religion', data.religion ?? '', blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Languages Spoken',
    data.languagesSpoken ?? '',
    blank
  );
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'Blood Group', data.bloodGroup ?? '', blank);
  y += rowH;

  const locationSummary = [data.homeAddress, data.subCounty, data.county].filter(Boolean).join(', ');
  drawFieldBox(c, MARGIN_X, y, halfW, rowH, 'Home Address, Sub-County & County', locationSummary, blank);
  const healthSummary = [
    data.allergies ? `Allergies: ${data.allergies}` : '',
    data.specialNeeds ? `Support: ${data.specialNeeds}` : '',
    data.medicalNotes,
  ]
    .filter(Boolean)
    .join(' | ');
  drawFieldBox(c, MARGIN_X + halfW, y, halfW, rowH, 'Allergies, Support & Medical Notes', healthSummary, blank);
  y += rowH + 5;

  // Section 3: Parents / Guardians Contact (aligned with redesigned Step 3)
  const pdfGuardians: PdfGuardianItem[] =
    data.guardians && data.guardians.length > 0
      ? data.guardians
      : [
          {
            fullName: data.guardianName,
            relationship: data.guardianRelationship,
            phone: data.guardianPhone,
            email: data.guardianEmail,
            occupation: data.guardianOccupation,
            isPrimary: data.isPrimary,
            isEmergencyContact: data.isEmergencyContact,
          },
        ];
  const primaryGuardian = pdfGuardians[0];
  const extraGuardians = pdfGuardians.slice(1);

  y = drawSectionTitle(
    c,
    y,
    '3',
    pdfGuardians.length > 1
      ? `Parents / Guardians (${pdfGuardians.length} Contacts)`
      : 'Parents / Guardians'
  );

  // Row 1: Full Name | Relationship | Phone Number
  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Guardian 1 Full Name', primaryGuardian.fullName, blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Relationship',
    RELATIONSHIP_LABELS[primaryGuardian.relationship] ?? '',
    blank
  );
  drawFieldBox(
    c,
    MARGIN_X + thirdW * 2,
    y,
    thirdW,
    rowH,
    'Phone Number',
    primaryGuardian.phone,
    blank
  );
  y += rowH;

  // Row 2: Email | Occupation | National ID / Passport
  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Email Address', primaryGuardian.email ?? '', blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW,
    y,
    thirdW,
    rowH,
    'Occupation',
    primaryGuardian.occupation ?? '',
    blank
  );
  drawFieldBox(
    c,
    MARGIN_X + thirdW * 2,
    y,
    thirdW,
    rowH,
    'National ID / Passport',
    primaryGuardian.nationalId ?? '',
    blank
  );
  y += rowH;

  // Row 3: Residential Address | Contact Roles
  drawFieldBox(
    c,
    MARGIN_X,
    y,
    halfW,
    rowH,
    'Residential Address (if different)',
    primaryGuardian.address ?? '',
    blank
  );
  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X + halfW, y, halfW, rowH, 'fillStroke');
  c.text('CONTACT ROLES', MARGIN_X + halfW + 6, y + 7.8, 5.3, true, [0.39, 0.45, 0.55]);
  c.checkbox(MARGIN_X + halfW + 6, y + 11.2, 7.5, !blank && primaryGuardian.isPrimary);
  c.text('Primary guardian', MARGIN_X + halfW + 17, y + 17.5, 7.3, false, [0.15, 0.2, 0.28]);
  c.checkbox(MARGIN_X + halfW + 112, y + 11.2, 7.5, !blank && primaryGuardian.isEmergencyContact);
  c.text('Emergency contact', MARGIN_X + halfW + 123, y + 17.5, 7.3, false, [0.15, 0.2, 0.28]);
  y += rowH;

  // Additional guardians rendered one per line so none are truncated
  if (!blank && extraGuardians.length > 0) {
    const lineH = 10.5;
    const extraLines = extraGuardians.slice(0, 5).map((g, idx) => {
      const roles = [
        g.isPrimary ? 'Primary' : '',
        g.isEmergencyContact ? 'Emergency' : '',
      ]
        .filter(Boolean)
        .join(', ');
      const extras = [
        g.phone,
        g.email ?? '',
        g.nationalId ? `ID: ${g.nationalId}` : '',
        roles,
      ]
        .filter(Boolean)
        .join('  -  ');
      return `G${idx + 2}: ${g.fullName || 'Unnamed'} (${RELATIONSHIP_LABELS[g.relationship]})  -  ${extras}`;
    });
    const extraBoxH = 13 + extraLines.length * lineH;
    c.setFill(0.985, 0.99, 0.995);
    c.setStroke(0.82, 0.85, 0.89, 0.55);
    c.rect(MARGIN_X, y, CONTENT_WIDTH, extraBoxH, 'fillStroke');
    c.text('ADDITIONAL GUARDIAN CONTACTS', MARGIN_X + 6, y + 8, 5.3, true, [0.39, 0.45, 0.55]);
    extraLines.forEach((line, idx) => {
      const safeLine = wrapText(line, 118, 1)[0] ?? '';
      c.text(safeLine, MARGIN_X + 6, y + 18 + idx * lineH, 7.3, false, [0.1, 0.14, 0.2]);
    });
    y += extraBoxH;
  }
  y += 5;

  // Section 4: Supporting Documents Checklist
  y = drawSectionTitle(c, y, '4', 'Supporting Documents Checklist');
  const docsByType = new Map<string, Array<{ name: string; sizeBytes?: number }>>();
  for (const d of data.documents) {
    const list = docsByType.get(d.type) ?? [];
    list.push({ name: d.name, sizeBytes: d.sizeBytes });
    docsByType.set(d.type, list);
  }

  const docRows = APPLICANT_DOCUMENT_TYPES;
  const colCount = 2;
  const rowCount = Math.ceil(docRows.length / colCount);
  const docRowH = 14;
  const boxH = rowCount * docRowH + 7;

  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X, y, CONTENT_WIDTH, boxH, 'fillStroke');

  docRows.forEach((docOpt, idx) => {
    const col = idx % colCount;
    const row = Math.floor(idx / colCount);
    const cellX = MARGIN_X + 10 + col * (CONTENT_WIDTH / 2 - 4);
    const cellY = y + 5 + row * docRowH;
    const matched = !blank ? (docsByType.get(docOpt.value) ?? []) : [];
    const has = matched.length > 0;

    c.checkbox(cellX, cellY + 1.5, 8.5, has);
    c.text(docOpt.label, cellX + 12, cellY + 8, 7.5, has, [0.06, 0.09, 0.16]);
    if (has) {
      const detail =
        matched.length === 1
          ? `${matched[0].name.slice(0, 20)}${matched[0].sizeBytes ? ` (${formatDocumentSize(matched[0].sizeBytes)})` : ''}`
          : `${matched.length} files attached`;
      c.text(detail, cellX + 124, cellY + 8, 6.4, false, [0.11, 0.43, 0.11]);
    }
  });
  y += boxH + 5;

  // Section 5: Additional Notes
  y = drawSectionTitle(c, y, '5', 'Additional Notes for Admissions');
  drawFieldBox(
    c,
    MARGIN_X,
    y,
    CONTENT_WIDTH,
    29,
    'Notes (siblings enrolled, transport, scheduling)',
    data.notes,
    blank,
    { maxLines: 2 }
  );
  y += 29 + 5;

  // Section 6: Declaration & Signatures
  y = drawSectionTitle(c, y, '6', 'Declaration & Signatures');
  const sigBoxH = 40;
  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X, y, CONTENT_WIDTH, sigBoxH, 'fillStroke');
  c.text(
    'I declare that the information provided in this application is accurate and complete to the best of my knowledge.',
    MARGIN_X + 9,
    y + 10.5,
    7.0,
    false,
    [0.24, 0.3, 0.38]
  );

  c.setStroke(0.58, 0.64, 0.72, 0.7);
  c.line(MARGIN_X + 9, y + 27, MARGIN_X + 200, y + 27);
  c.text('Parent / Guardian Signature', MARGIN_X + 9, y + 35.5, 6.3, false, [0.39, 0.45, 0.55]);

  c.line(MARGIN_X + 216, y + 27, MARGIN_X + 350, y + 27);
  c.text('Full Name (Printed)', MARGIN_X + 216, y + 35.5, 6.3, false, [0.39, 0.45, 0.55]);

  c.line(MARGIN_X + 368, y + 27, MARGIN_X + CONTENT_WIDTH - 10, y + 27);
  c.text('Date (DD / MM / YYYY)', MARGIN_X + 368, y + 35.5, 6.3, false, [0.39, 0.45, 0.55]);
  y += sigBoxH + 5;

  // For Official Use Only
  const offH = 39;
  c.setFill(0.97, 0.98, 0.99);
  c.setStroke(0.75, 0.8, 0.86, 0.7);
  c.rect(MARGIN_X, y, CONTENT_WIDTH, offH, 'fillStroke');
  c.text('FOR OFFICIAL ADMISSIONS OFFICE USE ONLY', MARGIN_X + 9, y + 9.5, 6.0, true, [0.24, 0.3, 0.38]);
  c.text('Received By: _______________________', MARGIN_X + 9, y + 21, 7.0, false, [0.3, 0.35, 0.42]);
  c.text('Date Received: _______________', MARGIN_X + 185, y + 21, 7.0, false, [0.3, 0.35, 0.42]);
  c.text('Adm. No.: ___________________', MARGIN_X + 345, y + 21, 7.0, false, [0.3, 0.35, 0.42]);
  c.text('Decision:', MARGIN_X + 9, y + 33, 7.0, true, [0.24, 0.3, 0.38]);
  c.checkbox(MARGIN_X + 56, y + 26.5, 7.2, false);
  c.text('Approved', MARGIN_X + 66, y + 32.8, 6.9, false, [0.24, 0.3, 0.38]);
  c.checkbox(MARGIN_X + 122, y + 26.5, 7.2, false);
  c.text('Waitlisted', MARGIN_X + 132, y + 32.8, 6.9, false, [0.24, 0.3, 0.38]);
  c.checkbox(MARGIN_X + 188, y + 26.5, 7.2, false);
  c.text('Rejected', MARGIN_X + 198, y + 32.8, 6.9, false, [0.24, 0.3, 0.38]);
  c.text('Status on File: ' + (data.status ?? 'Pending'), MARGIN_X + 345, y + 32.8, 6.8, false, [0.3, 0.35, 0.42]);

  // Footer
  const footerY = A4_HEIGHT - 22;
  c.setStroke(0.85, 0.88, 0.92, 0.6);
  c.line(MARGIN_X, footerY - 12, A4_WIDTH - MARGIN_X, footerY - 12);
  c.text(
    'Darasa360° Admissions  -  A4 Printable Application Form (210 x 297 mm)',
    MARGIN_X,
    footerY,
    6.8,
    false,
    [0.45, 0.5, 0.58]
  );
  c.textRight('Page 1 of 1', A4_WIDTH - MARGIN_X, footerY, 6.8, false, [0.45, 0.5, 0.58]);

  return buildPdfBytes([c.build()]);
}

export function downloadApplicationFormPdf(data: ApplicationFormPdfData): void {
  const bytes = generateApplicationFormPdf(data);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeRef = (data.applicationNumber ?? (data.blankMode ? 'Blank' : 'Draft'))
    .replace(/[^A-Za-z0-9_-]+/g, '_');
  const link = document.createElement('a');
  link.href = url;
  link.download = `Darasa360_Application_Form_${safeRef}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
