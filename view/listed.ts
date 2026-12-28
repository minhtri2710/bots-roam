// The jobs that "Needs you" shows beside a page of the Bots app, so that the page doesn't have them a second time.
import { createContext } from "react";

export const ListedJobs = createContext<readonly [readonly string[], (jobs: readonly string[]) => void]>([
	[],
	() => {},
]);
