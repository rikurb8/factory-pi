// A method's answer loaded for a view (`useLoad`): asked when the component mounts and again when what it asks for
// (`key`) changes or the reader asks (`reload`), through the component's `useAction` in a context aborted when the
// key changes or the component leaves. An answer that comes after that is dropped. For what is read now and follows
// nothing: Factory's files change without telling Pi, so the view reads them when asked.
import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type Owned, useAction } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useEffectEvent, useState } from "react";

/** What a load answered so far, for the key now. */
export type Loaded<T> = {
	/** The last answer; `undefined` before the first, and after a refusal. */
	readonly value: T | undefined;
	/** The last refusal's words; `undefined` while there is none. */
	readonly error: string | undefined;
	/** Whether a read is out. */
	readonly loading: boolean;
	/** Reads again; what is shown stays until the answer. */
	readonly reload: () => void;
};

/** What a load keeps: the key and the round it answered, and its answer or its refusal. */
type Kept<T> = { readonly key: string; readonly round: number; readonly value?: T; readonly error?: string };

/**
 * What `load` answers for `key` (`undefined`: nothing to load), on the object `of` names (kept held while a read is
 * out). `load` is the render's latest: only `key` and `reload` ask again.
 */
export function useLoad<T>(
	of: Owned | undefined,
	key: string | undefined,
	load: (ctx: Context) => Promise<T>,
): Loaded<T> {
	const action = useAction(of);
	const [round, setRound] = useState(0);
	const [kept, setKept] = useState<Kept<T>>();
	const ask = useEffectEvent(action.overlap);
	const read = useEffectEvent(load);
	useEffect(() => {
		if (key === undefined) return;
		const aborted = new AbortController();
		void ask((ctx) => read(withAbortSignal(aborted.signal, ctx))).then((result) => {
			if (aborted.signal.aborted) return;
			// A refusal shows alone: what was read before may no longer be the reader's to see.
			setKept(result.kind === "done" ? { key, round, value: result.value } : { key, round, error: result.error });
		});
		return () => aborted.abort();
	}, [key, round]);
	const reload = useCallback(() => setRound((before) => before + 1), []);
	const mine = kept?.key === key ? kept : undefined;
	return {
		value: mine?.value,
		error: mine?.error,
		loading: key !== undefined && mine?.round !== round,
		reload,
	};
}
