import crypto from 'node:crypto';
import type { ConfigService } from '../../config/config.service.ts';
import type { ReportCardRecord } from './parent.types.ts';

function escapePdfText(raw: string): string {
  return raw
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function schoolInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return letters || 'D3';
}

export class ParentPdfService {
  private readonly signingSecret: string;

  constructor(config: ConfigService) {
    this.signingSecret =
      process.env.PDF_SIGNING_SECRET?.trim() ||
      config.get().jwtAccessSecret ||
      crypto.randomBytes(32).toString('hex');
  }

  public computeSignature(input: {
    schoolId: string;
    studentId: string;
    reportCardId: string;
    overallGrade: string;
  }): string {
    const payload = `${input.schoolId}|${input.studentId}|${input.reportCardId}|${input.overallGrade}`;
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase();
  }

  public generateReportCardPdf(input: {
    schoolName: string;
    campusName: string;
    studentName: string;
    admissionNumber: string;
    gradeLevel: string;
    stream: string | null;
    reportCard: ReportCardRecord;
  }): { buffer: Buffer; filename: string; verificationHash: string } {
    const rc = input.reportCard;
    const verificationHash = this.computeSignature({
      schoolId: rc.schoolId,
      studentId: rc.studentId,
      reportCardId: rc.id,
      overallGrade: rc.overallGrade,
    });

    const lines: string[] = [
      `## LEARNER ACADEMIC REPORT — ${rc.termLabel}`,
      `Student: ${input.studentName}   |   Adm No: ${input.admissionNumber}`,
      `Campus: ${input.campusName}   |   Grade: ${input.gradeLevel}${input.stream ? ' ' + input.stream : ''}   |   Curriculum: ${rc.curriculumCode}`,
      `Overall Grade / Performance: ${rc.overallGrade}${rc.overallScore !== null ? ` (${rc.overallScore}%)` : ''}`,
      '---',
      '## SUBJECT BREAKDOWN',
    ];

    for (const subj of rc.subjectResults) {
      const scoreLabel = subj.score !== null ? `${subj.score}%` : '--';
      const cbcLabel = subj.cbcLevel ? ` [${subj.cbcLevel}]` : '';
      lines.push(
        `${subj.subjectCode.padEnd(8)} ${subj.subjectName.slice(0, 28).padEnd(30)} ${scoreLabel.padStart(5)}   ${subj.grade}${cbcLabel}`
      );
      if (subj.teacherComment) {
        lines.push(`         Remark: ${subj.teacherComment.slice(0, 80)}`);
      }
    }

    lines.push('---');
    if (rc.cbcCompetencySummary) {
      lines.push('## CBC CORE COMPETENCIES');
      lines.push(rc.cbcCompetencySummary.slice(0, 95));
    }
    if (rc.classTeacherComment) {
      lines.push(`Class Teacher: ${rc.classTeacherComment.slice(0, 95)}`);
    }
    if (rc.principalComment) {
      lines.push(`Principal: ${rc.principalComment.slice(0, 95)}`);
    }
    lines.push('---');
    lines.push(`Signed Report ID: ${rc.id}   |   Verification Hash: ${verificationHash}`);

    const badge = schoolInitials(input.schoolName);
    const cmds: string[] = [
      '0.13 0.55 0.13 rg',
      '36 742 540 50 re f',
      '1 1 1 rg',
      '46 751 32 32 re f',
      '0.11 0.43 0.11 rg',
      `BT /F2 12 Tf 52 763 Td (${escapePdfText(badge)}) Tj ET`,
      '1 1 1 rg',
      `BT /F2 15 Tf 88 770 Td (${escapePdfText(input.schoolName)}) Tj ET`,
      `BT /F1 9.5 Tf 88 753 Td (${escapePdfText(`Official Student Report Card - ${rc.termLabel}`)}) Tj ET`,
      '0.12 0.16 0.21 rg',
    ];

    let y = 716;
    for (const line of lines) {
      if (y < 66) break;
      if (line.startsWith('---')) {
        cmds.push('0.82 0.85 0.89 RG 0.7 w');
        cmds.push(`36 ${y + 4} m 576 ${y + 4} l S`);
        y -= 12;
        continue;
      }
      if (line.startsWith('## ')) {
        cmds.push(`BT /F2 10.5 Tf 42 ${y} Td (${escapePdfText(line.slice(3))}) Tj ET`);
        y -= 15.5;
      } else {
        cmds.push(`BT /F1 9 Tf 42 ${y} Td (${escapePdfText(line)}) Tj ET`);
        y -= 13;
      }
    }

    cmds.push('0.82 0.85 0.89 RG 0.5 w 36 46 m 576 46 l S');
    cmds.push('0.39 0.45 0.55 rg');
    cmds.push(
      `BT /F1 8 Tf 42 32 Td (${escapePdfText(`Darasa360 Official Transcript | Sig ${verificationHash}`)}) Tj ET`
    );
    cmds.push('BT /F1 8 Tf 522 32 Td (Page 1 of 1) Tj ET');

    const stream = cmds.join('\n');
    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [5 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
      '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
      '5 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >> endobj',
      `6 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj`,
    ];

    let body = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(body, 'utf8'));
      body += obj + '\n';
    }
    const xrefPos = Buffer.byteLength(body, 'utf8');
    body += `xref\n0 ${objects.length + 1}\n`;
    body += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i++) {
      body += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

    const safeAdm = input.admissionNumber.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeTerm = rc.termLabel.replace(/[^a-zA-Z0-9_-]/g, '-');
    return {
      buffer: Buffer.from(body, 'utf8'),
      filename: `report-card-${safeAdm}-${safeTerm}.pdf`,
      verificationHash,
    };
  }
}
