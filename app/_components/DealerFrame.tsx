// Shows the ONE Victory dealer screens (public/ov/index.html) inside TAN-AI Office.
// The page loads its data from /api/ov, which checks this person's login and scope.
export default function DealerFrame({ tab, tall }: { tab: string; tall?: boolean }) {
  return (
    <iframe
      key={tab}
      className={`ovframe${tall ? ' tall' : ''}`}
      src={`/ov/index.html?tab=${encodeURIComponent(tab)}&bare=1`}
      title="ONE Victory dealer performance"
    />
  )
}
