import { saveBlob } from './saveFile';

/**
 * Generates an official, high-fidelity payslip PDF matching the reference branding header & footer.
 * The jsPDF engine (~150 KB) is imported on demand so it never ships in the initial bundle —
 * callers should `await` this function.
 */
export async function generateOfficialPayslipPDF({ employee, payslip, monthYear }) {
  const emp = employee || {};
  const p = payslip || emp.payslip;
  if (!p) return;

  // Lazy-load the PDF engine only when a payslip is actually exported.
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const targetMonth = monthYear || p.month_year || new Date().toISOString().slice(0, 7);
  const PDFConstructor = typeof jsPDF === 'function' ? jsPDF : (jsPDF.jsPDF || jsPDF.default);
  const doc = new PDFConstructor('p', 'mm', 'a4');
  const pageWidth = 210;
  const pageHeight = 297;

  // -------------------------------------------------------------
  // 1. HEADER RENDERING
  // -------------------------------------------------------------
  const renderHeader = () => {
    // Left: Logo
    try {
      doc.addImage('/logo.png', 'PNG', 16, 5, 19, 19); // circular logo, square
    } catch (e) {
      console.warn('Logo render warning:', e);
    }

    // Left: Company Branding
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(0, 48, 120); // Deep Blue
    doc.text("SHM", 38, 15);

    doc.setFontSize(14);
    doc.setTextColor(30, 41, 59);
    doc.text("TECHNOLOGIES LLP", 53, 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("— INNOVATING THE FUTURE —", 38, 20);

    // Right: SHM TECHNOLOGIES LLP Branding
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(0, 51, 153);
    doc.text("SHM TECHNOLOGIES LLP", pageWidth - 12, 11, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("LLP Identification Number", pageWidth - 12, 15.5, { align: 'right' });

    // Right: Pill Badge [ ADA-9244 ]
    const pillW = 32;
    const pillH = 5.5;
    const pillX = pageWidth - 12 - pillW;
    const pillY = 17.5;
    doc.setDrawColor(0, 51, 153);
    doc.setLineWidth(0.4);
    doc.roundedRect(pillX, pillY, pillW, pillH, 2.5, 2.5, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(0, 51, 153);
    doc.text("ADA-9244", pillX + pillW / 2, pillY + 3.8, { align: 'center' });

    // Full-Width Blue Accent Ribbon Bar
    doc.setFillColor(0, 72, 144);
    doc.rect(0, 26, pageWidth, 2.8, 'F');
  };

  // -------------------------------------------------------------
  // 2. FOOTER RENDERING (Reference-accurate SHM branding)
  // -------------------------------------------------------------
  const renderFooter = () => {
    const footerH = 18;
    const footerY = pageHeight - footerH; // 279mm

    const darkNavy = [0, 40, 105]; // Corporate Navy Blue
    const brightCyan = [0, 122, 220]; // Vibrant Cyan/Blue Wave
    const lightSky = [41, 182, 246]; // Light Sky Accent

    // 1. Base Navy Blue Footer Bar
    doc.setFillColor(darkNavy[0], darkNavy[1], darkNavy[2]);
    doc.rect(0, footerY, pageWidth, footerH, 'F');

    // 2. Upper-right dynamic curved design
    // Navy rising wave
    doc.moveTo(138, footerY);
    doc.curveTo(162, footerY, 182, 264, 210, 262);
    doc.lineTo(210, footerY);
    doc.lineTo(138, footerY);
    doc.fill();

    // Vibrant Cyan / Blue swoosh
    doc.setFillColor(brightCyan[0], brightCyan[1], brightCyan[2]);
    doc.moveTo(144, footerY + 1.5);
    doc.curveTo(168, footerY - 1, 186, 269, 206, 264.5);
    doc.curveTo(192, 271, 172, footerY + 1, 144, footerY + 1.5);
    doc.fill();

    // White highlight curve line
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.65);
    doc.moveTo(149, footerY + 0.8);
    doc.curveTo(170, footerY - 2.2, 189, 267.5, 204, 263.8);
    doc.stroke();

    // Secondary sky blue accent curve
    doc.setDrawColor(lightSky[0], lightSky[1], lightSky[2]);
    doc.setLineWidth(0.4);
    doc.moveTo(154, footerY + 2.2);
    doc.curveTo(174, footerY + 0.2, 192, 270.5, 207, 266.2);
    doc.stroke();

    // -------------------------------------------------------------
    // CONTACT ITEMS & CRISP VECTOR ICONS
    // -------------------------------------------------------------

    // --- 1. Location / Address (Left Section) ---
    const locX = 8.5;
    const locY = 286.2;
    // White pin head circle
    doc.setFillColor(255, 255, 255);
    doc.circle(locX, locY, 1.7, 'F');
    // White pin bottom pointer
    doc.triangle(locX - 1.4, locY + 0.6, locX + 1.4, locY + 0.6, locX, locY + 3.8, 'F');
    // Navy cutout hole in pin center
    doc.setFillColor(darkNavy[0], darkNavy[1], darkNavy[2]);
    doc.circle(locX, locY, 0.65, 'F');

    // 2-line Address Text
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);
    doc.text("Madhurawada,", 12.5, 286.5);
    doc.text("Visakhapatnam-530048", 12.5, 290.4);

    // Separator Line 1
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.25);
    doc.line(50.5, 283.5, 50.5, 293.5);

    // --- 2. Email (Middle-Left Section) ---
    const mailX = 54.5;
    const mailY = 286.4;
    const mailW = 5.0;
    const mailH = 3.6;
    // White envelope outline
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.35);
    doc.roundedRect(mailX, mailY, mailW, mailH, 0.4, 0.4, 'S');
    // Envelope top flap lines
    doc.line(mailX, mailY, mailX + mailW / 2, mailY + 2.0);
    doc.line(mailX + mailW, mailY, mailX + mailW / 2, mailY + 2.0);

    // Email Text
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text("info@shmtechnologies.com", 61.5, 289.2);

    // Separator Line 2
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.25);
    doc.line(104, 283.5, 104, 293.5);

    // --- 3. Website (Middle-Right Section) ---
    const globeX = 108.5;
    const globeY = 288.2;
    const globeR = 2.1;
    // Globe outer circle
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.35);
    doc.circle(globeX, globeY, globeR, 'S');
    // Equator line
    doc.line(globeX - globeR, globeY, globeX + globeR, globeY);
    // Meridian line
    doc.line(globeX, globeY - globeR, globeX, globeY + globeR);
    // Longitude ellipse
    doc.ellipse(globeX, globeY, globeR * 0.55, globeR, 'S');
    // Latitude arcs
    doc.line(globeX - 1.6, globeY - 1.0, globeX + 1.6, globeY - 1.0);
    doc.line(globeX - 1.6, globeY + 1.0, globeX + 1.6, globeY + 1.0);

    // Website Text
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text("www.shmtechnologies.com", 113, 289.2);

    // Separator Line 3
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.25);
    doc.line(157, 283.5, 157, 293.5);

    // --- 4. Phone (Right Section) ---
    const phoneCenterX = 163.5;
    const phoneCenterY = 288.2;
    const phoneBadgeR = 2.9;

    // Solid white circle badge
    doc.setFillColor(255, 255, 255);
    doc.circle(phoneCenterX, phoneCenterY, phoneBadgeR, 'F');

    // Navy blue phone handset inside badge
    doc.setFillColor(darkNavy[0], darkNavy[1], darkNavy[2]);
    const px = phoneCenterX;
    const py = phoneCenterY;
    doc.moveTo(px - 1.3, py + 1.2);
    doc.curveTo(px - 1.5, py + 0.3, px - 0.3, py - 1.3, px + 0.8, py - 1.4);
    doc.curveTo(px + 1.4, py - 1.4, px + 1.4, py - 0.7, px + 0.9, py - 0.6);
    doc.lineTo(px + 0.4, py - 0.7);
    doc.curveTo(px - 0.2, py - 0.1, px - 0.1, py + 0.2, px - 0.6, py + 0.6);
    doc.lineTo(px - 0.7, py + 1.0);
    doc.curveTo(px - 0.8, py + 1.4, px - 1.3, py + 1.4, px - 1.3, py + 1.2);
    doc.fill();

    doc.circle(px - 0.9, py + 0.9, 0.45, 'F');
    doc.circle(px + 0.9, py - 0.9, 0.45, 'F');

    // Phone Number Text (Bold)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text("89857 56795", 169, 289.4);
  };

  // -------------------------------------------------------------
  // 3. SUBTLE WATERMARK BEHIND CONTENT
  // -------------------------------------------------------------
  const renderWatermark = () => {
    try {
      if (typeof doc.GState === 'function') {
        doc.saveGraphicsState();
        doc.setGState(new doc.GState({ opacity: 0.05 }));
        doc.addImage('/logo.png', 'PNG', 55, 95, 100, 100);
        doc.restoreGraphicsState();
      }
    } catch (e) {
      console.warn('Watermark notice:', e);
    }
  };

  // Draw Initial Header & Watermark
  renderHeader();
  renderWatermark();

  // Document Title & Month Statement
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text("SALARY STATEMENT & PAYSLIP", 105, 36, { align: 'center' });

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Earnings Disbursement for Billing Cycle: ${targetMonth}`, 105, 41, { align: 'center' });

  // -------------------------------------------------------------
  // 4. EMPLOYEE & BANK INFO TABLE
  // -------------------------------------------------------------
  autoTable(doc, {
    startY: 46,
    margin: { left: 12, right: 12, top: 30, bottom: 28 },
    theme: 'grid',
    headStyles: { fillColor: [0, 72, 144], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    head: [['Employee Personnel Details', 'Disbursement Banking Information']],
    body: [
      [
        `Full Name: ${emp.full_name || 'Staff'}`,
        `Bank Account: ${emp.bank_account_no ? `•••• •••• ${emp.bank_account_no.slice(-4)}` : 'Verified on File'}`
      ],
      [
        `Employee ID: ${emp.employee_id || 'EMP-XXXX'}`,
        `IFSC Code: ${emp.ifsc_code || 'N/A'}`
      ],
      [
        `Designation: ${emp.designation || 'Specialist'}`,
        `Branch: ${emp.bank_branch || 'Visakhapatnam Main'}`
      ],
      [
        `Role: ${emp.role || 'Staff'}`,
        `Attendance: ${p.present_days ?? '-'} Days Present / ${p.working_days ?? '-'} Working Days`
      ]
    ]
  });

  // -------------------------------------------------------------
  // 5. EARNINGS & DEDUCTIONS BREAKDOWN TABLE
  // -------------------------------------------------------------
  // mysql2 returns JSON columns already parsed (array/object); older rows may still be JSON strings
  const customItems = (() => {
    if (Array.isArray(p.custom_components)) return p.custom_components;
    if (Array.isArray(p.custom_breakdown)) return p.custom_breakdown;
    if (typeof p.custom_breakdown === 'string') {
      try {
        const parsed = JSON.parse(p.custom_breakdown || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  })();

  const earningsRows = [
    ['Basic Pay', `INR ${Number(p.basic_pay || 0).toLocaleString('en-IN')}`],
    ['House Rent Allowance (HRA)', `INR ${Number(p.hra || 0).toLocaleString('en-IN')}`],
    ['Other Standard Allowances', `INR ${Number(p.other_allowances || 0).toLocaleString('en-IN')}`]
  ];

  const deductionRows = [
    ['Provident Fund (PF)', `INR ${Number(p.pf || 0).toLocaleString('en-IN')}`]
  ]; // Professional Tax and other statutory deductions come through customItems with their real values

  customItems.forEach(c => {
    if (c.type === 'allowance') {
      earningsRows.push([c.name, `INR ${Number(c.amount || 0).toLocaleString('en-IN')}`]);
    } else {
      deductionRows.push([c.name, `INR ${Number(c.amount || 0).toLocaleString('en-IN')}`]);
    }
  });

  const maxRows = Math.max(earningsRows.length, deductionRows.length);
  const combinedBody = [];
  for (let i = 0; i < maxRows; i++) {
    const earn = earningsRows[i] || ['', ''];
    const ded = deductionRows[i] || ['', ''];
    combinedBody.push([earn[0], earn[1], ded[0], ded[1]]);
  }

  combinedBody.push([
    'Gross Earnings (A)',
    `INR ${Number(p.gross_salary || 0).toLocaleString('en-IN')}`,
    'Total Deductions (B)',
    `INR ${Number(p.total_deductions || 0).toLocaleString('en-IN')}`
  ]);

  const lastY = doc.lastAutoTable.finalY + 6;
  autoTable(doc, {
    startY: lastY,
    margin: { left: 12, right: 12, top: 30, bottom: 28 },
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    head: [['Earnings Head', 'Amount', 'Deductions Head', 'Amount']],
    body: combinedBody
  });

  // -------------------------------------------------------------
  // 6. NET PAYABLE CALLOUT BOX
  // -------------------------------------------------------------
  let finalTableY = doc.lastAutoTable.finalY + 8;
  if (finalTableY + 34 > 260) {
    doc.addPage();
    renderHeader();
    finalTableY = 36;
  }

  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(186, 230, 253);
  doc.setLineWidth(0.4);
  doc.roundedRect(14, finalTableY, 182, 18, 3, 3, 'FD');

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(3, 105, 161);
  doc.text("NET TAKE-HOME SALARY PAYABLE:", 22, finalTableY + 11.5);

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(5, 150, 105);
  doc.text(`INR ${Number(p.net_salary || 0).toLocaleString('en-IN')}`, 115, finalTableY + 11.5);

  // Disclaimer / Note
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184);
  doc.text("This is a computer-generated salary statement and does not require a physical signature.", 105, finalTableY + 26, { align: 'center' });

  // Draw footer on all pages
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    renderFooter();
  }

  // Save PDF (doc.save() uses a blob link the mobile app's WebView ignores; saveBlob handles both)
  await saveBlob(doc.output('blob'), `Payslip_${emp.employee_id || 'EMP'}_${targetMonth}.pdf`);
}
