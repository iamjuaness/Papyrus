import { useEffect, useState } from "react";
import { readingStats, type Stats as Data } from "../library/api";
import { lastDays, localDay, streak } from "../reader/habit";
import styles from "./SettingsScreen.module.css";

const GOALS = [0, 10, 15, 20, 30, 45, 60];
const SHOWN = 14;

const savedGoal = () => {
  const goal = Number(localStorage.getItem("stats.goal") ?? 15);
  return GOALS.includes(goal) ? goal : 15;
};

export function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const weekday = new Intl.DateTimeFormat("es", { weekday: "narrow" });

/** Time read, the daily goal and the run of days that met it. */
export function Stats() {
  const [data, setData] = useState<Data | null>(null);
  const [goal, setGoal] = useState(savedGoal);

  useEffect(() => {
    readingStats().then(setData, () => {});
  }, []);

  if (!data) return null;
  const seconds = new Map(data.days.map((d) => [d.day, d.seconds]));
  const today = seconds.get(localDay()) ?? 0;
  const total = data.days.reduce((sum, d) => sum + d.seconds, 0);
  const days = lastDays(SHOWN);
  const top = Math.max(goal * 60, 60, ...days.map((d) => seconds.get(d) ?? 0));
  const year = String(new Date().getFullYear());
  const finished = data.finished.find(([y]) => y === year)?.[1] ?? 0;
  // Without a goal, any reading keeps the run.
  const run = streak(data.days, Math.max(goal * 60, 60));

  return (
    <div className={styles.stats}>
      <dl>
        <div>
          <dt>Hoy</dt>
          <dd>{duration(today)}</dd>
        </div>
        <div>
          <dt>Racha</dt>
          <dd>
            {run} {run === 1 ? "día" : "días"}
          </dd>
        </div>
        <div>
          <dt>Libros terminados en {year}</dt>
          <dd>{finished}</dd>
        </div>
        <div>
          <dt>Tiempo total</dt>
          <dd>{duration(total)}</dd>
        </div>
      </dl>
      <ol className={styles.chart} aria-label={`Lectura de los últimos ${SHOWN} días`}>
        {days.map((day) => {
          const value = seconds.get(day) ?? 0;
          const name = `${day}: ${duration(value)}`;
          return (
            <li key={day} title={name} aria-label={name}>
              <span
                data-met={(goal > 0 && value >= goal * 60) || undefined}
                style={{ height: `${(value / top) * 100}%` }}
              />
              <small>{weekday.format(new Date(`${day}T12:00`))}</small>
            </li>
          );
        })}
      </ol>
      <label>
        Meta diaria{" "}
        <select
          value={goal}
          onChange={(event) => {
            const next = Number(event.target.value);
            localStorage.setItem("stats.goal", String(next));
            setGoal(next);
          }}
        >
          {GOALS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? "Sin meta" : `${minutes} minutos`}
            </option>
          ))}
        </select>
      </label>
      <p className={styles.hint}>
        Solo cuenta el tiempo con un libro abierto a la vista y actividad reciente.
      </p>
    </div>
  );
}
