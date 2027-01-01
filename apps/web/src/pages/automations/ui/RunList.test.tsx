import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { cardStatus } from "@/entities/automation";
import { type Actions, initial } from "@/entities/yard";
import type { Automation } from "@/shared/api";
import { RunList } from "./RunList";

const automation = { id: "a1", name: "TEST-patrol", enabled: true, schedule: { kind: "manual" } } as Automation;
const render = (a: Automation) =>
  renderToStaticMarkup(<RunList name={a.name} runs={[]} status={cardStatus(a, [], 2000)} state={initial} actions={{} as Actions} now={2000} />);

test("an automation that could not start says why on its page, instead of having no runs", () => {
  const failed = { ...automation, lastRun: { at: 1000, outcome: "failed", reason: "the folder is busy" } } as Automation;
  expect(render(failed)).toContain("the folder is busy");
  expect(render(failed)).not.toContain("No runs yet");
  expect(render(automation)).toContain("No runs yet");
});
