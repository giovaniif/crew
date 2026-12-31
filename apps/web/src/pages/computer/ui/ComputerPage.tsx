import type { State } from "@/entities/yard";
import { ComputerView } from "@/features/computer";
import { MenuButton } from "@/shared/ui";

export function ComputerPage({ state }: { state: State }) {
  return (
    <ComputerView
      state={state}
      title={
        <>
          <MenuButton />
          <h1>Computer</h1>
        </>
      }
    />
  );
}
