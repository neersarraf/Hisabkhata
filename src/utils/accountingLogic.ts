import type {
  BalanceSide,
  GLAccount,
  GLGroup,
  Subledger,
  Voucher,
  VoucherLine,
} from '../types';

export function roundNpr(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function getDefaultNormalBalance(group: GLGroup): BalanceSide {
  return group === 'asset' || group === 'expense' ? 'debit' : 'credit';
}

export interface VoucherValidationResult {
  valid: boolean;
  error?: string;
  totalDebit: number;
  totalCredit: number;
  difference: number;
  cleanedLines: VoucherLine[];
}

export function validateVoucherLines(lines: VoucherLine[]): VoucherValidationResult {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      error: 'A double-entry voucher must have at least 2 accounting lines.',
      totalDebit: 0,
      totalCredit: 0,
      difference: 0,
      cleanedLines: [],
    };
  }

  if (lines.length > 20) {
    return {
      valid: false,
      error: 'A single voucher cannot exceed 20 lines.',
      totalDebit: 0,
      totalCredit: 0,
      difference: 0,
      cleanedLines: [],
    };
  }

  let totalDebit = 0;
  let totalCredit = 0;
  const cleanedLines: VoucherLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.glAccountId || !line.glAccountId.trim()) {
      return {
        valid: false,
        error: `Line ${i + 1} is missing a General Ledger account.`,
        totalDebit: roundNpr(totalDebit),
        totalCredit: roundNpr(totalCredit),
        difference: roundNpr(Math.abs(totalDebit - totalCredit)),
        cleanedLines: [],
      };
    }

    const debit = roundNpr(Number(line.debit) || 0);
    const credit = roundNpr(Number(line.credit) || 0);

    if (debit < 0 || credit < 0) {
      return {
        valid: false,
        error: `Line ${i + 1} cannot have negative debit or credit amounts.`,
        totalDebit: roundNpr(totalDebit),
        totalCredit: roundNpr(totalCredit),
        difference: roundNpr(Math.abs(totalDebit - totalCredit)),
        cleanedLines: [],
      };
    }

    if (debit > 0 && credit > 0) {
      return {
        valid: false,
        error: `Line ${i + 1} cannot enter both Debit and Credit on the same row.`,
        totalDebit: roundNpr(totalDebit),
        totalCredit: roundNpr(totalCredit),
        difference: roundNpr(Math.abs(totalDebit - totalCredit)),
        cleanedLines: [],
      };
    }

    if (debit === 0 && credit === 0) {
      return {
        valid: false,
        error: `Line ${i + 1} must have either a Debit or Credit amount greater than Rs. 0.`,
        totalDebit: roundNpr(totalDebit),
        totalCredit: roundNpr(totalCredit),
        difference: roundNpr(Math.abs(totalDebit - totalCredit)),
        cleanedLines: [],
      };
    }

    totalDebit = roundNpr(totalDebit + debit);
    totalCredit = roundNpr(totalCredit + credit);

    cleanedLines.push({
      glAccountId: line.glAccountId.trim(),
      glAccountCode: line.glAccountCode.trim(),
      glAccountName: line.glAccountName.trim(),
      subledgerId: line.subledgerId?.trim() || undefined,
      subledgerName: line.subledgerName?.trim() || undefined,
      debit,
      credit,
      lineMemo: line.lineMemo?.trim() || undefined,
    });
  }

  const difference = roundNpr(Math.abs(totalDebit - totalCredit));

  if (totalDebit <= 0 || totalCredit <= 0) {
    return {
      valid: false,
      error: 'Voucher total must be greater than Rs. 0.',
      totalDebit,
      totalCredit,
      difference,
      cleanedLines,
    };
  }

  if (difference !== 0) {
    return {
      valid: false,
      error: `Voucher is out of balance by Rs. ${difference.toLocaleString('en-IN')}. Total Debit must equal Total Credit.`,
      totalDebit,
      totalCredit,
      difference,
      cleanedLines,
    };
  }

  return {
    valid: true,
    totalDebit,
    totalCredit,
    difference: 0,
    cleanedLines,
  };
}

