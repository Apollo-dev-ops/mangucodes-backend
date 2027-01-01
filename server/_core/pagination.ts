// Small pagination helper used by list procedures.

export type PageParams = { page?: number; pageSize?: number };

export type PageResult<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export function normalizePage(params?: PageParams, defaultPageSize = 20, maxPageSize = 100): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, Math.floor(params?.page ?? 1));
  const pageSize = Math.min(maxPageSize, Math.max(1, Math.floor(params?.pageSize ?? defaultPageSize)));
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

export function toPage<T>(items: T[], total: number, page: number, pageSize: number): PageResult<T> {
  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
