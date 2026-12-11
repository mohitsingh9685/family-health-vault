export const listPageSize = 25;

export function parseListPage(value: string | string[] | undefined) {
  const page = typeof value === "string" && /^[1-9][0-9]*$/.test(value) ? Number(value) : 1;
  return Number.isSafeInteger(page) && (page - 1) * listPageSize <= 2_147_483_647 ? page : 1;
}
