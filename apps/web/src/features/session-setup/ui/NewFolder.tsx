import { type FormEvent, useState } from "react";
import { tilde } from "@/shared/lib";
import { folderNameProblem, joinPath } from "../lib/newFolder";

export function NewFolder(props: { base: string; home: string; busy: boolean; error: string; create(path: string): void; onEdit(): void; onBack(): void }) {
  const [name, setName] = useState("");
  const typed = name.trim();
  const problem = folderNameProblem(typed);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (typed && !problem && !props.busy) props.create(joinPath(props.base, typed));
  };
  return (
    <form className="new-folder" onSubmit={submit}>
      <input
        className="menu-search"
        autoFocus
        placeholder="Name of the new folder"
        aria-label="New folder name"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          props.onEdit();
        }}
        spellCheck={false}
      />
      <div className="picker-empty">In {tilde(props.base, props.home)}</div>
      {(problem || props.error) && (
        <div className="picker-empty new-folder-error" role="alert">
          {problem ?? props.error}
        </div>
      )}
      <div className="row new-folder-actions">
        <button type="button" className="btn btn-small" disabled={props.busy} onClick={props.onBack}>
          Back
        </button>
        <button type="submit" className="btn-primary btn-small" disabled={!typed || !!problem || props.busy}>
          {props.busy ? "Creating…" : "Create"}
        </button>
      </div>
    </form>
  );
}
