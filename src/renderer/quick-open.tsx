import { useEffect, useId, useMemo, useRef, useState } from "react";

import type { VaultDocument } from "../shared/contracts/vault";

const MAX_RESULTS = 12;

/** Folder and file name apart, so the name can stay visible when space runs out. */
export const splitDocumentPath = (
  relativePath: string,
): { folder: string; name: string } => {
  const slash = relativePath.lastIndexOf("/");
  return slash === -1
    ? { folder: "", name: relativePath }
    : {
        folder: relativePath.slice(0, slash + 1),
        name: relativePath.slice(slash + 1),
      };
};

export const quickOpenMatches = (
  documents: readonly VaultDocument[],
  query: string,
): VaultDocument[] => {
  const needle = query.trim().toLocaleLowerCase();
  return documents
    .filter(
      (candidate) =>
        !needle ||
        candidate.title.toLocaleLowerCase().includes(needle) ||
        candidate.relativePath.toLocaleLowerCase().includes(needle),
    )
    .slice(0, MAX_RESULTS);
};

/**
 * Go to file, as a real modal: a `<dialog>` opened with showModal(), so the
 * rest of the window is inert and Tab stays inside, Escape closes it, and
 * focus returns to whatever opened it. The field is a combobox that owns a
 * listbox; the highlighted result is its active descendant.
 */
export const QuickOpen = ({
  documents,
  hint,
  initialQuery = "",
  onClose,
  onOpen,
}: {
  documents: readonly VaultDocument[];
  hint?: string;
  initialQuery?: string;
  onClose: () => void;
  onOpen: (relativePath: string) => void;
}): React.JSX.Element => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const results = useMemo(
    () => quickOpenMatches(documents, query),
    [documents, query],
  );
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialog.open) dialog.showModal();
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      if (dialog.open) dialog.close();
      // The opener may have gone (a compact drawer closed); then focus
      // lands on the document, which is where the chosen note opens.
      if (opener?.isConnected && opener.offsetParent !== null) {
        opener.focus({ preventScroll: true });
      } else {
        document.getElementById("document")?.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    document
      .getElementById(`${listId}-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId]);

  const choose = (relativePath: string | undefined): void => {
    if (!relativePath) return;
    onCloseRef.current();
    onOpen(relativePath);
  };

  const activeOption =
    results.length > 0 ? `${listId}-option-${activeIndex}` : undefined;

  return (
    <dialog
      aria-labelledby={`${listId}-title`}
      className="quick-open-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onCloseRef.current();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
      }}
      ref={dialogRef}
    >
      <div className="quick-open-heading">
        <div>
          <p className="section-label">Go to file</p>
          <h2 id={`${listId}-title`}>Quick open</h2>
        </div>
        <button type="button" onClick={() => onCloseRef.current()}>
          Close
        </button>
      </div>
      <input
        aria-activedescendant={activeOption}
        aria-autocomplete="list"
        aria-controls={`${listId}-list`}
        aria-expanded={results.length > 0}
        aria-label="Search files by title or path"
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="go"
        placeholder="Search files by title or path"
        ref={inputRef}
        role="combobox"
        spellCheck={false}
        type="text"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((current) =>
              Math.min(current + 1, Math.max(results.length - 1, 0)),
            );
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((current) => Math.max(current - 1, 0));
          } else if (event.key === "Enter") {
            event.preventDefault();
            choose(results[activeIndex]?.relativePath);
          }
        }}
      />
      {hint && (
        <p className="quick-open-hint" aria-hidden="true">
          {hint}
        </p>
      )}
      <p className="visually-hidden" role="status">
        {results.length === 0
          ? "No files match that search."
          : `${results.length} ${results.length === 1 ? "file" : "files"}`}
      </p>
      <ul
        aria-label="Files"
        className="quick-open-results"
        id={`${listId}-list`}
        role="listbox"
      >
        {results.length > 0 ? (
          results.map((candidate, index) => {
            const { folder, name } = splitDocumentPath(candidate.relativePath);
            return (
              <li
                aria-selected={index === activeIndex}
                className={index === activeIndex ? "is-active" : undefined}
                id={`${listId}-option-${index}`}
                key={candidate.relativePath}
                role="option"
                onClick={() => choose(candidate.relativePath)}
                onPointerMove={() => setActiveIndex(index)}
              >
                <strong>{candidate.title}</strong>
                <span className="quick-open-path">
                  {folder && (
                    <span className="quick-open-folder">
                      {/* Left-to-right marks keep the slashes in place when
                          the folder is truncated from its start. */}
                      {`‎${folder}‎`}
                    </span>
                  )}
                  <span className="quick-open-name">{name}</span>
                </span>
              </li>
            );
          })
        ) : (
          <li className="quick-open-empty" role="presentation">
            No files match that search.
          </li>
        )}
      </ul>
    </dialog>
  );
};
