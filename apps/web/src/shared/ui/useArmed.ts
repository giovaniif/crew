import { useEffect, useState } from "react";

const ARMED_MS = 8000;

export function useArmed(onArmed?: (armed: boolean) => void): [boolean, (next: boolean) => void] {
  const [armed, setState] = useState(false);
  const setArmed = (next: boolean) => {
    setState(next);
    onArmed?.(next);
  };
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), ARMED_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return [armed, setArmed];
}
