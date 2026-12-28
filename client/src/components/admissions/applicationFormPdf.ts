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
  placeOfBirth?: string;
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
      if (current) lines.push(current);
      if (word.length > maxChars) {
        current = `${word.slice(0, maxChars - 3)}...`;
      } else {
        current = word;
      }
      if (lines.length === maxLines - 1) break;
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
    // Approximate width for Helvetica/Helvetica-Bold standard glyphs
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
      this.line(x + 2, yTop + size * 0.55, x + size * 0.42, yTop + size - 2);
      this.line(x + size * 0.42, yTop + size - 2, x + size - 1.8, yTop + 2);
    }
  }

  build(): string {
    return this.ops.join('\n');
  }
}

function drawSectionTitle(canvas: PdfCanvas, y: number, num: string, title: string): number {
  canvas.setFill(0.94, 0.97, 0.94);
  canvas.setStroke(0.8, 0.87, 0.8, 0.6);
  canvas.rect(MARGIN_X, y, CONTENT_WIDTH, 19, 'fillStroke');
  canvas.setFill(0.13, 0.55, 0.13);
  canvas.rect(MARGIN_X, y, 3.5, 19, 'fill');
  canvas.text(`${num}.  ${title.toUpperCase()}`, MARGIN_X + 10, y + 12.8, 8.5, true, [0.1, 0.36, 0.1]);
  return y + 19;
}

