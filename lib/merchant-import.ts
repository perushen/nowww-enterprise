import { validateProduct, MERCHANT_CATEGORIES, type MerchantProductInput } from "@/lib/merchant-validation";

/**
 * Loading a catalogue from a spreadsheet.
 *
 * This exists because entering products one at a time is what actually stops a
 * marketplace pilot: twenty merchants with thirty products each is six hundred
 * forms, and a merchant who signs in to an empty shop does not come back.
 *
 * TWO RULES SHAPE EVERYTHING BELOW.
 *
 * First, every row is validated by `validateProduct` -- the same function the
 * single-product form uses. Not a copy of its rules, the function. A second
 * implementation drifts, and a price rule that disagrees with the server
 * either refuses a price the merchant may charge or accepts one it will not
 * store. Prices are money, so this is not a style preference.
 *
 * Second, nothing is written unless every row is good. A partially loaded
 * catalogue is worse than none: the merchant cannot tell which half is live,
 * and a shopper sees a store that appears to stock two of the five things it
 * advertises. A rejected file is re-uploaded in a minute; a half-loaded one is
 * untangled by hand.
 */

export class ImportError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** A problem with one row, named by the line a person sees in their editor. */
 type RowProblem = { line: number; reason: string };

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 1_000_000;

/** The columns understood, in the order the template offers them. */
 const IMPORT_COLUMNS = ["name", "price", "category", "available", "description", "aisle"] as const;

/**
 * A CSV parser rather than a `split(",")`.
 *
 * Product names contain commas constantly -- "Rice, 2kg", "Chips, salt &
 * vinegar" -- and splitting on them silently shifts every later column, so a
 * name becomes a price and the row either fails confusingly or, far worse,
 * imports at a price nobody typed. Quoted fields, doubled quotes inside them,
 * and both line endings are handled for that reason alone.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  // A byte order mark survives Excel's "Save as CSV" and would otherwise
  // become part of the first header, so the header would not match "name".
  if (text.charCodeAt(0) === 0xfeff) i = 1;

  const endField = () => { row.push(field); field = ""; };
  const endRow = () => { endField(); rows.push(row); row = []; };

  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === "") { quoted = true; i++; continue; }
    if (ch === ",") { endField(); i++; continue; }
    if (ch === "\r") { i++; continue; }
    if (ch === "\n") { endRow(); i++; continue; }
    field += ch; i++;
  }
  // A file not ending in a newline still has a last row.
  if (field !== "" || row.length) endRow();
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Accepts the header in any order and any casing, since spreadsheets vary. */
function headerIndex(header: string[]): Record<string, number> {
  const index: Record<string, number> = {};
  header.forEach((raw, i) => {
    const key = raw.trim().toLowerCase();
    if ((IMPORT_COLUMNS as readonly string[]).includes(key)) index[key] = i;
  });
  return index;
}

function readBoolean(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === "") return undefined;
  if (["true", "yes", "y", "1"].includes(v)) return true;
  if (["false", "no", "n", "0"].includes(v)) return false;
  return undefined;
}

 type ImportPlan = {
  products: (Required<Pick<MerchantProductInput, "name" | "price" | "category" | "available">>
    & { description: string | null; aisle: string | null })[];
  problems: RowProblem[];
};

/**
 * Turn a file into the rows that would be created, or into the reasons it
 * cannot be. Never touches the database, so it can be tested without one and
 * so a caller can offer a dry run.
 *
 * `services` is the merchant's own enabled services: `validateProduct` refuses
 * a category the store is not approved for, which is what stops a grocer
 * quietly listing liquor.
 */
