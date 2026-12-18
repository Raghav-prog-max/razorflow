import Link from "next/link";
import { ApiReference, DOC_SECTIONS } from "@/components/app/api-reference";

export default function DashboardDocsPage() {
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-faint"><Link href="/dashboard/developers" className="hover:text-fg">Developers</Link> / <span className="text-muted">API reference</span></nav>
      <h1 className="mb-6 text-[22px] font-semibold tracking-tight">API reference</h1>
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_180px]">
        <ApiReference />
        <nav aria-label="On this page" className="hidden xl:block">
          <ul className="sticky top-20 grid gap-1.5 text-[13px]">{DOC_SECTIONS.map(([id, t]) => <li key={id}><a href={`#${id}`} className="text-muted hover:text-fg">{t}</a></li>)}</ul>
        </nav>
      </div>
    </>
  );
}
