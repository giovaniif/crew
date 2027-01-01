import { hostName, type State } from "@/entities/yard";
import { MobileSetup } from "@/features/mobile-setup";
import { phoneTargets } from "@/shared/lib";

export function PhoneSettings({ state }: { state: State }) {
  return (
    <MobileSetup
      mobile={state.mobile}
      targets={phoneTargets(
        [
          { id: "local", name: hostName(state, "local"), mobile: state.mobile },
          ...state.hosts.map((h) => ({ id: h.id, name: h.name, mobile: state.hostMobile[h.id] })),
        ],
        location.origin,
      )}
    />
  );
}
