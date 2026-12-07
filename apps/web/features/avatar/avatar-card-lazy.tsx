"use client";

import dynamic from "next/dynamic";

// /me sits at the 200 KB first-load gate: the avatar card loads as its own chunk.
export const AvatarCard = dynamic(() => import("./avatar-card").then((m) => m.AvatarCard));
