// One-time cutover for the delivery calendar, shared by both units.
export const drawStart = (month: string) => month === '2026-12-01' ? '2026-12-14' : month;
