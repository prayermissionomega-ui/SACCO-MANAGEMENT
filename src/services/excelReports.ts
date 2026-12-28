import type ExcelJS from 'exceljs';

async function loadExcelJS(): Promise<typeof ExcelJS> {
  const mod = await import('exceljs');
  return (mod.default ?? mod) as typeof ExcelJS;
}
import type {
  Member,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  WeeklySession,
} from '../types/sacco.ts';
import { sumUgx } from '../utils/ugx.ts';

function downloadWorkbookBuffer(buffer: ExcelJS.Buffer, filename: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function safeSheetName(raw: string): string {
  return raw.replace(/[*?:\\/[\]]/g, '').trim().slice(0, 31) || 'Sheet';
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  row.alignment = { vertical: 'middle' };
}

export async function generateWeeklyExcelReport(params: {
  saccoName: string;
  group: SavingsGroup;
  session: WeeklySession;
  members: Member[];
  categories: SavingsCategory[];
  transactions: SavingsTransaction[];
}): Promise<{ fileName: string; totalUgx: number; paidCount: number; unpaidCount: number }> {
  const { saccoName, group, session, members, categories, transactions } = params;
  const Excel = await loadExcelJS();
  const workbook = new Excel.Workbook();
  workbook.creator = saccoName;
  workbook.created = new Date();

  const applicableCats = categories.filter(
    (c) => c.scope === 'sacco_wide' || c.groupId === group.id
  );

  // Eligible members: active members in group + any member who transacted in this session
  const txMemberIds = new Set(transactions.map((t) => t.memberId));
  const eligibleMembers = members.filter(
    (m) =>
      (m.currentGroupId === group.id && m.status === 'active') ||
      txMemberIds.has(m.id)
  );

  const memberRows = eligibleMembers.map((m) => {
    const mTxs = transactions.filter((t) => t.memberId === m.id);
    const byCat: Record<string, number> = {};
    for (const cat of applicableCats) {
      byCat[cat.id] = sumUgx(
        mTxs.filter((t) => t.categoryId === cat.id).map((t) => t.amountUgx)
      );
    }
    const total = sumUgx(Object.values(byCat));
    return { member: m, byCat, total, paid: total > 0 };
  });

  // Sort: Paid members first, Unpaid members at the bottom
  memberRows.sort((a, b) => {
    if (a.paid !== b.paid) return a.paid ? -1 : 1;
    return a.member.fullName.localeCompare(b.member.fullName);
  });

  const paidCount = memberRows.filter((r) => r.paid).length;
  const unpaidCount = memberRows.length - paidCount;
  const categoryTotals: Record<string, number> = {};
  for (const cat of applicableCats) {
    categoryTotals[cat.id] = sumUgx(memberRows.map((r) => r.byCat[cat.id] || 0));
  }
  const grandTotal = sumUgx(Object.values(categoryTotals));

  // Main Worksheet
  const mainSheet = workbook.addWorksheet('Weekly Summary');
  mainSheet.addRow([saccoName]);
  mainSheet.getRow(1).font = { bold: true, size: 14 };
  mainSheet.addRow([`Weekly Group Savings Report — ${group.name}`]);
  mainSheet.getRow(2).font = { bold: true, size: 12 };
  mainSheet.addRow([]);

  mainSheet.addRow(['Group ID', group.groupCode, 'Group Name', group.name]);
  mainSheet.addRow(['Financial Year', session.year, 'Week Number', session.weekNumber]);
  mainSheet.addRow(['Recording Date', session.recordingDate, 'Status', session.status.toUpperCase()]);
  mainSheet.addRow(['Eligible Members', memberRows.length, 'Paid Members', paidCount, 'Unpaid Members', unpaidCount]);
  mainSheet.addRow(['Overall Group Savings Total (UGX)', grandTotal]);
  mainSheet.addRow([]);

  const tableHeader = [
    'Member ID',
    'Member Name',
    'Status',
    ...applicableCats.map((c) => `${c.name} (UGX)`),
    'Total Contribution (UGX)',
  ];
  const headerRow = mainSheet.addRow(tableHeader);
  styleHeaderRow(headerRow);

  for (const row of memberRows) {
    const r = mainSheet.addRow([
      row.member.memberCode,
      row.member.fullName,
      row.paid ? 'PAID' : 'UNPAID',
      ...applicableCats.map((c) => row.byCat[c.id] || 0),
      row.total,
    ]);
    for (let col = 4; col <= 4 + applicableCats.length; col++) {
      r.getCell(col).numFmt = '#,##0';
    }
  }

  const totalRow = mainSheet.addRow([
    'TOTAL',
    `${memberRows.length} Members`,
    `${paidCount} Paid / ${unpaidCount} Unpaid`,
    ...applicableCats.map((c) => categoryTotals[c.id] || 0),
    grandTotal,
  ]);
  totalRow.font = { bold: true };
  for (let col = 4; col <= 4 + applicableCats.length; col++) {
    totalRow.getCell(col).numFmt = '#,##0';
  }

  mainSheet.addRow([]);
  mainSheet.addRow([
    'Chairperson Full Name:',
    group.chairpersonName,
    'Digital Sign-Off:',
    session.chairpersonSignedName
      ? `${session.chairpersonSignedName} (${session.chairpersonSignedAt?.slice(0, 10) || ''})`
      : 'Pending',
  ]);
  mainSheet.addRow(['Chairperson Signature:', '_______________________________', 'Date:', session.recordingDate]);
  mainSheet.addRow([]);
  mainSheet.addRow([
    "Nabakyala's Full Name:",
    group.nabakyalaName,
    'Digital Sign-Off:',
    session.nabakyalaSignedName
      ? `${session.nabakyalaSignedName} (${session.nabakyalaSignedAt?.slice(0, 10) || ''})`
      : 'Pending',
  ]);
  mainSheet.addRow(["Nabakyala's Signature:", '_______________________________', 'Date:', session.recordingDate]);

  mainSheet.columns.forEach((col) => {
    col.width = 24;
  });

  // Additional worksheet per savings category
  for (const cat of applicableCats) {
    const sheet = workbook.addWorksheet(safeSheetName(cat.name));
    sheet.addRow([`${group.name} — ${cat.name} (Week ${session.weekNumber}, ${session.year})`]);
    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow([`Rule: ${cat.contributionRule.toUpperCase()}`, `Scope: ${cat.scope}`]);
    sheet.addRow([]);
    const catHeader = sheet.addRow(['Member ID', 'Member Name', 'Entries Count', 'Amount (UGX)', 'Timestamps']);
    styleHeaderRow(catHeader);

    for (const row of memberRows) {
      const catTxs = transactions.filter(
        (t) => t.memberId === row.member.id && t.categoryId === cat.id
      );
      const amt = row.byCat[cat.id] || 0;
      const r = sheet.addRow([
        row.member.memberCode,
        row.member.fullName,
        catTxs.length,
        amt,
        catTxs.map((t) => t.recordedAtClient.slice(0, 19).replace('T', ' ')).join('; ') || '-',
      ]);
      r.getCell(4).numFmt = '#,##0';
    }
    const catTotalRow = sheet.addRow(['TOTAL', '', '', categoryTotals[cat.id] || 0, '']);
    catTotalRow.font = { bold: true };
    catTotalRow.getCell(4).numFmt = '#,##0';
    sheet.columns.forEach((col) => {
      col.width = 24;
    });
  }

  const cleanGroup = group.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const fileName = `${cleanGroup}_WEEK_${String(session.weekNumber).padStart(2, '0')}_${session.year}.xlsx`;
  const buffer = await workbook.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer, fileName);

  return { fileName, totalUgx: grandTotal, paidCount, unpaidCount };
}

