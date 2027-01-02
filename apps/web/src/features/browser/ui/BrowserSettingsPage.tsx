import { SelectPicker } from "@/shared/ui";
import { type BrowserSettings, DEFAULT_PROFILE, SEARCH_ENGINES } from "../lib/settings";

export function BrowserSettingsPage({
  native,
  settings,
  onChange,
  onRemoveProfile,
  onClear,
  onDone,
}: {
  native: boolean;
  settings: BrowserSettings;
  onChange(next: BrowserSettings): void;
  onRemoveProfile(id: string): void;
  onClear(): void;
  onDone(): void;
}) {
  return (
    <div className="browser-settings">
      <header>
        <h2>Browser settings</h2>
        <button type="button" className="btn-primary" onClick={onDone}>
          Done
        </button>
      </header>
      <div className="browser-field">
        <span>Search engine</span>
        <SelectPicker label="Search engine" value={settings.search} onChange={(search) => onChange({ ...settings, search })} options={SEARCH_ENGINES} />
      </div>
      <label className="browser-field">
        <span>Home page</span>
        <input value={settings.home} placeholder="https://example.com" onChange={(e) => onChange({ ...settings, home: e.target.value })} />
      </label>
      {native && (
        <>
          <h3>Profiles</h3>
          <ul>
            {settings.profiles.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                {p.id !== DEFAULT_PROFILE.id && (
                  <button type="button" className="btn" onClick={() => onRemoveProfile(p.id)}>
                    Delete
                  </button>
                )}
              </li>
            ))}
          </ul>
          <h3>Privacy</h3>
          <button type="button" className="btn" onClick={onClear}>
            Clear this profile's browsing data
          </button>
        </>
      )}
    </div>
  );
}
