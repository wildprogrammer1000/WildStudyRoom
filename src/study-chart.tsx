import type { StudySummary } from "./save-receipt";

export function StudyChart({ summary }: { summary: StudySummary }) {
  const { total, fraction, rows, empty } = summary;
  const background = empty
    ? "#e7e4ef"
    : `conic-gradient(${rows[0].color} ${fraction}turn, ${rows[1].color} 0)`;
  return (
    <section className="study-chart" aria-label="오늘의 공부">
      <div className="study-chart-title">
        <h3>오늘의 공부</h3>
        <span>총 이용 {total}</span>
      </div>
      <div className="study-pie" aria-hidden="true" style={{ background }} />
      {rows.map(({ label, color, time, percent }) => (
        <div className="study-slice" key={label}>
          <i style={{ backgroundColor: color }} />
          <span>{label}</span>
          <small>{percent}%</small>
          <strong>{time}</strong>
        </div>
      ))}
    </section>
  );
}
