export const newId = (before: string[] | null, now: string[]) => (before ? now.find((id) => !before.includes(id)) : undefined);
