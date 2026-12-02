"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { modelTasks, routeChoices, type RouteChoiceRow } from "../../../../lib/models/rules";
import type { TaskRouteRecord } from "../../../../lib/models/store";
import { saveRoutes, type ModelActionState } from "./actions";

const initialState: ModelActionState = null;

const selectClass =
  "h-10 w-full min-w-40 rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function RouteForm({
  rows,
  routes,
}: {
  rows: readonly RouteChoiceRow[];
  routes: readonly TaskRouteRecord[];
}) {
  const [state, action, pending] = useActionState(saveRoutes, initialState);
  const formKey = routes.map((route) => `${route.stage}:${route.tier}:${route.modelId}`).join("|");

  return (
    <form key={formKey} action={action} className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-text-muted">
              <th className="px-2 py-2 font-medium">Task</th>
              <th className="px-2 py-2 font-medium">Draft</th>
              <th className="px-2 py-2 font-medium">Final</th>
            </tr>
          </thead>
          <tbody>
            {modelTasks.map((task) => (
              <tr key={task.stage} className="border-t border-border">
                <th scope="row" className="px-2 py-3 text-left font-medium text-text">
                  <span className="block">{task.label}</span>
                  <span className="block text-xs font-normal text-text-muted">{task.modality}</span>
                </th>
                {(["draft", "final"] as const).map((tier) => {
                  const selected =
                    routes.find((route) => route.stage === task.stage && route.tier === tier)?.modelId ?? null;
                  const choices = routeChoices(rows, task.modality, selected);
                  const fieldId = `route-${task.stage}-${tier}`;
                  return (
                    <td key={tier} className="px-2 py-3 align-top">
                      <label htmlFor={fieldId} className="sr-only">
                        {task.label} {tier}
                      </label>
                      <select
                        id={fieldId}
                        name={`route.${task.stage}.${tier}`}
                        defaultValue={selected ?? ""}
                        className={selectClass}
                      >
                        <option value="">Not chosen</option>
                        {choices.map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save routes"}
      </PrimaryButton>
    </form>
  );
}
