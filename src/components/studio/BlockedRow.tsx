export function BlockedRow({
  reason,
  href,
  linkLabel,
}: {
  reason: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div role="status" className="flex flex-col gap-2">
      <p className="text-sm">{reason}</p>
      <a href={href} className="text-sm font-medium underline">
        {linkLabel}
      </a>
    </div>
  );
}