export interface GLBalanceRow {
  account: GLAccount;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
  closingBalance: number;
  closingSide: BalanceSide;
  signedNormalBalance: number;
  transactionCount: number;
}

export function computeGlBalances(glAccounts: GLAccount[], vouchers: Voucher[]): GLBalanceRow[] {
  const periodMap = new Map<string, { debit: number; credit: number; count: number }>();

  for (const v of vouchers) {
    if (v.status === 'void') continue;
    for (const line of v.lines || []) {
      const curr = periodMap.get(line.glAccountId) || { debit: 0, credit: 0, count: 0 };
      curr.debit = roundNpr(curr.debit + (Number(line.debit) || 0));
      curr.credit = roundNpr(curr.credit + (Number(line.credit) || 0));
      curr.count += 1;
      periodMap.set(line.glAccountId, curr);
    }
  }

  return [...glAccounts]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((account) => {
      const opening = roundNpr(Math.max(0, Number(account.openingBalance) || 0));
      const openingDebit = account.openingSide === 'debit' ? opening : 0;
      const openingCredit = account.openingSide === 'credit' ? opening : 0;
      const period = periodMap.get(account.id) || { debit: 0, credit: 0, count: 0 };

      const totalDr = roundNpr(openingDebit + period.debit);
      const totalCr = roundNpr(openingCredit + period.credit);
      const netDr = roundNpr(totalDr - totalCr);

      const closingDebit = netDr >= 0 ? netDr : 0;
      const closingCredit = netDr < 0 ? roundNpr(Math.abs(netDr)) : 0;
      const closingBalance = Math.max(closingDebit, closingCredit);
      const closingSide: BalanceSide = netDr >= 0 ? 'debit' : 'credit';

      const signedNormalBalance =
        account.normalBalance === 'debit' ? netDr : roundNpr(-netDr);

      return {
        account,
        openingDebit,
        openingCredit,
        periodDebit: period.debit,
        periodCredit: period.credit,
        closingDebit,
        closingCredit,
        closingBalance,
        closingSide,
        signedNormalBalance,
        transactionCount: period.count,
      };
    });
}

export interface SubledgerBalanceRow {
  subledger: Subledger;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
  closingBalance: number;
  closingSide: BalanceSide;
  transactionCount: number;
}

export function computeSubledgerBalances(
  subledgers: Subledger[],
  vouchers: Voucher[]
): SubledgerBalanceRow[] {
  const periodMap = new Map<string, { debit: number; credit: number; count: number }>();

  for (const v of vouchers) {
    if (v.status === 'void') continue;
    for (const line of v.lines || []) {
      if (!line.subledgerId) continue;
      const curr = periodMap.get(line.subledgerId) || { debit: 0, credit: 0, count: 0 };
      curr.debit = roundNpr(curr.debit + (Number(line.debit) || 0));
      curr.credit = roundNpr(curr.credit + (Number(line.credit) || 0));
      curr.count += 1;
      periodMap.set(line.subledgerId, curr);
    }
  }

  return [...subledgers]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((subledger) => {
      const opening = roundNpr(Math.max(0, Number(subledger.openingBalance) || 0));
      const openingDebit = subledger.openingSide === 'debit' ? opening : 0;
      const openingCredit = subledger.openingSide === 'credit' ? opening : 0;
      const period = periodMap.get(subledger.id) || { debit: 0, credit: 0, count: 0 };

      const totalDr = roundNpr(openingDebit + period.debit);
      const totalCr = roundNpr(openingCredit + period.credit);
      const netDr = roundNpr(totalDr - totalCr);

      const closingDebit = netDr >= 0 ? netDr : 0;
      const closingCredit = netDr < 0 ? roundNpr(Math.abs(netDr)) : 0;

      return {
        subledger,
        openingDebit,
        openingCredit,
        periodDebit: period.debit,
        periodCredit: period.credit,
        closingDebit,
        closingCredit,
        closingBalance: Math.max(closingDebit, closingCredit),
        closingSide: netDr >= 0 ? 'debit' : 'credit',
        transactionCount: period.count,
      };
    });
}

