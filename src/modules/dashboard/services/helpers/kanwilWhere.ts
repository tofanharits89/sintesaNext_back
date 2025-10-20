export function getKanwilFilter(kanwil?: string | null, alias?: string) {
  if (!kanwil || kanwil === "all") return "";
  const prefix = alias ? `${alias}.` : "";
  return ` AND ${prefix}kdkanwil = '${kanwil}'`;
}
