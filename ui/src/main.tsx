import { createRoot } from "react-dom/client";
import { App } from "./App";
import { phonePage } from "./mobile";
import { PhoneWelcome } from "./PhoneWelcome";
import "./styles.css";

if ((window as any).__CREW_GLASS__ === true) document.documentElement.classList.add("glass");
if ((window as any).__CREW_MAC_OVERLAY__ === true) document.documentElement.classList.add("mac-overlay");

const phone = phonePage(location.href);
createRoot(document.getElementById("root")!).render(phone ? <PhoneWelcome {...phone} /> : <App />);
