/* Chat view-model types (the only shapes chat components know about). */
import type { Icon } from "~/components/Icon";

export type IconName = Parameters<typeof Icon>[0]["name"];

export type * from "~/core/chat/types";
