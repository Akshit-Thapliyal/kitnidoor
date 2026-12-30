export function RouteBadge({ code, color }: { code: string; color: string }) {
  return (
    <span className="route-badge" style={{ backgroundColor: color }}>
      {code}
    </span>
  );
}
