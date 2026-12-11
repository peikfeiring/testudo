export function CoordinateInputs({
  x,
  y,
  onX,
  onY,
}: {
  x: string
  y: string
  onX: (x: string) => void
  onY: (y: string) => void
}) {
  return (
    <span className="coordinate-inputs">
      <input
        type="number"
        min={-400}
        max={400}
        placeholder="x"
        aria-label="x coordinate"
        value={x}
        onChange={(event) => onX(event.target.value)}
        required
      />
      <input
        type="number"
        min={-400}
        max={400}
        placeholder="y"
        aria-label="y coordinate"
        value={y}
        onChange={(event) => onY(event.target.value)}
        required
      />
    </span>
  )
}
