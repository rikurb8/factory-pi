// The runs kind on the page: its title and icon, its one view (`runs-view.tsx`) with its piece of the address, its
// texts. The same for the plan kind (`plan-view.tsx`), and the menu item that starts a plan (`plan-start.ts`).
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { EditSquareIcon, HistoryIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { PlanKind, PlanView, RunsKind, RunsView } from "./contract.ts";
import { messages } from "./messages.ts";
import { planSomething } from "./plan-start.ts";
import { PLAN_READ, PlanScreen } from "./plan-view.tsx";
import { RunsRoute } from "./runs-route.ts";
import { RUNS_READ, RunsScreen } from "./runs-view.tsx";

export default defineFacet((host, self) => {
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
	thingPage(self, PlanKind, {
		title: messages.message("planTitle"),
		icon: EditSquareIcon,
		views: [
			{ id: PlanView, title: messages.message("planView"), area: "main", component: PlanScreen, read: PLAN_READ },
		],
	});
	planSomething(host);
	self.contribute(Translations, messages.translations);
});
