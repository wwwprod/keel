const MAP: Record<string, [string, string]> = {
  processing: ['Preparing', 'bg-[#E8EEF5] text-[#244A73]'],
  shipped: ['On the way', 'bg-[#E3EFE7] text-[#1F5A3A]'],
  delivered: ['Delivered', 'bg-stone text-ink'],
  backordered: ['Backordered', 'bg-[#F6EBD6] text-[#7A5410]'],
  cancelled: ['Cancelled', 'bg-[#F6E3DF] text-[#8C2F1C]'],
};

export function StatusPill({ status }: { status: string }) {
  const [label, cls] = MAP[status] ?? [status, 'bg-stone'];
  return <span className={`rounded-full px-2.5 py-1 text-[12.5px] font-medium ${cls}`}>{label}</span>;
}
