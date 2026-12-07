"use client";

import dynamic from "next/dynamic";

// Shown only once a watch has earned: split out of the player's first load.
export const QuizRetrySection = dynamic(() =>
  import("./quiz-retry-section").then((m) => m.QuizRetrySection),
);
