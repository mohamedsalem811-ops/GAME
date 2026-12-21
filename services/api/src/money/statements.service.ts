import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  findOrderNumbers,
  findPayoutRefs,
  formatLyd,
  orderCode,
  parseStatementAmount,
  payoutRef,
  StatementLineView,
  StatementMapping,
  statementMappingSchema,
  StatementUploadResult,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, bankStatementLines, bankStatements, orders, payoutBatches, users, withdrawals } from '../db/schema';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { BankAccountsService } from './bank-accounts.service';
import { FinanceService } from './finance.service';
import { PayoutsService } from './payouts.service';

const MAPPINGS_KEY = 'statement_mappings';
const MAX_LINES = 5000;
type Cell = string | number | Date | null;
type LineRow = typeof bankStatementLines.$inferSelect;

/** A CSV file as rows of cells: quotes, a comma, semicolon or tab between cells, a BOM at the start. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** The first sheet of an Excel file as rows of cells. */
async function readXlsx(data: Buffer): Promise<Cell[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rows: Cell[][] = [];
  sheet.eachRow({ includeEmpty: false }, (r) => {
    const values: Cell[] = [];
    for (let c = 1; c <= r.cellCount; c++) {
      const v = r.getCell(c).value as unknown;
      if (v === null || v === undefined) values.push(null);
      else if (v instanceof Date || typeof v === 'number' || typeof v === 'string') values.push(v);
      else if (typeof v === 'object' && v && 'result' in v) values.push((v as { result: Cell }).result ?? null);
      else if (typeof v === 'object' && v && 'richText' in v) values.push((v as { richText: { text: string }[] }).richText.map((t) => t.text).join(''));
      else if (typeof v === 'object' && v && 'text' in v) values.push(String((v as { text: unknown }).text));
      else values.push(String(v));
    }
    rows.push(values);
  });
  return rows;
}

const text = (c: Cell | undefined) => (c instanceof Date ? c.toISOString().slice(0, 10) : c === null || c === undefined ? '' : String(c).trim());

/**
 * Bank statements: finance uploads the bank's file and maps its columns once per bank. Each new
 * line is matched by itself where it can be: a payout by its reference and amount (or a whole batch
 * by the bank's bulk reference and total), a customer's transfer by the order code and amount,
 * through the transfer confirmation we already have. The rest waits on the unmatched list.
 */