export interface ControlReconciliationRow {
  glAccountId: string;
  glCode: string;
  glName: string;
  glNetDebit: number;
  subledgerNetDebit: number;
  difference: number;
  isReconciled: boolean;
  subledgerCount: number;
}

export function computeControlReconciliation(
  glAccounts: GLAccount[],
  subledgers: Subledger[],
  vouchers: Voucher[]
): ControlReconciliationRow[] {
  const glBalances = computeGlBalances(glAccounts, vouchers);
  const subBalances = computeSubledgerBalances(subledgers, vouchers);

  const subGrouped = new Map<string, SubledgerBalanceRow[]>();
  for (const row of subBalances) {
    const arr = subGrouped.get(row.subledger.glAccountId) || [];
    arr.push(row);
    subGrouped.set(row.subledger.glAccountId, arr);
  }

  return glBalances
    .filter((g) => g.account.isControlAccount || subGrouped.has(g.account.id))
    .map((g) => {
      const children = subGrouped.get(g.account.id) || [];
      const glNetDebit = roundNpr(g.closingDebit - g.closingCredit);
      const subledgerNetDebit = roundNpr(
        children.reduce((acc, c) => acc + (c.closingDebit - c.closingCredit), 0)
      );
      const difference = roundNpr(Math.abs(glNetDebit - subledgerNetDebit));

      return {
        glAccountId: g.account.id,
        glCode: g.account.code,
        glName: g.account.name,
        glNetDebit,
        subledgerNetDebit,
        difference,
        isReconciled: difference === 0,
        subledgerCount: children.length,
      };
    });
}

export interface SubledgerStatementLine {
  date: string;
  voucherNo: string;
  voucherType: string;
  narration: string;
  referenceNo?: string;
  debit: number;
  credit: number;
  runningBalance: number;
  runningSide: BalanceSide;
}

export function computeSubledgerStatement(
  subledger: Subledger,
  vouchers: Voucher[]
): SubledgerStatementLine[] {
  const opening = roundNpr(Math.max(0, Number(subledger.openingBalance) || 0));
  let netDr = subledger.openingSide === 'debit' ? opening : -opening;

  const lines: SubledgerStatementLine[] = [];

  if (opening > 0) {
    lines.push({
      date: 'Opening',
      voucherNo: 'OPEN-BAL',
      voucherType: 'opening',
      narration: 'Opening Balance Carried Forward',
      debit: subledger.openingSide === 'debit' ? opening : 0,
      credit: subledger.openingSide === 'credit' ? opening : 0,
      runningBalance: Math.abs(netDr),
      runningSide: netDr >= 0 ? 'debit' : 'credit',
    });
  }

  const matched = vouchers
    .filter((v) => v.status !== 'void')
    .flatMap((v) =>
      (v.lines || [])
        .filter((l) => l.subledgerId === subledger.id)
        .map((l) => ({ voucher: v, line: l }))
    )
    .sort((a, b) => {
      const dCmp = a.voucher.voucherDate.localeCompare(b.voucher.voucherDate);
      return dCmp !== 0 ? dCmp : a.voucher.voucherNo.localeCompare(b.voucher.voucherNo);
    });

  for (const { voucher, line } of matched) {
    const dr = roundNpr(Number(line.debit) || 0);
    const cr = roundNpr(Number(line.credit) || 0);
    netDr = roundNpr(netDr + dr - cr);
    lines.push({
      date: voucher.voucherDate,
      voucherNo: voucher.voucherNo,
      voucherType: voucher.voucherType,
      narration: line.lineMemo || voucher.narration,
      referenceNo: voucher.referenceNo,
      debit: dr,
      credit: cr,
      runningBalance: roundNpr(Math.abs(netDr)),
      runningSide: netDr >= 0 ? 'debit' : 'credit',
    });
  }

  return lines;
}

