/** Shown while a dashboard page's code loads; each page then shows its own skeletons. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="grid gap-4">
      <div className="skeleton h-8 w-48" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-20" />)}</div>
      <div className="skeleton h-72" />
    </div>
  );
}
