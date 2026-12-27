import { botsPlugin } from "../plugin.ts";
import type { Post } from "./push/post.ts";

/**
 * What sends in place of `post`. For tests, which must reach no push service: only another plugin's server code can
 * contribute one, never a setting or a page.
 */
export const PushTransport = botsPlugin.registry<Post, Post | undefined>("push-transport", { version: 1 });
