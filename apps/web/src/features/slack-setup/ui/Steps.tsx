export function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol className="slack-progress" aria-label="Steps">
      {steps.map((label, i) => (
        <li key={label} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}
