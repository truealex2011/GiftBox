import { render } from "preact";
import "@fontsource-variable/onest";
import "./styles.css";
import "./play.css";
import { Host } from "./host/Host";
import { Play } from "./play/Play";
import { Stats } from "./Stats";
import { Landing } from "./Landing";

// no text selection, context menu or dragging anywhere except in text fields
const isField = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea");
addEventListener("selectstart", (e) => {
  if (!isField(e.target)) e.preventDefault();
});
addEventListener("contextmenu", (e) => {
  if (!isField(e.target)) e.preventDefault();
});
addEventListener("dragstart", (e) => e.preventDefault());

const path = location.pathname.replace(/\/+$/, "");
const Page = path === "/host" ? Host : path === "/play" ? Play : path === "/stats" ? Stats : Landing;
render(<Page />, document.getElementById("app")!);
