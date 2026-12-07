import styles from "./ReaderScreen.module.css";
import { NATURAL } from "./speech";
import type { Sleep, useVoice } from "./useVoice";

type Props = {
  voice: ReturnType<typeof useVoice>;
  rate: number;
  onRate: (rate: number) => void;
};

const RATES = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];

const SLEEPS: Record<Sleep, string> = {
  off: "Sin apagado",
  chapter: "Al acabar el capítulo",
  "15": "En 15 minutos",
  "30": "En 30 minutos",
  "45": "En 45 minutos",
  "60": "En 1 hora",
};

/** The controls of reading aloud. */
export function VoiceBar({ voice, rate, onRate }: Props) {
  const playing = voice.state === "playing";
  return (
    <div className={styles.voice} role="group" aria-label="Lectura en voz alta">
      <button type="button" aria-label="Frase anterior" onClick={() => voice.skip(-1)}>
        ⏮
      </button>
      <button
        type="button"
        className="primary"
        title="Pausar o seguir (Espacio)"
        onClick={voice.toggle}
      >
        {playing ? "⏸ Pausa" : "▶ Seguir"}
      </button>
      <button type="button" aria-label="Frase siguiente" onClick={() => voice.skip(1)}>
        ⏭
      </button>
      <button type="button" onClick={voice.stop}>
        ⏹ Detener
      </button>
      <select
        aria-label="Voz"
        value={voice.voice}
        onChange={(event) => voice.chooseVoice(event.target.value)}
      >
        {voice.spanish && voice.natural && (
          <option value={NATURAL}>Natural: Daniela (Argentina)</option>
        )}
        {voice.voices.map((v) => (
          <option key={v.voiceURI} value={v.name}>
            {v.name} ({v.lang})
          </option>
        ))}
      </select>
      {voice.spanish && !voice.natural && (
        <button type="button" disabled={voice.installing} onClick={voice.install}>
          {voice.installing ? "Descargando…" : "Descargar voz natural (137 MB)"}
        </button>
      )}
      <select
        aria-label="Velocidad de la voz"
        value={rate}
        onChange={(event) => onRate(Number(event.target.value))}
      >
        {RATES.map((r) => (
          <option key={r} value={r}>
            {r}×
          </option>
        ))}
      </select>
      <select
        aria-label="Apagar la voz"
        value={voice.sleep}
        onChange={(event) => voice.setSleep(event.target.value as Sleep)}
      >
        {Object.entries(SLEEPS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
