import { EMPTY_DRAFT, newId, validateDraft, validateHistory, validateId } from './domain';
import type { Application } from './domain';

export const CSV_COLUMNS = [
  'id',
  'company',
  'jobTitle',
  'status',
  'postingUrl',
  'salaryRange',
  'location',
  'applicationDate',
  'deadline',
  'followUpDate',
  'notes',
  'activityHistory',
  'csvEncoding',
] as const;

export const MAX_CSV_CHARS = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 500;

function protect(s: string): string {
  return /^[=+\-@\t\r']/.test(s) ? `'${s}` : s;
}

function unprotect(s: string): string {
  return /^'[=+\-@\t\r']/.test(s) ? s.slice(1) : s;
}

function quote(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

export function exportCsv(records: Application[]): string {
  const rows = records.map((app) =>
    CSV_COLUMNS.map((key) => {
      if (key === 'csvEncoding') return quote('acc-v1');
      if (key === 'activityHistory') return quote(JSON.stringify(app.activityHistory));
      return quote(protect(String(app[key as keyof Application] ?? '')));
    }).join(','),
  );
  return `\ufeff${[CSV_COLUMNS.join(','), ...rows].join('\r\n')}`;
}

export function parseCsv(text: string): string[][] {
  if (text.length > MAX_CSV_CHARS) {
    throw new Error('CSV exceeds the 2 Mi-character import limit.');
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let closed = false;
  const content = text.replace(/^\ufeff/, '');

  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (quoted) {
      if (c === '"') {
        if (content[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        value += c;
      }
      continue;
    }
    if (c === ',' || c === '\r' || c === '\n') {
      row.push(value);
      value = '';
      closed = false;
      if (c !== ',') {
        if (c === '\r' && content[i + 1] === '\n') i++;
        if (row.some((x) => x !== '')) {
          rows.push(row);
          if (rows.length > MAX_CSV_ROWS + 1) {
            throw new Error('Import up to 500 applications at a time.');
          }
        }
        row = [];
      }
      continue;
    }
    if (c === '"' && !value && !closed) {
      quoted = true;
      continue;
    }
    if (closed || c === '"') {
      throw new Error('Invalid CSV quoting. Export the file as standard CSV and try again.');
    }
    value += c;
  }

  if (quoted) throw new Error('The CSV has an unclosed quotation mark.');
  if (value || row.length) {
    row.push(value);
    if (row.some((x) => x !== '')) {
      rows.push(row);
      if (rows.length > MAX_CSV_ROWS + 1) {
        throw new Error('Import up to 500 applications at a time.');
      }
    }
  }
  return rows;
}

export type ImportRow = {
  index: number;
  record: Application | null;
  error: string;
  done?: boolean;
  decision: 'skip' | 'add' | 'update' | 'copy';
  targetId?: string;
  revision?: number;
  warnings: string[];
};

export function readCsv(text: string): ImportRow[] {
  const grid = parseCsv(text);
  if (!grid.length) throw new Error('This CSV is empty.');

  const headers = grid.shift()!.map((h) => h.trim().toLowerCase().replace(/[ _-]/g, ''));
  if (new Set(headers).size !== headers.length) {
    throw new Error('The CSV contains duplicate column names.');
  }
  if (!headers.includes('company') || !headers.includes('jobtitle')) {
    throw new Error(
      'The CSV needs Company and Job Title columns. Download the template for the full format.',
    );
  }
  if (grid.length > MAX_CSV_ROWS) {
    throw new Error(
      'Import up to 500 applications at a time. Split this file into smaller files.',
    );
  }

  return grid.map((cells, i) => {
    try {
      if (cells.length !== headers.length) {
        throw new Error('This row has the wrong number of columns.');
      }
      const raw = new Map<string, string>();
      headers.forEach((header, j) => {
        raw.set(header, cells[j]);
      });

      const encoded = raw.get('csvencoding') === 'acc-v1';
      const fields: Record<string, string> = {};
      for (const key of Object.keys(EMPTY_DRAFT)) {
        const cell = raw.get(key.toLowerCase()) ?? '';
        fields[key] = encoded ? unprotect(cell) : cell;
      }

      const draft = validateDraft(fields);
      const rawId = raw.get('id') ?? '';
      const decodedId = encoded ? unprotect(rawId) : rawId;
      const id = decodedId ? validateId(decodedId) : newId();

      const rawHistory = raw.get('activityhistory') ?? '';
      const history = validateHistory(rawHistory ? JSON.parse(rawHistory) : []);

      return {
        index: i + 2,
        record: {
          ...draft,
          id,
          revision: 1,
          updatedAt: new Date().toISOString(),
          activityHistory: history,
        },
        error: '',
        decision: 'add' as const,
        warnings: [],
      };
    } catch (e) {
      return {
        index: i + 2,
        record: null,
        error: e instanceof Error ? e.message : 'Invalid row',
        decision: 'skip' as const,
        warnings: [],
      };
    }
  });
}
