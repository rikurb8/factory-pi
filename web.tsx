// The runs kind on the page: its title and icon, its one view (`runs-view.tsx`) with its piece of the address, its
// texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { HistoryIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { RunsKind, RunsView } from "./contract.ts";
import { messages } from "./messages.ts";
import { RunsRoute } from "./runs-route.ts";
import { RUNS_READ, RunsScreen } from "./runs-view.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, RunsKind, {
		title: messages.message("kindTitle"),
		icon: HistoryIcon,
		views: [
			{
				id: RunsView,
				title: messages.message("view"),
				area: "main",
				component: RunsScreen,
				route: RunsRoute,
				read: RUNS_READ,
			},
		],
	});
	self.contribute(Translations, messages.translations);
});
