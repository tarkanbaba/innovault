export function RecordSkeleton() {
  return <div className="record-skeleton" role="status" aria-label="Kayıt yükleniyor" aria-busy="true"><div className="skeleton-heading"><span /><div><i /><i /></div></div><div className="skeleton-card">{[1, 2, 3, 4].map(row => <div key={row}><i /><i /></div>)}</div><span className="sr-only">Kayıt yükleniyor…</span></div>;
}