function drawFieldBox(
  canvas: PdfCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  blank: boolean
) {
  canvas.setFill(1, 1, 1);
  canvas.setStroke(0.82, 0.85, 0.89, 0.55);
  canvas.rect(x, y, w, h, 'fillStroke');
  const compact = h <= 26;
  canvas.text(
    label.toUpperCase(),
    x + 6,
    y + (compact ? 8.2 : 10.5),
    compact ? 5.6 : 6.2,
    true,
    [0.39, 0.45, 0.55]
  );
  if (!blank && value.trim()) {
    const maxChars = Math.max(12, Math.floor((w - 12) / (compact ? 4.35 : 4.7)));
    const lines = wrapText(value, maxChars, h > 36 ? 3 : 1);
    lines.forEach((line, idx) => {
      canvas.text(
        line,
        x + 6,
        y + (compact ? 18.5 : 23) + idx * 10.5,
        compact ? 8.0 : 8.7,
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

  // 1: Catalog, 2: Pages placeholder
  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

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
  c.rect(0, 0, A4_WIDTH, 66, 'fill');

  // Subtle accent strip
  c.setFill(0.133, 0.545, 0.133); // #228B22
  c.rect(0, 66, A4_WIDTH, 3.5, 'fill');

  c.text('Darasa360°', MARGIN_X, 23, 12, true, [1, 1, 1]);
  c.text('STUDENT ADMISSION APPLICATION FORM', MARGIN_X, 40, 14.5, true, [1, 1, 1]);
  const subtitle = data.schoolName
    ? `${data.schoolName}${data.schoolCode ? ` (${data.schoolCode})` : ''}${data.schoolLocation ? `  -  ${data.schoolLocation}` : ''}`
    : 'Standard A4 Admissions Form';
  c.text(subtitle, MARGIN_X, 55, 8, false, [0.85, 0.96, 0.85]);

  // Right-hand reference box inside header
  const refBoxW = 148;
  const refBoxX = A4_WIDTH - MARGIN_X - refBoxW;
  c.setFill(0.08, 0.34, 0.08);
  c.rect(refBoxX, 13, refBoxW, 40, 'fill');
  c.text('APPLICATION REFERENCE', refBoxX + 9, 24, 5.8, true, [0.76, 0.93, 0.76]);
  c.text(
    data.applicationNumber ? data.applicationNumber : blank ? 'BLANK PRINTABLE COPY' : 'DRAFT (UNSUBMITTED)',
    refBoxX + 9,
    36,
    8.5,
    true,
    [1, 1, 1]
  );
  c.text(
    `Date: ${data.submittedAt ? new Date(data.submittedAt).toLocaleDateString('en-GB') : today}`,
    refBoxX + 9,
    47.5,
    7,
    false,
    [0.85, 0.96, 0.85]
  );

  let y = 78;

  // Brief instruction note
  c.text(
    blank
      ? 'Please complete in BLOCK LETTERS using blue or black ink and attach copies of all applicable supporting documents.'
      : 'Summary of application details for admissions review. Present this copy along with original verification documents when requested.',
    MARGIN_X,
    y + 7,
    7.3,
    false,
    [0.39, 0.45, 0.55]
  );
  y += 15;

  // Section 1: School & Placement
  y = drawSectionTitle(c, y, '1', 'School & Placement');
  const rowH = 23.5;
  const halfW = CONTENT_WIDTH / 2;
  const thirdW = CONTENT_WIDTH / 3;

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
    'Boarding / Day Preference',
    data.boardingPreference ? BOARDING_LABELS[data.boardingPreference] : '',
    blank
  );
  drawFieldBox(c, MARGIN_X + thirdW, y, thirdW, rowH, 'Previous School', data.previousSchool, blank);
  drawFieldBox(
    c,
    MARGIN_X + thirdW * 2,
    y,
    thirdW,
    rowH,
    'Transport / Meal Plan',
    [
      data.transportRequired ? 'School transport' : '',
      data.mealPlanPreference ? MEAL_LABELS[data.mealPlanPreference] : '',
    ]
      .filter(Boolean)
      .join(' - '),
    blank
  );
  y += rowH + 6;

  // Section 2: Applicant Details
  y = drawSectionTitle(c, y, '2', 'Applicant Details');
  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'First Name', data.firstName, blank);
  drawFieldBox(c, MARGIN_X + thirdW, y, thirdW, rowH, 'Middle Name', data.middleName, blank);
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'Last Name', data.lastName, blank);
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Date of Birth (YYYY-MM-DD)', data.dateOfBirth, blank);
  drawFieldBox(c, MARGIN_X + thirdW, y, thirdW, rowH, 'Gender', GENDER_LABELS[data.gender] ?? '', blank);
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'NEMIS / UPI Number', data.nationalNemisUpi, blank);
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, thirdW, rowH, 'Nationality', data.nationality ?? '', blank);
  drawFieldBox(c, MARGIN_X + thirdW, y, thirdW, rowH, 'Birth Cert. Number', data.birthCertificateNumber ?? '', blank);
  drawFieldBox(c, MARGIN_X + thirdW * 2, y, thirdW, rowH, 'Blood Group / Religion', [data.bloodGroup, data.religion].filter(Boolean).join(' - '), blank);
  y += rowH;

  const locationSummary = [data.homeAddress, data.subCounty, data.county].filter(Boolean).join(', ');
  drawFieldBox(c, MARGIN_X, y, halfW, rowH, 'Home Address & County', locationSummary, blank);
  const healthSummary = [data.allergies ? `Allergies: ${data.allergies}` : '', data.specialNeeds ? `Support: ${data.specialNeeds}` : '', data.medicalNotes]
    .filter(Boolean)
    .join(' | ');
  drawFieldBox(c, MARGIN_X + halfW, y, halfW, rowH, 'Allergies, Support & Medical Notes', healthSummary, blank);
  y += rowH + 6;

  // Section 3: Parents / Guardians Contact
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
      : 'Primary Parent / Guardian Contact'
  );
  drawFieldBox(c, MARGIN_X, y, halfW * 1.2, rowH, 'Guardian 1 Full Name', primaryGuardian.fullName, blank);
  drawFieldBox(
    c,
    MARGIN_X + halfW * 1.2,
    y,
    CONTENT_WIDTH - halfW * 1.2,
    rowH,
    'Relationship',
    RELATIONSHIP_LABELS[primaryGuardian.relationship] ?? '',
    blank
  );
  y += rowH;

  drawFieldBox(c, MARGIN_X, y, halfW, rowH, 'Mobile / Phone Number', primaryGuardian.phone, blank);
  drawFieldBox(c, MARGIN_X + halfW, y, halfW, rowH, 'Email Address', primaryGuardian.email ?? '', blank);
  y += rowH;

  drawFieldBox(
    c,
    MARGIN_X,
    y,
    halfW,
    rowH,
    'Occupation / National ID',
    [primaryGuardian.occupation, primaryGuardian.nationalId].filter(Boolean).join(' - '),
    blank
  );
  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X + halfW, y, halfW, rowH, 'fillStroke');
  c.text('DESIGNATIONS', MARGIN_X + halfW + 7, y + 9.5, 6, true, [0.39, 0.45, 0.55]);
  c.checkbox(MARGIN_X + halfW + 7, y + 14, 8.5, !blank && primaryGuardian.isPrimary);
  c.text('Primary contact', MARGIN_X + halfW + 19, y + 21, 7.8, false, [0.15, 0.2, 0.28]);
  c.checkbox(MARGIN_X + halfW + 108, y + 14, 8.5, !blank && primaryGuardian.isEmergencyContact);
  c.text('Emergency contact', MARGIN_X + halfW + 120, y + 21, 7.8, false, [0.15, 0.2, 0.28]);
  y += rowH;

  if (!blank && extraGuardians.length > 0) {
    const additionalSummary = extraGuardians
      .map((g, idx) => {
        const flags = [
          g.isPrimary ? 'Primary' : '',
          g.isEmergencyContact ? 'Emergency' : '',
        ]
          .filter(Boolean)
          .join('/');
        return `G${idx + 2}: ${g.fullName} (${RELATIONSHIP_LABELS[g.relationship]}${flags ? `, ${flags}` : ''}) - ${g.phone}${g.email ? `, ${g.email}` : ''}`;
      })
      .join(' | ');
    drawFieldBox(
      c,
      MARGIN_X,
      y,
      CONTENT_WIDTH,
      25,
      'Additional Guardian Contacts',
      additionalSummary,
      blank
    );
    y += 25;
  }
  y += 6;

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
  const docRowH = 15.5;
  const boxH = rowCount * docRowH + 7;

  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X, y, CONTENT_WIDTH, boxH, 'fillStroke');

  docRows.forEach((docOpt, idx) => {
    const col = idx % colCount;
    const row = Math.floor(idx / colCount);
    const cellX = MARGIN_X + 10 + col * (CONTENT_WIDTH / 2 - 4);
    const cellY = y + 6 + row * docRowH;
    const matched = !blank ? (docsByType.get(docOpt.value) ?? []) : [];
    const has = matched.length > 0;

    c.checkbox(cellX, cellY + 1.5, 9, has);
    c.text(docOpt.label, cellX + 13, cellY + 8.5, 7.8, has, [0.06, 0.09, 0.16]);
    if (has) {
      const detail =
        matched.length === 1
          ? `${matched[0].name.slice(0, 22)}${matched[0].sizeBytes ? ` (${formatDocumentSize(matched[0].sizeBytes)})` : ''}`
          : `${matched.length} files attached`;
      c.text(detail, cellX + 116, cellY + 8.5, 6.6, false, [0.11, 0.43, 0.11]);
    }
  });
  y += boxH + 6;

  // Section 5: Additional Notes
  y = drawSectionTitle(c, y, '5', 'Additional Notes for Admissions');
  drawFieldBox(
    c,
    MARGIN_X,
    y,
    CONTENT_WIDTH,
    27,
    'Notes (siblings enrolled, transport, scheduling)',
    data.notes,
    blank
  );
  y += 27 + 6;

  // Declaration & Signatures
  y = drawSectionTitle(c, y, '6', 'Declaration & Signatures');
  const sigBoxH = 44;
  c.setFill(1, 1, 1);
  c.setStroke(0.82, 0.85, 0.89, 0.55);
  c.rect(MARGIN_X, y, CONTENT_WIDTH, sigBoxH, 'fillStroke');
  c.text(
    'I declare that the information provided in this application is accurate and complete to the best of my knowledge.',
    MARGIN_X + 9,
    y + 11.5,
    7.2,
    false,
    [0.24, 0.3, 0.38]
  );

  c.setStroke(0.58, 0.64, 0.72, 0.7);
  c.line(MARGIN_X + 9, y + 30, MARGIN_X + 200, y + 30);
  c.text('Parent / Guardian Signature', MARGIN_X + 9, y + 39, 6.6, false, [0.39, 0.45, 0.55]);

  c.line(MARGIN_X + 216, y + 30, MARGIN_X + 350, y + 30);
  c.text('Full Name (Printed)', MARGIN_X + 216, y + 39, 6.6, false, [0.39, 0.45, 0.55]);

  c.line(MARGIN_X + 368, y + 30, MARGIN_X + CONTENT_WIDTH - 10, y + 30);
  c.text('Date (DD / MM / YYYY)', MARGIN_X + 368, y + 39, 6.6, false, [0.39, 0.45, 0.55]);
  y += sigBoxH + 6;

  // For Official Use Only
  const offH = 42;
  c.setFill(0.97, 0.98, 0.99);
  c.setStroke(0.75, 0.8, 0.86, 0.7);
  c.rect(MARGIN_X, y, CONTENT_WIDTH, offH, 'fillStroke');
  c.text('FOR OFFICIAL ADMISSIONS OFFICE USE ONLY', MARGIN_X + 9, y + 10.5, 6.3, true, [0.24, 0.3, 0.38]);
  c.text('Received By: _______________________', MARGIN_X + 9, y + 23, 7.2, false, [0.3, 0.35, 0.42]);
  c.text('Date Received: _______________', MARGIN_X + 185, y + 23, 7.2, false, [0.3, 0.35, 0.42]);
  c.text('Adm. No.: ___________________', MARGIN_X + 345, y + 23, 7.2, false, [0.3, 0.35, 0.42]);
  c.text('Decision:', MARGIN_X + 9, y + 36, 7.2, true, [0.24, 0.3, 0.38]);
  c.checkbox(MARGIN_X + 56, y + 29, 7.5, false);
  c.text('Approved', MARGIN_X + 66, y + 35.5, 7.1, false, [0.24, 0.3, 0.38]);
  c.checkbox(MARGIN_X + 122, y + 29, 7.5, false);
  c.text('Waitlisted', MARGIN_X + 132, y + 35.5, 7.1, false, [0.24, 0.3, 0.38]);
  c.checkbox(MARGIN_X + 188, y + 29, 7.5, false);
  c.text('Rejected', MARGIN_X + 198, y + 35.5, 7.1, false, [0.24, 0.3, 0.38]);
  c.text('Status on File: ' + (data.status ?? 'Pending'), MARGIN_X + 345, y + 35.5, 7, false, [0.3, 0.35, 0.42]);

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