export async function generateAnnualMemberStatementExcel(params: {
  saccoName: string;
  member: Member;
  group: SavingsGroup | undefined;
  year: number;
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
}): Promise<{ fileName: string; totalUgx: number }> {
  const { saccoName, member, group, year, categories, sessions, transactions } = params;
  const Excel = await loadExcelJS();
  const workbook = new Excel.Workbook();
  workbook.creator = saccoName;

  const yearTxs = transactions.filter((t) => t.memberId === member.id && t.year === year);
  const relevantCatIds = new Set(yearTxs.map((t) => t.categoryId));
  const usedCategories = categories.filter(
    (c) => relevantCatIds.has(c.id) || c.scope === 'sacco_wide' || c.groupId === member.currentGroupId
  );

  // Determine weeks recorded by groups vs weeks paid/missed by member
  const sessionMap = new Map<string, WeeklySession>();
  for (const s of sessions) {
    if (s.year === year) sessionMap.set(`${s.groupId}_${s.weekNumber}`, s);
  }

  let weeksPaid = 0;
  let weeksMissedZero = 0;
  let weeksNotRecorded = 0;

  const weeklyRows: Array<{
    week: number;
    status: string;
    byCat: Record<string, number>;
    total: number;
  }> = [];

  for (let w = 1; w <= 52; w++) {
    const wTxs = yearTxs.filter((t) => t.weekNumber === w);
    const byCat: Record<string, number> = {};
    for (const c of usedCategories) {
      byCat[c.id] = sumUgx(wTxs.filter((t) => t.categoryId === c.id).map((t) => t.amountUgx));
    }
    const total = sumUgx(Object.values(byCat));
    const groupSessionExists =
      wTxs.length > 0 || sessionMap.has(`${member.currentGroupId}_${w}`);

    let status = 'Group Not Recorded';
    if (total > 0) {
      status = 'Paid';
      weeksPaid += 1;
    } else if (groupSessionExists) {
      status = 'Missed (UGX 0)';
      weeksMissedZero += 1;
    } else {
      weeksNotRecorded += 1;
    }
    weeklyRows.push({ week: w, status, byCat, total });
  }

  const totalAnnual = sumUgx(yearTxs.map((t) => t.amountUgx));

  // Worksheet 1: Annual Summary
  const sumSheet = workbook.addWorksheet('Annual Summary');
  sumSheet.addRow([`${saccoName} — Annual Member Savings Statement (${year})`]);
  sumSheet.getRow(1).font = { bold: true, size: 14 };
  sumSheet.addRow([]);
  sumSheet.addRow(['Permanent Member ID', member.memberCode, 'Full Name', member.fullName]);
  sumSheet.addRow(['Telephone', member.phone, 'Status', member.status.toUpperCase()]);
  sumSheet.addRow(['Assigned Group', group?.name || member.currentGroupId, 'Registration Date', member.registrationDate]);
  sumSheet.addRow(['Total Annual Savings (UGX)', totalAnnual]);
  sumSheet.addRow(['Weeks Paid', weeksPaid, 'Weeks Missed (Zero Contributed)', weeksMissedZero, 'Weeks Not Recorded Yet', weeksNotRecorded]);
  sumSheet.addRow([]);

  const catSumHdr = sumSheet.addRow(['Category Code', 'Savings Category', 'Annual Total (UGX)']);
  styleHeaderRow(catSumHdr);
  for (const cat of usedCategories) {
    const catTotal = sumUgx(yearTxs.filter((t) => t.categoryId === cat.id).map((t) => t.amountUgx));
    const r = sumSheet.addRow([cat.code, cat.name, catTotal]);
    r.getCell(3).numFmt = '#,##0';
  }
  const grandR = sumSheet.addRow(['TOTAL', 'All Categories', totalAnnual]);
  grandR.font = { bold: true };
  grandR.getCell(3).numFmt = '#,##0';
  sumSheet.columns.forEach((c) => {
    c.width = 24;
  });

  // Worksheet 2: Weekly Overview (Week 1 to Week 52)
  const wkSheet = workbook.addWorksheet('Weekly Overview');
  wkSheet.addRow([`${member.fullName} (${member.memberCode}) — Week 1 to 52 Overview (${year})`]);
  wkSheet.getRow(1).font = { bold: true, size: 12 };
  wkSheet.addRow([]);
  const wkHdr = wkSheet.addRow([
    'Week',
    'Status',
    ...usedCategories.map((c) => `${c.name} (UGX)`),
    'Weekly Total (UGX)',
  ]);
  styleHeaderRow(wkHdr);
  for (const wr of weeklyRows) {
    const r = wkSheet.addRow([
      `Week ${wr.week}`,
      wr.status,
      ...usedCategories.map((c) => wr.byCat[c.id] || 0),
      wr.total,
    ]);
    for (let col = 3; col <= 3 + usedCategories.length; col++) {
      r.getCell(col).numFmt = '#,##0';
    }
  }
  const wkTotalRow = wkSheet.addRow([
    'ANNUAL TOTAL',
    `${weeksPaid} Paid / ${weeksMissedZero} Missed`,
    ...usedCategories.map((c) =>
      sumUgx(yearTxs.filter((t) => t.categoryId === c.id).map((t) => t.amountUgx))
    ),
    totalAnnual,
  ]);
  wkTotalRow.font = { bold: true };
  for (let col = 3; col <= 3 + usedCategories.length; col++) {
    wkTotalRow.getCell(col).numFmt = '#,##0';
  }
  wkSheet.columns.forEach((c) => {
    c.width = 22;
  });

  // One worksheet per savings category
  for (const cat of usedCategories) {
    const cSheet = workbook.addWorksheet(safeSheetName(cat.name));
    cSheet.addRow([`${member.fullName} — ${cat.name} (${year})`]);
    cSheet.getRow(1).font = { bold: true, size: 12 };
    cSheet.addRow([]);
    const hdr = cSheet.addRow(['Week', 'Group Attribution', 'Entry Type', 'Amount (UGX)', 'Recorded At', 'Reason/Note']);
    styleHeaderRow(hdr);
    const catTxs = yearTxs
      .filter((t) => t.categoryId === cat.id)
      .sort((a, b) => a.weekNumber - b.weekNumber);
    for (const tx of catTxs) {
      const r = cSheet.addRow([
        `Week ${tx.weekNumber}`,
        tx.groupNameSnapshot,
        tx.entryType,
        tx.amountUgx,
        tx.recordedAtClient.slice(0, 19).replace('T', ' '),
        tx.correctionReason || '-',
      ]);
      r.getCell(4).numFmt = '#,##0';
    }
    const cTotal = sumUgx(catTxs.map((t) => t.amountUgx));
    const tr = cSheet.addRow(['TOTAL', '', '', cTotal, '', '']);
    tr.font = { bold: true };
    tr.getCell(4).numFmt = '#,##0';
    cSheet.columns.forEach((c) => {
      c.width = 22;
    });
  }

  const cleanName = member.fullName.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const fileName = `${member.memberCode}_${cleanName}_${year}_STATEMENT.xlsx`;
  const buf = await workbook.xlsx.writeBuffer();
  downloadWorkbookBuffer(buf, fileName);
  return { fileName, totalUgx: totalAnnual };
}

