import type { RtkRow } from "@/shared/api";

export type Sum = { commands: number; input: number; output: number; saved: number };

export function total(rows: RtkRow[]): Sum {
  return rows.reduce(
    (sum, row) => ({
      commands: sum.commands + row.commands,
      input: sum.input + row.input,
      output: sum.output + row.output,
      saved: sum.saved + row.saved,
    }),
    { commands: 0, input: 0, output: 0, saved: 0 },
  );
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export const tokens = (n: number) => compact.format(n);

export const share = (sum: Sum) => `${sum.input ? Math.round((sum.saved / sum.input) * 100) : 0}%`;