@Injectable()
export class StatementsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly finance: FinanceService,
    private readonly payouts: PayoutsService,
    private readonly accounts: BankAccountsService,
  ) {}

  async read(fileName: string, data: Buffer): Promise<Cell[][]> {
    if (/\.xlsx$/i.test(fileName)) return readXlsx(data);
    if (/\.(csv|txt)$/i.test(fileName)) return parseCsv(data.toString('utf8'));
    throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { reason: 'file_type' });
  }

  /** The first rows, so finance can pick the columns. */
  async preview(fileName: string, data: Buffer) {
    const rows = await this.read(fileName, data);
    return { rows: rows.slice(0, 12).map((r) => r.map(text)), mappings: await this.mappings() };
  }

  async mappings(): Promise<StatementMapping[]> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, MAPPINGS_KEY) });
    return (Array.isArray(row?.value) ? row!.value : []).flatMap((m) => {
      const p = statementMappingSchema.safeParse(m);
      return p.success ? [p.data] : [];
    });
  }

  private async keepMapping(actorId: string, m: StatementMapping) {
    const list = [...(await this.mappings()).filter((x) => x.name !== m.name), m];
    await this.db
      .insert(appSettings)
      .values({ key: MAPPINGS_KEY, value: list, updatedBy: actorId })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: list, updatedBy: actorId, updatedAt: new Date() } });
  }

  async upload(actorId: string, fileName: string, data: Buffer, given: { mapping?: StatementMapping; bank?: string }): Promise<StatementUploadResult> {
    const mapping = given.mapping ?? (await this.mappings()).find((m) => m.name === given.bank);
    if (!mapping) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { reason: 'mapping' });
    const rows = await this.read(fileName, data);
    const header = (rows[mapping.headerRow - 1] ?? []).map((c) => text(c).toLowerCase());
    const col = (name?: string) => (name ? header.indexOf(name.trim().toLowerCase()) : -1);
    const at = { date: col(mapping.date), description: col(mapping.description), reference: col(mapping.reference), amount: col(mapping.amount), credit: col(mapping.credit), debit: col(mapping.debit) };
    if (at.date < 0 || at.description < 0 || (at.amount < 0 && at.credit < 0 && at.debit < 0)) {
      throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { reason: 'columns', header });
    }
    const lines: { date: string; description: string; reference: string | null; amount: number }[] = [];
    for (const r of rows.slice(mapping.headerRow)) {
      let amount: number | null;
      if (at.amount >= 0) amount = parseStatementAmount(r[at.amount] ?? null);
      else {
        const credit = at.credit >= 0 ? parseStatementAmount(r[at.credit] ?? null) : null;
        const debit = at.debit >= 0 ? parseStatementAmount(r[at.debit] ?? null) : null;
        amount = credit ? Math.abs(credit) : debit ? -Math.abs(debit) : null;
      }
      const date = text(r[at.date]);
      if (!amount || !date) continue;
      lines.push({ date, description: text(r[at.description]), reference: at.reference >= 0 ? text(r[at.reference]) || null : null, amount });
    }
    if (lines.length > MAX_LINES) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { reason: 'too_many_lines' });
    if (given.mapping) await this.keepMapping(actorId, given.mapping);

    // Identical lines in one file are told apart by their place among them.
    const seen = new Map<string, number>();
    const hashed = lines.map((l) => {
      const base = `${mapping.name}|${l.date}|${l.amount}|${l.description}|${l.reference ?? ''}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { ...l, hash: createHash('sha256').update(`${base}|${n}`).digest('hex') };
    });
    const { statementId, fresh } = await this.db.transaction(async (tx) => {
      const [st] = await tx.insert(bankStatements).values({ fileName: fileName.slice(0, 200), bank: mapping.name, uploadedBy: actorId }).returning();
      const fresh = hashed.length
        ? await tx
            .insert(bankStatementLines)
            .values(hashed.map((l) => ({ ...l, statementId: st!.id })))
            .onConflictDoNothing({ target: bankStatementLines.hash })
            .returning()
        : [];
      await tx.update(bankStatements).set({ lines: fresh.length, repeated: hashed.length - fresh.length }).where(eq(bankStatements.id, st!.id));
      await tx.insert(auditLog).values({ actorId, action: 'money.statement_upload', targetId: st!.id, data: { bank: mapping.name, lines: fresh.length, repeated: hashed.length - fresh.length } });
      return { statementId: st!.id, fresh };
    });
    let payouts = 0;
    let transfers = 0;
    for (const l of fresh) {
      const m = await this.autoMatch(actorId, l);
      if (m === 'payout') payouts++;
      if (m === 'transfer') transfers++;
    }
    return { statementId, lines: fresh.length, repeated: hashed.length - fresh.length, payouts, transfers, unmatched: fresh.length - payouts - transfers };
  }

  private async setLine(id: string, set: Partial<LineRow>) {
    await this.db.update(bankStatementLines).set(set).where(eq(bankStatementLines.id, id));
  }

  /** Bank payouts whose reference is `ref`. */
  private async payoutByRef(ref: string) {
    const prefix = ref.slice(2).toLowerCase();
    const [w] = await this.db
      .select()
      .from(withdrawals)
      .where(and(eq(withdrawals.channel, 'bank'), sql`replace(${withdrawals.id}::text, '-', '') like ${prefix + '%'}`))
      .limit(1);
    return w ?? null;
  }

  private async autoMatch(actorId: string, l: LineRow): Promise<'payout' | 'transfer' | null> {
    const all = `${l.description} ${l.reference ?? ''}`;
    const now = new Date();
    if (l.amount < 0) {
      // A whole batch on one line: the bank's bulk reference and the batch total.
      const batch = await this.db.query.payoutBatches.findFirst({
        where: and(eq(payoutBatches.status, 'sent'), eq(payoutBatches.total, -l.amount), sql`position(lower(${payoutBatches.bankRef}) in lower(${all})) > 0`),
      });
      if (batch) {
        await this.db.update(withdrawals).set({ status: 'paid', paidAt: now, paidAmount: sql`${withdrawals.amount}` }).where(and(eq(withdrawals.batchId, batch.id), eq(withdrawals.status, 'sent')));
        await this.setLine(l.id, { match: 'payout', matchId: batch.id, matchedAt: now, why: null });
        return 'payout';
      }
      for (const ref of findPayoutRefs(all)) {
        const w = await this.payoutByRef(ref);
        if (!w) continue;
        if (w.status !== 'sent') {
          await this.setLine(l.id, { why: `payout_${w.status}` });
          return null;
        }
        if (w.amount !== -l.amount) {
          await this.setLine(l.id, { why: 'amount_differs' });
          return null;
        }
        await this.db.update(withdrawals).set({ status: 'paid', paidAt: now, paidAmount: w.amount }).where(eq(withdrawals.id, w.id));
        await this.setLine(l.id, { match: 'payout', matchId: w.id, matchedAt: now, why: null });
        return 'payout';
      }
      await this.setLine(l.id, { why: 'no_reference' });
      return null;
    }
    // Money in that names a payout: most likely the bank sent it back. Finance confirms it.
    if (findPayoutRefs(all).length) {
      await this.setLine(l.id, { why: 'looks_returned' });
      return null;
    }
    const numbers = findOrderNumbers(all);
    if (numbers.length !== 1) {
      await this.setLine(l.id, { why: numbers.length ? 'several_orders' : 'no_order_code' });
      return null;
    }
    const why = await this.confirmOrderTransfer(actorId, numbers[0]!, l);
    if (why) {
      await this.setLine(l.id, { why });
      return null;
    }
    return 'transfer';
  }

  /** The order's transfer arrived: confirmed the usual way, and the line marked. Returns why not, if not. */
  private async confirmOrderTransfer(actorId: string, number: number, l: LineRow): Promise<string | null> {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.number, number) });
    if (!o || o.paymentMethod !== 'transfer' || !o.quote) return 'no_transfer_order';
    if (o.transferConfirmedAt) return 'already_confirmed';
    if (o.quote.recipientPays !== l.amount) return 'amount_differs';
    try {
      await this.finance.confirmTransfer(actorId, o.id, (l.reference ?? `statement ${l.date}`).slice(0, 80));
    } catch {
      return 'cannot_confirm';
    }
    await this.setLine(l.id, { match: 'transfer', matchId: o.id, matchedAt: new Date(), matchedBy: actorId, why: null });
    return null;
  }

  async lines(statementId?: string, onlyOpen = true): Promise<StatementLineView[]> {
    const rows = await this.db.query.bankStatementLines.findMany({
      where: and(statementId ? eq(bankStatementLines.statementId, statementId) : undefined, onlyOpen ? isNull(bankStatementLines.match) : undefined),
      orderBy: desc(bankStatementLines.date),
      limit: 500,
    });
    const orderIds = rows.filter((r) => r.match === 'transfer' && r.matchId).map((r) => r.matchId!);
    const numbers = orderIds.length ? await this.db.select({ id: orders.id, number: orders.number }).from(orders).where(inArray(orders.id, orderIds)) : [];
    return rows.map((r) => ({
      id: r.id,
      date: r.date,
      description: r.description,
      reference: r.reference,
      amount: r.amount,
      match: r.match,
      matchId: r.matchId,
      matchLabel:
        r.match === 'transfer'
          ? orderCode(numbers.find((n) => n.id === r.matchId)?.number ?? 0)
          : r.match === 'payout' || r.match === 'returned'
            ? r.matchId
              ? payoutRef(r.matchId)
              : null
            : null,
      why: r.why,
    }));
  }

  async statements() {
    return this.db.query.bankStatements.findMany({ orderBy: desc(bankStatements.uploadedAt), limit: 50 });
  }

  /** Finance settles an unmatched line by hand. */
  async act(actorId: string, lineId: string, input: { action: 'transfer'; orderCode: string } | { action: 'returned'; payoutRef: string } | { action: 'other'; note: string }) {
    const l = await this.db.query.bankStatementLines.findFirst({ where: eq(bankStatementLines.id, lineId) });
    if (!l) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (l.match) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    if (input.action === 'other') {
      await this.setLine(l.id, { match: 'other', matchedAt: new Date(), matchedBy: actorId, why: input.note });
    } else if (input.action === 'transfer') {
      const number = findOrderNumbers(input.orderCode)[0] ?? Number(input.orderCode);
      if (!Number.isInteger(number) || l.amount <= 0) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY);
      const why = await this.confirmOrderTransfer(actorId, number, l);
      if (why) throw new ApiError('wrong_step', HttpStatus.CONFLICT, { reason: why });
    } else {
      await this.returned(actorId, l, input.payoutRef.toUpperCase());
    }
    await this.db.insert(auditLog).values({ actorId, action: 'money.statement_line', targetId: l.id, data: input });
    return (await this.lines(l.statementId, false)).find((x) => x.id === l.id);
  }

  /**
   * The bank sent a payout back (a closed account, a wrong name): the money returns to the shop's
   * balance, the shop gets a text, and its account is stopped until finance checks it ("راجع البيانات").
   */
  private async returned(actorId: string, l: LineRow, ref: string) {
    const w = await this.payoutByRef(ref);
    if (!w) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (w.status !== 'sent' && w.status !== 'paid') throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    if (l.amount !== w.amount) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { reason: 'amount_differs' });
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(withdrawals).where(eq(withdrawals.id, w.id)).for('update');
      if (!locked || (locked.status !== 'sent' && locked.status !== 'paid')) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      await this.payouts.putBack(tx, locked, actorId, 'bank', `returned ${ref}`);
      await tx.update(withdrawals).set({ status: 'returned', returnedAt: now, note: 'رجع من المصرف' }).where(eq(withdrawals.id, w.id));
      await this.accounts.flag(tx, w.sellerId, 'راجع البيانات: رجع تحويل من المصرف');
      await tx.update(bankStatementLines).set({ match: 'returned', matchId: w.id, matchedAt: now, matchedBy: actorId, why: null }).where(eq(bankStatementLines.id, l.id));
    });
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, w.sellerId) });
    if (seller) {
      await this.sms
        .send(seller.phone, `وصّلي: رجع تحويل ${formatLyd(w.amount)} د.ل من المصرف إلى رصيدك. راجع بيانات حسابك البنكي في التطبيق.`)
        .catch(() => undefined);
    }
  }
}
