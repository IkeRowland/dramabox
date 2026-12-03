const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

export type OperationsPeriod = {
  from: string;
  to: string;
  start: string;
  end: string;
};

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isDay(value: string | undefined): value is string {
  if (!value || !dayPattern.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function firstQuery(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw.trim().slice(0, 200) : "";
}

export function operationsPeriod(input: {
  from?: string;
  to?: string;
  now?: Date;
}): OperationsPeriod {
  const now = input.now ?? new Date();
  const today = utcDay(now);
  const weekStart = utcDay(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6)),
  );
  let from = isDay(input.from) ? input.from : weekStart;
  let to = isDay(input.to) ? input.to : today;
  if (from > to) {
    const swap = from;
    from = to;
    to = swap;
  }
  const end = new Date(`${to}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return {
    from,
    to,
    start: `${from}T00:00:00.000Z`,
    end: end.toISOString(),
  };
}