export interface TrialBalanceReport {
  rows: GLBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  difference: number;
  isBalanced: boolean;
}

export function computeTrialBalance(
  glAccounts: GLAccount[],
  vouchers: Voucher[],
  includeZero = false
): TrialBalanceReport {
  const allRows = computeGlBalances(glAccounts, vouchers);
  const rows = includeZero
    ? allRows
    : allRows.filter(
        (r) =>
          r.closingDebit > 0 ||
          r.closingCredit > 0 ||
          r.periodDebit > 0 ||
          r.periodCredit > 0
      );

  const totalDebit = roundNpr(rows.reduce((sum, r) => sum + r.closingDebit, 0));
  const totalCredit = roundNpr(rows.reduce((sum, r) => sum + r.closingCredit, 0));
  const difference = roundNpr(Math.abs(totalDebit - totalCredit));

  return {
    rows,
    totalDebit,
    totalCredit,
    difference,
    isBalanced: difference === 0,
  };
}

export interface ProfitAndLossReport {
  incomeRows: GLBalanceRow[];
  expenseRows: GLBalanceRow[];
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
}

export function computeProfitAndLoss(
  glAccounts: GLAccount[],
  vouchers: Voucher[]
): ProfitAndLossReport {
  const balances = computeGlBalances(glAccounts, vouchers);
  const incomeRows = balances.filter((b) => b.account.group === 'income');
  const expenseRows = balances.filter((b) => b.account.group === 'expense');

  const totalIncome = roundNpr(
    incomeRows.reduce((sum, r) => sum + (r.closingCredit - r.closingDebit), 0)
  );
  const totalExpense = roundNpr(
    expenseRows.reduce((sum, r) => sum + (r.closingDebit - r.closingCredit), 0)
  );

  return {
    incomeRows,
    expenseRows,
    totalIncome,
    totalExpense,
    netProfit: roundNpr(totalIncome - totalExpense),
  };
}

export interface BalanceSheetReport {
  assetRows: GLBalanceRow[];
  liabilityRows: GLBalanceRow[];
  equityRows: GLBalanceRow[];
  netProfit: number;
  totalAssets: number;
  totalLiabilities: number;
  totalEquityWithProfit: number;
  totalLiabilitiesAndEquity: number;
  difference: number;
  isBalanced: boolean;
}

export function computeBalanceSheet(
  glAccounts: GLAccount[],
  vouchers: Voucher[]
): BalanceSheetReport {
  const balances = computeGlBalances(glAccounts, vouchers);
  const pnl = computeProfitAndLoss(glAccounts, vouchers);

  const assetRows = balances.filter((b) => b.account.group === 'asset');
  const liabilityRows = balances.filter((b) => b.account.group === 'liability');
  const equityRows = balances.filter((b) => b.account.group === 'equity');

  const totalAssets = roundNpr(
    assetRows.reduce((sum, r) => sum + (r.closingDebit - r.closingCredit), 0)
  );
  const totalLiabilities = roundNpr(
    liabilityRows.reduce((sum, r) => sum + (r.closingCredit - r.closingDebit), 0)
  );
  const baseEquity = roundNpr(
    equityRows.reduce((sum, r) => sum + (r.closingCredit - r.closingDebit), 0)
  );
  const totalEquityWithProfit = roundNpr(baseEquity + pnl.netProfit);
  const totalLiabilitiesAndEquity = roundNpr(totalLiabilities + totalEquityWithProfit);
  const difference = roundNpr(Math.abs(totalAssets - totalLiabilitiesAndEquity));

  return {
    assetRows,
    liabilityRows,
    equityRows,
    netProfit: pnl.netProfit,
    totalAssets,
    totalLiabilities,
    totalEquityWithProfit,
    totalLiabilitiesAndEquity,
    difference,
    isBalanced: difference === 0,
  };
}

function escapeCsvCell(value: string | number | undefined | null): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(
  headers: string[],
  rows: (string | number | undefined | null)[][]
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return lines.join('\r\n');
}

export function downloadCsv(filename: string, csvContent: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
