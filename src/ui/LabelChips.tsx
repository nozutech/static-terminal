import type { Label } from "../session/types";

export function LabelChips({
  labels,
  onRemove,
}: {
  labels: readonly Label[];
  onRemove?: (id: string) => void;
}) {
  if (labels.length === 0) return null;
  return (
    <ul className="tab-labels">
      {labels.map((label) => (
        <li key={label.id} className="tab-label">
          <span>{label.text}</span>
          {onRemove ? (
            <button
              type="button"
              className="tab-label-remove"
              aria-label={`Quitar etiqueta ${label.text}`}
              onClick={(event) => {
                event.stopPropagation();
                onRemove(label.id);
              }}
            >
              ×
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
