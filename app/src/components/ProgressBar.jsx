export default function ProgressBar({ value, max, label, text }) {
  const width = max ? Math.round((value / max) * 100) : 0;
  return (
    <div className="bar" role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text}>
      <span style={{ width: `${width}%` }} />
    </div>
  );
}
