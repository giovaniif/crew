import { createRoot } from "react-dom/client";
import { App } from "./App";
import { phonePage } from "./mobile";
import { PhoneWelcome } from "./PhoneWelcome";
import { reserveScrollbars } from "./scrollbars";
import "./styles.css";

// The Mac app's window has a sidebar material behind the page (main.rs):
// the sidebar goes clear to show it, and everything else stays as it is.
// Other windows never set the flag, so their sidebar keeps its colour.
if ((window as any).__CREW_GLASS__ === true) document.documentElement.classList.add("glass");
if ((window as any).__CREW_MAC_OVERLAY__ === true) document.documentElement.classList.add("mac-overlay");

reserveScrollbars();

// The setup QR code lands here on the iPhone: hand over to the app, not the whole UI.
const phone = phonePage(location.href);
createRoot(document.getElementById("root")!).render(phone ? <PhoneWelcome {...phone} /> : <App />);
