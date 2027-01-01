import { createRoot } from "react-dom/client";
import { PhoneWelcome } from "@/pages/phone-welcome";
import { phonePage, reserveScrollbars } from "@/shared/lib";
import { App } from "./ui/App";
import "./styles/styles.css";
import "./styles/pages.css";

if ((window as any).__CREW_GLASS__ === true) document.documentElement.classList.add("glass");
if ((window as any).__CREW_MAC_OVERLAY__ === true) document.documentElement.classList.add("mac-overlay");

reserveScrollbars();

const phone = phonePage(location.href);
createRoot(document.getElementById("root")!).render(phone ? <PhoneWelcome {...phone} /> : <App />);
