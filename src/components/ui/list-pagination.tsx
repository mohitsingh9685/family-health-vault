import Link from "next/link";

const linkClass = "rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-teal-800 hover:bg-slate-50";

export default function ListPagination({
  page,
  previous,
  next,
}: {
  page: number;
  previous?: string;
  next?: string;
}) {
  if (!previous && !next) return null;

  return (
    <nav aria-label="Pagination" className="flex items-center justify-end gap-3 px-5 py-4">
      {previous && <Link className={linkClass} href={previous}>Previous</Link>}
      <span className="text-sm text-slate-600">Page {page}</span>
      {next && <Link className={linkClass} href={next}>Next</Link>}
    </nav>
  );
}
