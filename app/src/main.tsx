import "@fontsource-variable/hanken-grotesk";
import "./style.css";
import { render } from "preact";
import { tab, type Tab } from "./state";
import { fitScreen } from "./screen";
import { detector } from "./vision/detector";
import { Count } from "./ui/count";
import { History } from "./ui/history";
import { SettingsPage } from "./ui/settings";
import { Icon } from "./ui/icons";

const TABS: [Tab, string][] = [["count", "Count"], ["history", "History"], ["settings", "Settings"]];
function App() {
  return <>
    {tab.value === "count" ? <Count /> : tab.value === "history" ? <History /> : <SettingsPage />}
    <nav class="tabs" aria-label="Main">{TABS.map(([t, n]) => <button aria-current={tab.value === t ? "page" : undefined} onClick={() => (tab.value = t)}><Icon n={t} />{n}</button>)}</nav>
  </>;
}
fitScreen();
render(<App />, document.getElementById("app")!);
detector.load();
if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => {});
