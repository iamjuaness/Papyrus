/** Five stars; picking the current rating again clears it. */
export function Stars({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div role="group" aria-label="Valoración">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          className="star"
          aria-label={star === 1 ? "1 estrella" : `${star} estrellas`}
          aria-pressed={value === star}
          onClick={() => onChange(value === star ? 0 : star)}
        >
          {star <= value ? "★" : "☆"}
        </button>
      ))}
    </div>
  );
}