export async function generateAnnualGroupExcelReport(params: {
  saccoName: string;
  group: SavingsGroup;
  year: number;
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
}): Promise<{ fileName: string; totalUgx: number }> {
  const { saccoName, group, year, members, categories, sessions, transactions } = params;
  const Excel = await loadExcelJS();
  const workbook = new Excel.Workbook();
  const groupTxs = transactions.filter((t) => t.groupIdAtTx === group.id && t.year === year);
  const groupSessions = sessions
    .filter((s) => s.groupId === group.id && s.year === year)
    .sort((a, b) => a.weekNumber - b.weekNumber);
  const groupMembers = members.filter(
    (m) => m.currentGroupId === group.id || groupTxs.some((t) => t.memberId === m.id)
  );
  const applicableCats = categories.filter((c) => c.scope === 'sacco_wide' || c.groupId === group.id);

  const totalGroupUgx = sumUgx(groupTxs.map((t) => t.amountUgx));
  const membersWhoSaved = new Set(groupTxs.filter((t) => t.amountUgx > 0).map((t) => t.memberId)).size;

  const sumSheet = workbook.addWorksheet('Annual Group Summary');
  sumSheet.addRow([`${saccoName} — Annual Group Report: ${group.name} (${year})`]);
  sumSheet.getRow(1).font = { bold: true, size: 14 };
  sumSheet.addRow([]);
  sumSheet.addRow(['Group Code', group.groupCode, 'Chairperson', group.chairpersonName, 'Nabakyala', group.nabakyalaName]);
  sumSheet.addRow(['Total Group Savings (UGX)', totalGroupUgx, 'Members Who Saved', membersWhoSaved, 'Recorded Weeks', groupSessions.length]);
  sumSheet.addRow([]);

  const catHdr = sumSheet.addRow(['Category', 'Scope', 'Annual Total (UGX)']);
  styleHeaderRow(catHdr);
  for (const cat of applicableCats) {
    const val = sumUgx(groupTxs.filter((t) => t.categoryId === cat.id).map((t) => t.amountUgx));
    const r = sumSheet.addRow([cat.name, cat.scope, val]);
    r.getCell(3).numFmt = '#,##0';
  }
  sumSheet.columns.forEach((c) => {
    c.width = 24;
  });

  // Member Performance Summary
  const memSheet = workbook.addWorksheet('Member Performance');
  const mHdr = memSheet.addRow([
    'Member ID',
    'Member Name',
    'Status',
    'Weeks Saved',
    'Weeks Missed',
    ...applicableCats.map((c) => `${c.name} (UGX)`),
    'Total Saved (UGX)',
  ]);
  styleHeaderRow(mHdr);
  for (const m of groupMembers) {
    const mTxs = groupTxs.filter((t) => t.memberId === m.id);
    const weeksWithPay = new Set(mTxs.filter((t) => t.amountUgx > 0).map((t) => t.weekNumber)).size;
    const weeksMissed = Math.max(0, groupSessions.length - weeksWithPay);
    const total = sumUgx(mTxs.map((t) => t.amountUgx));
    const r = memSheet.addRow([
      m.memberCode,
      m.fullName,
      m.status,
      weeksWithPay,
      weeksMissed,
      ...applicableCats.map((c) =>
        sumUgx(mTxs.filter((t) => t.categoryId === c.id).map((t) => t.amountUgx))
      ),
      total,
    ]);
    for (let col = 6; col <= 6 + applicableCats.length; col++) {
      r.getCell(col).numFmt = '#,##0';
    }
  }
  memSheet.columns.forEach((c) => {
    c.width = 22;
  });

  // Weekly Summaries
  const wkSheet = workbook.addWorksheet('Weekly Summaries');
  const wHdr = wkSheet.addRow(['Week', 'Recording Date', 'Status', 'Paid Members', 'Unpaid Members', 'Total Collected (UGX)']);
  styleHeaderRow(wHdr);
  for (const s of groupSessions) {
    const r = wkSheet.addRow([
      `Week ${s.weekNumber}`,
      s.recordingDate,
      s.status,
      s.paidCount,
      s.unpaidCount,
      s.totalCollectedUgx,
    ]);
    r.getCell(6).numFmt = '#,##0';
  }
  wkSheet.columns.forEach((c) => {
    c.width = 22;
  });

  const cleanGroup = group.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const fileName = `${cleanGroup}_ANNUAL_REPORT_${year}.xlsx`;
  const buf = await workbook.xlsx.writeBuffer();
  downloadWorkbookBuffer(buf, fileName);
  return { fileName, totalUgx: totalGroupUgx };
}

