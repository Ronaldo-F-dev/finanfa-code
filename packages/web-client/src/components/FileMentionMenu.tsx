export function FileMentionMenu({
  files,
  selected,
  onPick,
}: {
  readonly files: string[];
  readonly selected: number;
  readonly onPick: (file: string) => void;
}) {
  if (files.length === 0) return null;

  return (
    <div className="mention-menu">
      {files.map((file, i) => (
        <button
          type="button"
          key={file}
          className={`mention-item ${i === selected ? "mention-item-selected" : ""}`}
          // mousedown, not click: the textarea must not lose the focus.
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(file);
          }}
        >
          @{file}
        </button>
      ))}
    </div>
  );
}
