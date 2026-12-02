"use client";

import { ACCESS_PRESETS, presetFor } from "@/lib/scene/access";
import { LIMITS, type AccessRequirement, type DisplayUnit } from "@/lib/scene/types";

import { LengthField } from "../LengthField";
import { SelectField } from "./fields";

/** The starting depth for a new requirement. A preference the user edits, not a standard. */
const NEW_DEPTH_MM = 600;

type Props = {
  access: AccessRequirement[];
  unit: DisplayUnit;
  onChange: (access: AccessRequirement[]) => void;
};

export function AccessEditor({ access, unit, onChange }: Props) {
  const replace = (index: number, next: AccessRequirement) =>
    onChange(access.map((entry, i) => (i === index ? next : entry)));

  return (
    <fieldset className="space-y-2">
      <legend className="label">Space you need to use it</legend>
      {access.length === 0 && <p className="text-xs text-muted">None set for this item.</p>}
      {access.map((requirement, index) => {
        const preset = presetFor(requirement.faces);
        return (
          <div key={index} className="rounded-xs border border-line bg-sheet p-2">
            <div className="grid grid-cols-[1fr_6rem] gap-1.5">
              <SelectField
                label={`Side ${index + 1}`}
                value={preset?.value ?? "custom"}
                options={[
                  ...ACCESS_PRESETS,
                  ...(preset ? [] : [{ value: "custom", label: requirement.faces.join(" or ") }]),
                ]}
                onChange={(value) => {
                  const chosen = ACCESS_PRESETS.find((p) => p.value === value);
                  if (chosen) replace(index, { ...requirement, faces: [...chosen.faces] });
                }}
              />
              <LengthField label="Depth" unit={unit} range={LIMITS.accessDepth}
                valueMm={requirement.depth_mm}
                onCommit={(depth_mm) => replace(index, { ...requirement, depth_mm })} />
            </div>
            <button type="button" className="mt-1 cursor-pointer text-xs text-conflict underline"
              onClick={() => onChange(access.filter((_, i) => i !== index))}>
              Remove space {index + 1}
            </button>
          </div>
        );
      })}
      <button type="button" className="btn w-full"
        disabled={access.length >= LIMITS.accessPerItem}
        onClick={() => onChange([...access, { faces: ["front"], depth_mm: NEW_DEPTH_MM }])}>
        Add access space
      </button>
      <p className="text-xs text-muted">The front is the side marked with a line on the plan.</p>
    </fieldset>
  );
}
