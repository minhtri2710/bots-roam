// Whether the door's sheet is open on this page: the voice at a session's own composer is quiet then.
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { botsPlugin } from "../plugin.ts";

export const DoorShown = plugin(botsPlugin.name).pageSlot<boolean>("door-shown", { initial: false });