export async function generateOverallSaccoExcelReport(params: {
  saccoName: string;
  year: number;
  groups: SavingsGroup[];
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
}): Promise<{ fileName: string; totalUgx: number }> {
  const { saccoName, year, groups, members, categories, sessions, transactions } = params;
  const Excel = await loadExcelJS();
  const workbook = new Excel.Workbook();
  const yearTxs = transactions.filter((t) => t.year === year);
  const grandTotal = sumUgx(yearTxs.map((t) => t.amountUgx));
  const activeMembers = members.filter((m) => m.status === 'active').length;
  const savingMembers = new Set(yearTxs.filter((t) => t.amountUgx > 0).map((t) => t.memberId)).size;

  const ovSheet = workbook.addWorksheet('Overall SACCO Summary');
  ovSheet.addRow([`${saccoName} — Overall Annual SACCO Report (${year})`]);
  ovSheet.getRow(1).font = { bold: true, size: 14 };
  ovSheet.addRow([]);
  ovSheet.addRow(['Total Savings Across All Groups (UGX)', grandTotal]);
  ovSheet.addRow(['Registered Groups', groups.length, 'Active Members', activeMembers, 'Members Who Saved', savingMembers]);
  ovSheet.addRow([]);

  const gHdr = ovSheet.addRow([
    'Group Code',
    'Group Name',
    'Active Members',
    'Recorded Weeks',
    ...categories.map((c) => `${c.name} (UGX)`),
    'Group Total (UGX)',
  ]);
  styleHeaderRow(gHdr);

  for (const g of groups) {
    const gTxs = yearTxs.filter((t) => t.groupIdAtTx === g.id);
    const gSessions = sessions.filter((s) => s.groupId === g.id && s.year === year);
    const gActive = members.filter((m) => m.currentGroupId === g.id && m.status === 'active').length;
    const gTotal = sumUgx(gTxs.map((t) => t.amountUgx));
    const r = ovSheet.addRow([
      g.groupCode,
      g.name,
      gActive,
      gSessions.length,
      ...categories.map((c) =>
        sumUgx(gTxs.filter((t) => t.categoryId === c.id).map((t) => t.amountUgx))
      ),
      gTotal,
    ]);
    for (let col = 5; col <= 5 + categories.length; col++) {
      r.getCell(col).numFmt = '#,##0';
    }
  }
  const tRow = ovSheet.addRow([
    'SACCO TOTAL',
    `${groups.length} Groups`,
    activeMembers,
    '',
    ...categories.map((c) =>
      sumUgx(yearTxs.filter((t) => t.categoryId === c.id).map((t) => t.amountUgx))
    ),
    grandTotal,
  ]);
  tRow.font = { bold: true };
  for (let col = 5; col <= 5 + categories.length; col++) {
    tRow.getCell(col).numFmt = '#,##0';
  }
  ovSheet.columns.forEach((c) => {
    c.width = 22;
  });

  const fileName = `SACCO_OVERALL_REPORT_${year}.xlsx`;
  const buf = await workbook.xlsx.writeBuffer();
  downloadWorkbookBuffer(buf, fileName);
  return { fileName, totalUgx: grandTotal };
}