export function planImport(text: string, services: string[]): ImportPlan {
  if (text.length > MAX_IMPORT_BYTES) {
    throw new ImportError(`That file is too large. Split it into files under ${Math.round(MAX_IMPORT_BYTES / 1000)}KB.`, 413);
  }
  const rows = parseCsv(text);
  if (!rows.length) throw new ImportError("That file is empty.");

  const index = headerIndex(rows[0]);
  for (const required of ["name", "price", "category"] as const) {
    if (!(required in index)) {
      throw new ImportError(`The file needs a "${required}" column. Expected columns: ${IMPORT_COLUMNS.join(", ")}.`);
    }
  }

  const body = rows.slice(1);
  if (!body.length) throw new ImportError("That file has a header and no products.");
  if (body.length > MAX_IMPORT_ROWS) {
    throw new ImportError(`That file has ${body.length} products. Split it into files of at most ${MAX_IMPORT_ROWS}.`, 413);
  }

  const products: ImportPlan["products"] = [];
  const problems: RowProblem[] = [];
  const seen = new Map<string, number>();

  body.forEach((row, n) => {
    // +2: one for the header, one because people count lines from 1. A row
    // number that does not match what the merchant sees in their editor is a
    // row number that costs more than it saves.
    const line = n + 2;
    const cell = (key: string) => (index[key] === undefined ? undefined : row[index[key]]);

    /**
     * More values than the header has columns almost always means an unquoted
     * comma, and by far the most common one is a decimal comma in a price:
     * `Rice,R 49,99,Grocery` parses as four fields, so the category becomes
     * "99" and the merchant is told to choose a supported category. That error
     * is true and completely unhelpful, and it cost me a wrong test before it
     * could cost anybody a wrong afternoon.
     */
    if (row.length > rows[0].length) {
      problems.push({
        line,
        reason: `This row has ${row.length} values but the header has ${rows[0].length}. `
          + `A value containing a comma must be in quotes -- write "R 49,99" or 49.99, and "Rice, 2kg" rather than Rice, 2kg.`,
      });
      return;
    }

    const rawPrice = (cell("price") ?? "").trim()
      // "R 49,99" and "1 299.00" are what people actually type. The currency
      // symbol, thousands separators and spaces are removed; a decimal comma
      // becomes a point. Nothing here invents a value -- an unreadable price
      // still fails below rather than being guessed at.
      .replace(/^R\s*/i, "").replace(/\s/g, "").replace(/(\d),(\d{2})$/, "$1.$2").replace(/,/g, "");
    const price = rawPrice === "" ? NaN : Number(rawPrice);

    const candidate = {
      name: (cell("name") ?? "").trim(),
      price,
      category: (cell("category") ?? "").trim(),
      /**
       * Stated rather than defaulted. Left out, `validateProduct` would store
       * `false` and the merchant would upload their whole catalogue and see an
       * empty shop. Importing a price list means intending to sell it, so this
       * says so out loud instead of letting a default disagree with intent.
       */
      available: readBoolean(cell("available")) ?? true,
      // Optional columns, sent only when the file has them, so an older
      // four-column file imports exactly as it did.
      ...(cell("description") !== undefined ? { description: cell("description") } : {}),
      ...(cell("aisle") !== undefined ? { aisle: cell("aisle") } : {}),
    };

    let validated: MerchantProductInput;
    try {
      validated = validateProduct(candidate, services, false);
    } catch (e) {
      problems.push({ line, reason: e instanceof Error ? e.message : "That row could not be read" });
      return;
    }

    // Within the file. Two rows naming one product means one of the two prices
    // is wrong and there is no way to tell which, so neither is guessed at.
    const key = validated.name!.toLowerCase();
    const earlier = seen.get(key);
    if (earlier !== undefined) {
      problems.push({ line, reason: `"${validated.name}" is already on line ${earlier}. Remove one of them.` });
      return;
    }
    seen.set(key, line);

    products.push({
      name: validated.name!, price: validated.price!,
      category: validated.category!, available: validated.available!,
      description: validated.description ?? null, aisle: validated.aisle ?? null,
    });
  });

  return { products, problems };
}

/** The file a merchant is given to fill in, so the columns are never guessed. */
export function importTemplate(): string {
  const example = [
    ["Rice, 2kg", "49.99", "Grocery", "true", "Long grain white rice", "Pantry"],
    ['Chips, salt & vinegar 125g', "14.50", "Grocery", "true", "", "Snacks"],
  ];
  const quote = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [IMPORT_COLUMNS.join(","), ...example.map((r) => r.map(quote).join(","))].join("\n") + "\n";
}

/** The categories this store may actually use, for the error message and the UI. */
export function allowedCategories(services: string[]): string[] {
  return Object.keys(MERCHANT_CATEGORIES).filter(
    (c) => services.includes(MERCHANT_CATEGORIES[c as keyof typeof MERCHANT_CATEGORIES]),
  );
}
