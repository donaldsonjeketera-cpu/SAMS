import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import type { AttendanceRecord, Organization, Person } from '../types.ts';

export function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

export function exportAttendanceCSV(rows: AttendanceRecord[], filename: string) {
  const header = [
    'Date',
    'ID Number',
    'Full Name',
    'Type',
    'Department / Class',
    'Clock In',
    'Clock Out',
    'Status',
    'Late (min)',
    'Early (min)',
    'Duration',
    'Source',
  ];
  const escape = (val: string | number | null | undefined) => {
    const s = String(val ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map((r) =>
    [
      r.date,
      r.personCode,
      r.fullName,
      r.personType,
      r.departmentName ?? r.classOrGrade ?? '',
      formatTimeShort(r.clockInAt),
      formatTimeShort(r.clockOutAt),
      r.status,
      r.lateMinutes,
      r.earlyMinutes,
      formatDuration(r.workMinutes),
      r.source,
    ]
      .map(escape)
      .join(','),
  );
  const csv = [header.join(','), ...body].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${filename}.csv`);
}

export function exportAttendanceExcel(rows: AttendanceRecord[], filename: string) {
  const data = rows.map((r) => ({
    Date: r.date,
    'ID Number': r.personCode,
    'Full Name': r.fullName,
    Type: r.personType === 'student' ? 'Student' : 'Employee',
    'Department / Class': r.departmentName ?? r.classOrGrade ?? '',
    'Clock In': formatTimeShort(r.clockInAt),
    'Clock Out': formatTimeShort(r.clockOutAt),
    Status: r.status.replace('_', ' '),
    'Late (min)': r.lateMinutes,
    'Early (min)': r.earlyMinutes,
    Duration: formatDuration(r.workMinutes),
    Source: r.source.replace('_', ' '),
    Notes: r.notes ?? '',
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export async function exportAttendancePDF(
  rows: AttendanceRecord[],
  org: Organization | null,
  title: string,
  subtitle: string,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const samsIcon = await loadImageAsDataUrl('/brand/sams-app-icon.png', 120, 120, { transparent: false });
  const orgLogo = org?.logoUrl ? await loadImageAsDataUrl(org.logoUrl, 120, 120, { transparent: true }) : null;

  // Midnight Navy header band with Electric Blue accent bar
  doc.setFillColor('#101828');
  doc.rect(0, 0, pageW, 74, 'F');
  doc.setFillColor('#356DF3');
  doc.rect(0, 74, pageW, 4, 'F');

  if (samsIcon) {
    doc.addImage(samsIcon, 'JPEG', 34, 14, 46, 46);
  }
  doc.setTextColor('#FFFFFF');
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(org?.name || 'Smart Attendance Management System', 92, 32);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor('#22C7E8');
  doc.text(`SAMS · ${title}  ·  ${subtitle}`, 92, 50);

  if (orgLogo) {
    doc.setFillColor('#FFFFFF');
    doc.roundedRect(pageW - 84, 15, 48, 44, 6, 6, 'F');
    doc.addImage(orgLogo, 'PNG', pageW - 80, 19, 40, 36);
  }

  doc.setTextColor('#334155');
  doc.setFontSize(8.5);
  doc.text(
    `Generated: ${new Date().toLocaleString()}   |   Total Records: ${rows.length}   |   Official SAMS Attendance Report`,
    36,
    95,
  );

  autoTable(doc, {
    startY: 106,
    head: [['Date', 'ID Number', 'Full Name', 'Dept / Class', 'Clock In', 'Clock Out', 'Status', 'Late', 'Duration']],
    body: rows.map((r) => [
      r.date,
      r.personCode,
      r.fullName,
      r.departmentName ?? r.classOrGrade ?? '—',
      formatTimeShort(r.clockInAt),
      formatTimeShort(r.clockOutAt),
      r.status.replace('_', ' ').toUpperCase(),
      r.lateMinutes > 0 ? `+${r.lateMinutes}m` : '—',
      formatDuration(r.workMinutes),
    ]),
    styles: { fontSize: 8.5, cellPadding: 5, textColor: '#101828' },
    headStyles: { fillColor: '#101828', textColor: '#FFFFFF', fontStyle: 'bold' },
    alternateRowStyles: { fillColor: '#F5F7FB' },
    margin: { left: 36, right: 36, bottom: 40 },
    didDrawPage: (data) => {
      doc.setDrawColor('#CBD5E1');
      doc.line(36, pageH - 28, pageW - 36, pageH - 28);
      doc.setFontSize(7.5);
      doc.setTextColor('#64748B');
      doc.text(
        'SAMS – SMART ATTENDANCE MANAGEMENT SYSTEM   |   SECURE ACCESS. SMART ATTENDANCE. COMPLETE CONTROL.',
        36,
        pageH - 15,
      );
      doc.text(`Page ${data.pageNumber}`, pageW - 68, pageH - 15);
    },
  });

  doc.save(`${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
}

function shadeHexPdf(hex: string, factor: number): string {
  const clean = (hex || '#0B3B8C').replace('#', '');
  if (clean.length !== 6) return '#1D4ED8';
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function parseValuesList(raw?: string | null): string[] {
  return (raw || 'Trust · Integrity · Care · Excellence')
    .split(/[·,|/]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
}

async function loadImageAsDataUrl(
  src: string,
  targetW: number,
  targetH: number,
  opts?: { circle?: boolean; transparent?: boolean },
): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        if (opts?.circle) {
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.save();
          ctx.beginPath();
          ctx.arc(targetW / 2, targetH / 2, Math.min(targetW, targetH) / 2, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
        } else if (!opts?.transparent) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
        } else {
          ctx.clearRect(0, 0, targetW, targetH);
        }

        if (opts?.transparent) {
          // Contain fit for logos/signatures
          const scale = Math.min(targetW / img.width, targetH / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          ctx.drawImage(img, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
        } else {
          // Cover fit centered on upper-middle face area
          const scale = Math.max(targetW / img.width, targetH / img.height);
          const sw = targetW / scale;
          const sh = targetH / scale;
          const sx = (img.width - sw) / 2;
          const sy = Math.max(0, (img.height - sh) * 0.25);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        }

        if (opts?.circle) ctx.restore();
        resolve(canvas.toDataURL(opts?.circle || opts?.transparent ? 'image/png' : 'image/jpeg', 0.92));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function generateBarcodeDataUrl(value: string): Promise<string | null> {
  try {
    const { default: JsBarcode } = await import('jsbarcode');
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, value, {
      format: 'CODE128',
      width: 2,
      height: 40,
      displayValue: true,
      fontSize: 11,
      margin: 3,
      background: '#FFFFFF',
      lineColor: '#101828',
    });
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function exportIdCardsPDF(
  peopleList: Person[],
  org: Organization,
  options?: {
    includeBacks?: boolean;
    template?: 'split-wave' | 'centered-crest' | 'minimal-wave';
    showQr?: boolean;
    showBarcode?: boolean;
    showValues?: boolean;
    secondaryColor?: string;
    accentTextColor?: string;
    cardBgColor?: string;
  },
) {
  const includeBacks = options?.includeBacks ?? true;
  const rawTpl = options?.template ?? org.idCardTemplate;
  const template: 'split-wave' | 'centered-crest' | 'minimal-wave' =
    rawTpl === 'centered-crest' || rawTpl === 'vertical-badge'
      ? 'centered-crest'
      : rawTpl === 'minimal-wave' || rawTpl === 'modern-clean'
        ? 'minimal-wave'
        : 'split-wave';
  const showQr = options?.showQr ?? true;
  const showBarcode = options?.showBarcode ?? true;
  const showValues = options?.showValues ?? true;

  // A4 landscape fits 4 vertical CR80 cards (54mm x 85.6mm) x 2 rows = 8 cards per sheet
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const cardW = 54;
  const cardH = 85.6;
  const cols = 4;
  const gapX = 11;
  const gapY = 12;
  const marginX = (297 - (cols * cardW + (cols - 1) * gapX)) / 2;
  const marginY = (210 - (2 * cardH + gapY)) / 2;

  const accent = org.primaryColor || '#0B3B8C';
  const darkWave = shadeHexPdf(accent, 0.78);
  const lightWave =
    options?.secondaryColor && /^#[0-9a-fA-F]{6}$/.test(options.secondaryColor)
      ? options.secondaryColor
      : accent.toLowerCase() === '#101828'
        ? '#2563EB'
        : shadeHexPdf(accent, 1.38);
  const accentText =
    options?.accentTextColor && /^#[0-9a-fA-F]{6}$/.test(options.accentTextColor)
      ? options.accentTextColor
      : '#7DD3FC';
  const cardBg =
    options?.cardBgColor && /^#[0-9a-fA-F]{6}$/.test(options.cardBgColor)
      ? options.cardBgColor
      : '#FFFFFF';
  const coreValues = parseValuesList(org.coreValues);
  const mission =
    org.missionStatement || 'Delivering excellence through integrity, accountability, and presence.';

  const logoDataUrl = org.logoUrl ? await loadImageAsDataUrl(org.logoUrl, 160, 160, { transparent: true }) : null;
  const samsBadgeUrl = await loadImageAsDataUrl('/brand/sams-app-icon.png', 72, 72, { transparent: false });
  const sigDataUrl = org.authorizedSignatureUrl
    ? await loadImageAsDataUrl(org.authorizedSignatureUrl, 240, 80, { transparent: true })
    : null;

  const drawLanyardSlot = (x: number, y: number) => {
    doc.setFillColor('#E2E8F0');
    doc.setDrawColor('#CBD5E1');
    doc.roundedRect(x + cardW / 2 - 6, y + 3, 12, 2.6, 1.3, 1.3, 'FD');
  };

  const drawWaveBandPolygon = (x: number, y: number, h: number, color: string, points: Array<[number, number]>) => {
    doc.setFillColor(color);
    doc.lines(
      points.slice(1).map(([px, py], i) => [px - points[i][0], py - points[i][1]]),
      x + points[0][0],
      y + points[0][1],
      [1, 1],
      'F',
      true,
    );
    void h;
  };

  const drawSplitWaveFront = async (person: Person, x: number, y: number) => {
    doc.setDrawColor('#CBD5E1');
    doc.setFillColor(cardBg);
    doc.roundedRect(x, y, cardW, cardH, 3.2, 3.2, 'FD');

    // Photo on right side
    const photoUrl = person.photoUrl ? await loadImageAsDataUrl(person.photoUrl, 220, 290) : null;
    if (photoUrl) {
      doc.addImage(photoUrl, 'JPEG', x + 24, y + 10, 27.5, 36);
    } else {
      doc.setFillColor('#E2E8F0');
      doc.roundedRect(x + 24, y + 10, 27.5, 36, 2, 2, 'F');
      doc.setTextColor('#101828');
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text(person.fullName.slice(0, 2).toUpperCase(), x + 37.7, y + 29, { align: 'center' });
    }

    // Left org logo & name
    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', x + 6.5, y + 12, 11, 11);
    } else {
      doc.setDrawColor(darkWave);
      doc.circle(x + 12, y + 17.5, 5, 'S');
      doc.setTextColor(darkWave);
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'bold');
      doc.text(org.code.slice(0, 3), x + 12, y + 18.6, { align: 'center' });
    }
    doc.setTextColor(darkWave);
    doc.setFontSize(6.2);
    doc.setFont('helvetica', 'bold');
    doc.text(org.name.toUpperCase().slice(0, 20), x + 12, y + 27, { align: 'center', maxWidth: 20 });
    if (org.tagline) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(4.6);
      doc.setTextColor('#475569');
      doc.text(`"${org.tagline.slice(0, 28)}"`, x + 12, y + 32.5, { align: 'center', maxWidth: 20 });
    }

    // Lower curved blue accent + dark navy body
    drawWaveBandPolygon(x, y, cardH, lightWave, [
      [0, 39],
      [14, 44],
      [30, 42],
      [46, 44],
      [cardW, 47],
      [cardW, cardH - 3.2],
      [0, cardH - 3.2],
    ]);
    drawWaveBandPolygon(x, y, cardH, darkWave, [
      [0, 42],
      [16, 47],
      [34, 45],
      [cardW, 50],
      [cardW, cardH - 3.2],
      [0, cardH - 3.2],
    ]);
    doc.setFillColor(darkWave);
    doc.roundedRect(x, y + cardH - 8, cardW, 8, 3.2, 3.2, 'F');
    doc.rect(x, y + 49, cardW, cardH - 54, 'F');

    doc.setTextColor('#FFFFFF');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(person.fullName.toUpperCase().slice(0, 22), x + cardW / 2, y + 55.5, { align: 'center' });

    doc.setTextColor(accentText);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    const sub =
      person.personType === 'student'
        ? person.classOrGrade || person.departmentName || 'Student'
        : person.jobTitle || person.departmentName || 'Staff Member';
    doc.text(sub.slice(0, 28), x + cardW / 2, y + 59.8, { align: 'center' });

    doc.setTextColor('#E2E8F0');
    doc.setFontSize(5.7);
    doc.text('ID NO:', x + 6, y + 66);
    doc.setFont('courier', 'bold');
    doc.text(person.personCode, x + 20, y + 66);
    doc.setFont('helvetica', 'normal');
    doc.text('Dept:', x + 6, y + 70.5);
    doc.text((person.departmentName || person.classOrGrade || 'General').slice(0, 20), x + 20, y + 70.5);
    doc.text('Joined:', x + 6, y + 75);
    doc.text(person.enrolledDate, x + 20, y + 75);

    if (showValues && coreValues.length > 0) {
      doc.setDrawColor('#335588');
      doc.line(x + 4, y + 78.5, x + cardW - 4, y + 78.5);
      doc.setTextColor('#FFFFFF');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.6);
      doc.text(coreValues.slice(0, 3).join('  ·  ').toUpperCase(), x + cardW / 2, y + 82.2, { align: 'center' });
    }

    drawLanyardSlot(x, y);
  };

  const drawSplitWaveBack = async (person: Person, x: number, y: number) => {
    doc.setDrawColor('#CBD5E1');
    doc.setFillColor(cardBg);
    doc.roundedRect(x, y, cardW, cardH, 3.2, 3.2, 'FD');

    // Top left curve
    drawWaveBandPolygon(x, y, cardH, lightWave, [
      [0, 3.2],
      [22, 0],
      [14, 12],
      [0, 24],
    ]);
    drawWaveBandPolygon(x, y, cardH, darkWave, [
      [0, 3.2],
      [15, 0],
      [10, 9],
      [0, 18],
    ]);
    drawLanyardSlot(x, y);

    doc.setTextColor(darkWave);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.text(org.name.toUpperCase().slice(0, 24), x + cardW / 2, y + 13.5, { align: 'center' });
    if (org.tagline) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(4.8);
      doc.setTextColor('#475569');
      doc.text(`"${org.tagline.slice(0, 30)}"`, x + cardW / 2, y + 17.2, { align: 'center' });
    }

    // Holder signature line
    doc.setTextColor('#334155');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.text(person.personType === 'student' ? 'Student Signature' : 'Employee Signature', x + cardW / 2, y + 24, {
      align: 'center',
    });
    doc.setDrawColor('#334155');
    doc.line(x + 9, y + 30.5, x + cardW - 9, y + 30.5);

    // Emergency Contact
    doc.setFontSize(5.6);
    doc.text('Emergency Contact', x + cardW / 2, y + 36, { align: 'center' });
    doc.setFont('courier', 'bold');
    doc.setFontSize(5.8);
    doc.text(
      (person.emergencyContact || person.guardianPhone || org.phone || '—').slice(0, 24),
      x + cardW / 2,
      y + 40.5,
      { align: 'center' },
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.3);
    doc.text(
      (person.personType === 'student'
        ? person.guardianName || 'Parent / Guardian'
        : person.supervisorName || 'Administration'
      ).slice(0, 28),
      x + cardW / 2,
      y + 44.5,
      { align: 'center' },
    );

    if (showQr) {
      const qrDataUrl = await QRCode.toDataURL(person.qrToken, {
        margin: 1,
        width: 180,
        color: { dark: '#101828', light: '#FFFFFF' },
      });
      doc.setDrawColor('#CBD5E1');
      doc.roundedRect(x + 16, y + 48.5, 22, 22, 2, 2, 'S');
      doc.addImage(qrDataUrl, 'PNG', x + 17.5, y + 50, 19, 19);
    }

    // Bottom wave notice
    drawWaveBandPolygon(x, y, cardH, lightWave, [
      [0, 74],
      [20, 77],
      [cardW, 71],
      [cardW, cardH - 3.2],
      [0, cardH - 3.2],
    ]);
    doc.setFillColor(darkWave);
    doc.roundedRect(x, y + 74, cardW, cardH - 74, 3.2, 3.2, 'F');
    doc.rect(x, y + 74, cardW, 4, 'F');

    doc.setTextColor('#FFFFFF');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.7);
    doc.text(`Property of ${org.name.toUpperCase().slice(0, 26)}`, x + cardW / 2, y + 78.6, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.3);
    doc.text(
      `If found return to: ${(org.address || org.phone || 'Administration').slice(0, 32)}`,
      x + cardW / 2,
      y + 81.2,
      { align: 'center' },
    );
    if (samsBadgeUrl) {
      doc.addImage(samsBadgeUrl, 'JPEG', x + cardW - 6.5, y + 78, 4.2, 4.2);
    }
    doc.setFontSize(3.4);
    doc.setTextColor('#7DD3FC');
    doc.text('VERIFIED BY SAMS', x + cardW / 2, y + 84.1, { align: 'center' });
  };

  const drawCenteredCrestFront = async (person: Person, x: number, y: number) => {
    doc.setDrawColor('#CBD5E1');
    doc.setFillColor(cardBg);
    doc.roundedRect(x, y, cardW, cardH, 3.2, 3.2, 'FD');

    drawWaveBandPolygon(x, y, cardH, lightWave, [
      [0, 3.2],
      [24, 0],
      [12, 10],
      [0, 19],
    ]);
    drawWaveBandPolygon(x, y, cardH, darkWave, [
      [0, 3.2],
      [17, 0],
      [8, 7],
      [0, 14],
    ]);
    drawLanyardSlot(x, y);

    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', x + cardW / 2 - 6, y + 9, 12, 12);
    }
    doc.setTextColor(darkWave);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text(org.name.toUpperCase().slice(0, 24), x + cardW / 2, y + 24.5, { align: 'center' });
    if (org.tagline) {
      doc.setTextColor(accent);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.6);
      doc.text(org.tagline.slice(0, 32), x + cardW / 2, y + 27.8, { align: 'center' });
    }

    // Subtle horizontal line behind circular photo
    doc.setDrawColor('#CBD5E1');
    doc.line(x + 4, y + 40.5, x + cardW - 4, y + 40.5);

    const circlePhoto = person.photoUrl ? await loadImageAsDataUrl(person.photoUrl, 220, 220, { circle: true }) : null;
    if (circlePhoto) {
      doc.addImage(circlePhoto, 'PNG', x + cardW / 2 - 11.5, y + 29.5, 23, 23);
    } else {
      doc.setFillColor('#E2E8F0');
      doc.circle(x + cardW / 2, y + 41, 11.5, 'F');
      doc.setTextColor(darkWave);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(person.fullName.slice(0, 2).toUpperCase(), x + cardW / 2, y + 43, { align: 'center' });
    }

    doc.setTextColor(darkWave);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(person.fullName.toUpperCase().slice(0, 22), x + cardW / 2, y + 57.5, { align: 'center' });
    doc.setTextColor('#475569');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.7);
    doc.text(
      (person.personType === 'student' ? person.classOrGrade || 'Student' : person.jobTitle || 'Staff').toUpperCase().slice(0, 26),
      x + cardW / 2,
      y + 61,
      { align: 'center' },
    );

    doc.setDrawColor('#E2E8F0');
    doc.line(x + 7, y + 63, x + cardW - 7, y + 63);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor('#475569');
    doc.text('ID No.', x + 8, y + 67);
    doc.setFont('courier', 'bold');
    doc.setTextColor('#101828');
    doc.text(`: ${person.personCode}`, x + 19, y + 67);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor('#475569');
    doc.text('Dept.', x + 8, y + 70.8);
    doc.setTextColor('#101828');
    doc.text(`: ${(person.departmentName || person.classOrGrade || 'General').slice(0, 20)}`, x + 19, y + 70.8);

    // Authorized signature
    if (sigDataUrl) {
      doc.addImage(sigDataUrl, 'PNG', x + cardW / 2 - 11, y + 72.2, 22, 6);
    }
    doc.setDrawColor('#94A3B8');
    doc.line(x + 15, y + 78.6, x + cardW - 15, y + 78.6);
    doc.setFontSize(4.4);
    doc.setTextColor('#64748B');
    doc.text('Authorized Signature', x + cardW / 2, y + 81.2, { align: 'center' });

    doc.setFillColor(darkWave);
    doc.roundedRect(x, y + cardH - 3.6, cardW, 3.6, 2, 2, 'F');
  };

  const drawCenteredCrestBack = async (person: Person, x: number, y: number) => {
    doc.setDrawColor('#CBD5E1');
    doc.setFillColor(cardBg);
    doc.roundedRect(x, y, cardW, cardH, 3.2, 3.2, 'FD');
    drawLanyardSlot(x, y);

    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', x + cardW / 2 - 5.5, y + 9, 11, 11);
    }

    doc.setFillColor(lightWave);
    doc.roundedRect(x + cardW / 2 - 13, y + 23, 26, 5.2, 2.5, 2.5, 'F');
    doc.setTextColor('#FFFFFF');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.7);
    doc.text('Our Mission', x + cardW / 2, y + 26.6, { align: 'center' });

    doc.setTextColor('#334155');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.2);
    doc.text(mission.slice(0, 115), x + cardW / 2, y + 32, { align: 'center', maxWidth: 44 });

    if (showValues && coreValues.length > 0) {
      const count = Math.min(4, coreValues.length);
      const step = 44 / count;
      for (let i = 0; i < count; i++) {
        const cx = x + 5 + step * i + step / 2;
        doc.setFillColor(darkWave);
        doc.circle(cx, y + 44, 2.5, 'F');
        doc.setTextColor('#334155');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.2);
        doc.text(coreValues[i].slice(0, 10), cx, y + 49, { align: 'center' });
      }
    }

    if (showQr) {
      const qrDataUrl = await QRCode.toDataURL(person.qrToken, {
        margin: 1,
        width: 140,
        color: { dark: '#101828', light: '#FFFFFF' },
      });
      doc.addImage(qrDataUrl, 'PNG', x + 7, y + 52.5, 13, 13);
    }
    if (showBarcode) {
      const bcUrl = await generateBarcodeDataUrl(person.personCode);
      if (bcUrl) {
        doc.addImage(bcUrl, 'PNG', x + 22, y + 54, 25, 10);
      }
    }

    // Bottom contact block
    doc.setFillColor(lightWave);
    doc.rect(x, y + 67.5, cardW, 2.5, 'F');
    doc.setFillColor(darkWave);
    doc.roundedRect(x, y + 69, cardW, cardH - 69, 3.2, 3.2, 'F');
    doc.rect(x, y + 69, cardW, 4, 'F');

    doc.setTextColor('#FFFFFF');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.7);
    doc.text(`Tel: ${org.phone || '—'}`, x + 5, y + 73);
    doc.text(`Email: ${(org.email || '—').slice(0, 30)}`, x + 5, y + 76.5);
    doc.text(`Web: ${(org.website || '—').slice(0, 30)}`, x + 5, y + 80);
    doc.text(`Addr: ${(org.address || org.name).slice(0, 32)}`, x + 5, y + 82.2);
    if (samsBadgeUrl) {
      doc.addImage(samsBadgeUrl, 'JPEG', x + cardW - 7, y + 78.2, 4.6, 4.6);
    }
    doc.setFontSize(3.3);
    doc.setTextColor('#22C7E8');
    doc.text('SAMS VERIFIED ID', x + 5, y + 84.5);
  };

  const drawMinimalWaveFront = async (person: Person, x: number, y: number) => {
    doc.setDrawColor('#CBD5E1');
    doc.setFillColor(cardBg);
    doc.roundedRect(x, y, cardW, cardH, 3.2, 3.2, 'FD');

    doc.setFillColor(darkWave);
    doc.roundedRect(x, y, cardW, 7, 3.2, 3.2, 'F');
    doc.rect(x, y + 4, cardW, 3.5, 'F');
    drawLanyardSlot(x, y);

    if (logoDataUrl) doc.addImage(logoDataUrl, 'PNG', x + 8, y + 10, 8.5, 8.5);
    doc.setTextColor(darkWave);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.text(org.name.slice(0, 22), x + (logoDataUrl ? 18 : 8), y + 14.5);
    doc.setFontSize(4.6);
    doc.setTextColor('#64748B');
    doc.text(person.personType === 'student' ? 'STUDENT BADGE' : 'STAFF BADGE', x + (logoDataUrl ? 18 : 8), y + 18);

    const photoUrl = person.photoUrl ? await loadImageAsDataUrl(person.photoUrl, 200, 200) : null;
    if (photoUrl) {
      doc.addImage(photoUrl, 'JPEG', x + cardW / 2 - 12, y + 22, 24, 24);
    }

    doc.setTextColor('#101828');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(person.fullName.slice(0, 22), x + cardW / 2, y + 51.5, { align: 'center' });
    doc.setTextColor('#475569');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.7);
    doc.text((person.departmentName || person.classOrGrade || org.type).slice(0, 26), x + cardW / 2, y + 55.2, {
      align: 'center',
    });
    doc.setFont('courier', 'bold');
    doc.setTextColor(accent);
    doc.setFontSize(6.5);
    doc.text(person.personCode, x + cardW / 2, y + 59.5, { align: 'center' });

    if (showQr) {
      const qrDataUrl = await QRCode.toDataURL(person.qrToken, { margin: 1, width: 140 });
      doc.addImage(qrDataUrl, 'PNG', x + cardW / 2 - 9, y + 62, 18, 18);
    }

    doc.setFillColor(darkWave);
    doc.roundedRect(x, y + cardH - 3.5, cardW, 3.5, 2, 2, 'F');
  };

  for (let i = 0; i < peopleList.length; i += 8) {
    const chunk = peopleList.slice(i, i + 8);
    if (i > 0) doc.addPage();
    for (let slot = 0; slot < chunk.length; slot++) {
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const px = marginX + col * (cardW + gapX);
      const py = marginY + row * (cardH + gapY);
      if (template === 'split-wave') await drawSplitWaveFront(chunk[slot], px, py);
      else if (template === 'centered-crest') await drawCenteredCrestFront(chunk[slot], px, py);
      else await drawMinimalWaveFront(chunk[slot], px, py);
    }
    if (includeBacks) {
      doc.addPage();
      for (let slot = 0; slot < chunk.length; slot++) {
        // Mirror columns horizontally for duplex printing alignment!
        const col = cols - 1 - (slot % cols);
        const row = Math.floor(slot / cols);
        const px = marginX + col * (cardW + gapX);
        const py = marginY + row * (cardH + gapY);
        if (template === 'split-wave') await drawSplitWaveBack(chunk[slot], px, py);
        else await drawCenteredCrestBack(chunk[slot], px, py);
      }
    }
  }

  const label = peopleList.length === 1 ? peopleList[0].personCode : `${org.code}-${template}-id-cards`;
  doc.save(`${label}.pdf`);
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseBulkUploadFile(file: File): Promise<Array<Record<string, string>>> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  return json.map((row) => {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      clean[k.trim().toLowerCase()] = String(v ?? '').trim();
    }
    return clean;
  });
}

export function downloadBulkTemplateCSV() {
  const header = [
    'person_type',
    'full_name',
    'gender',
    'date_of_birth',
    'department_name',
    'class_or_grade',
    'job_title',
    'guardian_name',
    'guardian_phone',
    'emergency_contact',
    'phone',
    'email',
  ];
  const sample = [
    'student,Olivia Carter,Female,2009-03-11,Grade 12 — Sciences,Grade 12A,,Robert Carter,+44 7700 900777,+44 7700 900778,,',
    'employee,Marcus Lee,Male,,Computer Science Dept,,Systems Technician,,,,+44 7700 800444,m.lee@greenfield.edu',
  ];
  const csv = [header.join(','), ...sample].join('\n');
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), 'sams-bulk-upload-template.csv');
}
