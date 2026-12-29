import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Lets the Claude connector run the app's ordinary actions as the person who connected it,
 * so every permission check applies exactly as it does on screen.
 */
const person = new AsyncLocalStorage<string>();
export const actingAs = () => person.getStore();
export const actAs = <T>(userId: string, run: () => Promise<T>) => person.run(userId, run);
