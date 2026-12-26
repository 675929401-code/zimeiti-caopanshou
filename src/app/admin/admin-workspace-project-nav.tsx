"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  WORKSPACE_PROJECT_GROUPS,
  WORKSPACE_PROJECT_NAVIGATION,
  type WorkspaceProjectId,
} from "@/lib/workspace-project-navigation";
import styles from "./admin-layout.module.css";

type Props = {
  project?: WorkspaceProjectId;
  visibleProjects: ReadonlySet<WorkspaceProjectId>;
  onSelect: (project: WorkspaceProjectId) => void;
};

// Selection reveals its path. Only an explicit toggle closes an open branch.
export function useAdminBranches(active?: string) {
  const [state, setState] = useState(() => ({
    active, open: new Set(active ? [active] : []),
  }));
  if (state.active !== active) {
    const open = new Set(state.open);
    if (active) open.add(active);
    setState({ active, open });
  }
  function toggle(key: string) {
    setState(previous => {
      const open = new Set(previous.open);
      if (open.has(key)) open.delete(key);
      else open.add(key);
      return { ...previous, open };
    });
  }
  return { open: state.open, toggle };
}

function groupedProjects(visibleProjects: ReadonlySet<WorkspaceProjectId>) {
  return WORKSPACE_PROJECT_GROUPS.map((group) => ({
    group,
    items: WORKSPACE_PROJECT_NAVIGATION.filter((item) => item.group === group && visibleProjects.has(item.id)),
  })).filter(({ items }) => items.length > 0);
}

export function AdminWorkspaceProjectNav({ project, visibleProjects, onSelect }: Props) {
  const groups = groupedProjects(visibleProjects);
  const currentGroup = groups.find(({ items }) => items.some((item) => item.id === project))?.group;
  const branches = useAdminBranches(currentGroup);

  return (
    <div className={styles.workspaceBranch} data-testid="admin-workspace-project-navigation">
      {groups.map(({ group, items }) => {
        const listId = `admin-workspace-group-${items[0].id}`;
        const expanded = branches.open.has(group);
        return (
          <div key={group} className={styles.workspaceGroup}>
            <button type="button" className={styles.groupToggle} aria-controls={listId}
              aria-expanded={expanded} data-current={group === currentGroup}
              onClick={() => branches.toggle(group)}
            >
              <span>{group}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            <ul id={listId} className={styles.projectItems} hidden={!expanded}>
              {items.map((item) => (
                <li key={item.id}>
                  <button type="button" className={styles.secondary} title={item.description}
                    data-testid={`admin-workspace-project-${item.id}`}
                    aria-current={project === item.id ? "page" : undefined}
                    onClick={() => onSelect(item.id)}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function AdminWorkspaceProjectSelect({ project, visibleProjects, onSelect }: Props) {
  return (
    <label className={styles.projectSelect}>
      工作台项目
      <select value={project} onChange={(event) => onSelect(event.target.value as WorkspaceProjectId)}>
        {groupedProjects(visibleProjects).map(({ group, items }) => (
          <optgroup key={group} label={group}>
            {items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
